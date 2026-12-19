/**
 * Hand Gesture Classifier & Multi-Frame Noise Filter
 * Pure TypeScript module (zero DOM/WASM dependencies — fully unit testable).
 *
 * Mapping standard (Master Prompt 4.2):
 *   1 finger = A
 *   2 fingers = B
 *   3 fingers = C
 *   4 fingers = D
 *
 * Privacy: Works strictly on 21 anonymous hand landmarks; stores NO image/video.
 */

import {
  AnswerChoice,
  BoundingBoxNorm,
  HandGestureClassification,
  NormalizedPoint3D,
} from '../types/aiClassroom';

export const FINGER_TO_ANSWER: Record<number, AnswerChoice> = {
  1: 'A',
  2: 'B',
  3: 'C',
  4: 'D',
};

export interface ClassifierConfig {
  minHandScale: number; // Minimum wrist->middle_mcp distance (filters distant/occluded hands)
  minExtensionRatio: number; // Ratio tip-to-wrist vs pip-to-wrist for extended fingers
  minDetectorConfidence: number; // MediaPipe handedness/presence score
  requireUprightHand: boolean; // Hand must point roughly upward (rejects resting/pointing down)
  requirePalmCheck: boolean; // Reject strongly sideways hands
}

export const DEFAULT_CLASSIFIER_CONFIG: ClassifierConfig = {
  minHandScale: 0.055,
  minExtensionRatio: 1.16,
  minDetectorConfidence: 0.6,
  requireUprightHand: true,
  requirePalmCheck: false,
};

function dist2D(a: NormalizedPoint3D, b: NormalizedPoint3D): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function computeBoundingBox(landmarks: NormalizedPoint3D[]): BoundingBoxNorm {
  let xMin = 1;
  let yMin = 1;
  let xMax = 0;
  let yMax = 0;
  for (const pt of landmarks) {
    if (pt.x < xMin) xMin = pt.x;
    if (pt.y < yMin) yMin = pt.y;
    if (pt.x > xMax) xMax = pt.x;
    if (pt.y > yMax) yMax = pt.y;
  }
  return {
    xMin: Math.max(0, Math.min(1, xMin)),
    yMin: Math.max(0, Math.min(1, yMin)),
    xMax: Math.max(0, Math.min(1, xMax)),
    yMax: Math.max(0, Math.min(1, yMax)),
  };
}

/**
 * Compute cosine of angle at joint B formed by segments B->A and B->C
 */
function jointStraightnessCos(
  a: NormalizedPoint3D,
  b: NormalizedPoint3D,
  c: NormalizedPoint3D
): number {
  const bax = a.x - b.x;
  const bay = a.y - b.y;
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;
  const mag1 = Math.hypot(bax, bay);
  const mag2 = Math.hypot(bcx, bcy);
  if (mag1 < 1e-6 || mag2 < 1e-6) return 0;
  return (bax * bcx + bay * bcy) / (mag1 * mag2);
}

function isFingerExtended(
  wrist: NormalizedPoint3D,
  mcp: NormalizedPoint3D,
  pip: NormalizedPoint3D,
  tip: NormalizedPoint3D,
  minExtensionRatio: number
): boolean {
  const tipDist = dist2D(tip, wrist);
  const pipDist = dist2D(pip, wrist);
  const ratioOk = pipDist > 1e-5 && tipDist / pipDist >= minExtensionRatio;
  // Angle at PIP should be relatively straight (cos close to -1)
  const straightCos = jointStraightnessCos(mcp, pip, tip);
  const angleOk = straightCos < -0.35;
  return ratioOk && angleOk;
}

/**
 * Determine thumb extension using distance from thumb tip to pinky MCP
 * relative to hand scale (robust against left/right hand & mirroring).
 */
function isThumbExtended(
  landmarks: NormalizedPoint3D[],
  handScale: number
): boolean {
  const thumbMcp = landmarks[2];
  const thumbIp = landmarks[3];
  const thumbTip = landmarks[4];
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];

  const tipToPinkyMcp = dist2D(thumbTip, pinkyMcp);
  const ipToPinkyMcp = dist2D(thumbIp, pinkyMcp);
  const tipToIndexMcp = dist2D(thumbTip, indexMcp);
  const straightCos = jointStraightnessCos(thumbMcp, thumbIp, thumbTip);

  return (
    tipToPinkyMcp > ipToPinkyMcp * 1.1 &&
    tipToIndexMcp > handScale * 0.52 &&
    straightCos < -0.3
  );
}

/**
 * Estimate palm facing camera roughly from triangle normal z-sign and palm width ratio.
 */
function estimatePalmFacing(
  landmarks: NormalizedPoint3D[],
  handScale: number
): boolean {
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];
  const palmWidth = dist2D(indexMcp, pinkyMcp);
  // A hand viewed edge-on shrinks palmWidth relative to wrist-to-middle-MCP length
  return handScale > 1e-5 && palmWidth / handScale >= 0.34;
}

/**
 * Classify a single frame's 21 MediaPipe hand landmarks into finger count & answer A/B/C/D.
 */
export function classifyHandLandmarks(
  landmarks: NormalizedPoint3D[],
  detectorConfidence = 0.85,
  config: Partial<ClassifierConfig> = {}
): HandGestureClassification {
  const cfg = { ...DEFAULT_CLASSIFIER_CONFIG, ...config };
  const emptyExt = {
    thumb: false,
    index: false,
    middle: false,
    ring: false,
    pinky: false,
  };

  if (!Array.isArray(landmarks) || landmarks.length < 21) {
    return {
      isValidHand: false,
      fingerCount: 0,
      answer: null,
      confidence: 0,
      palmFacingCamera: false,
      handScale: 0,
      extendedFingers: emptyExt,
      invalidReason: 'INVALID_LANDMARKS',
      boundingBox: { xMin: 0, yMin: 0, xMax: 0, yMax: 0 },
    };
  }

  const wrist = landmarks[0];
  const middleMcp = landmarks[9];
  const handScale = dist2D(wrist, middleMcp);
  const boundingBox = computeBoundingBox(landmarks);

  if (detectorConfidence < cfg.minDetectorConfidence) {
    return {
      isValidHand: false,
      fingerCount: 0,
      answer: null,
      confidence: Number(Math.max(0, detectorConfidence).toFixed(3)),
      palmFacingCamera: false,
      handScale,
      extendedFingers: emptyExt,
      invalidReason: 'LOW_DETECTOR_CONFIDENCE',
      boundingBox,
    };
  }

  if (handScale < cfg.minHandScale) {
    return {
      isValidHand: false,
      fingerCount: 0,
      answer: null,
      confidence: 0.25,
      palmFacingCamera: false,
      handScale,
      extendedFingers: emptyExt,
      invalidReason: 'HAND_TOO_SMALL_OR_DISTANT',
      boundingBox,
    };
  }

  // Check upright orientation (wrist should be lower on image than middle MCP: higher y)
  const verticalRise = wrist.y - middleMcp.y;
  if (cfg.requireUprightHand && verticalRise < handScale * 0.25) {
    return {
      isValidHand: false,
      fingerCount: 0,
      answer: null,
      confidence: 0.3,
      palmFacingCamera: false,
      handScale,
      extendedFingers: emptyExt,
      invalidReason: 'HAND_NOT_UPRIGHT',
      boundingBox,
    };
  }

  const palmFacingCamera = estimatePalmFacing(landmarks, handScale);
  if (cfg.requirePalmCheck && !palmFacingCamera) {
    return {
      isValidHand: false,
      fingerCount: 0,
      answer: null,
      confidence: 0.35,
      palmFacingCamera,
      handScale,
      extendedFingers: emptyExt,
      invalidReason: 'PALM_SIDEWAYS_OR_OCCLUDED',
      boundingBox,
    };
  }

  const index = isFingerExtended(wrist, landmarks[5], landmarks[6], landmarks[8], cfg.minExtensionRatio);
  const middle = isFingerExtended(wrist, landmarks[9], landmarks[10], landmarks[12], cfg.minExtensionRatio);
  const ring = isFingerExtended(wrist, landmarks[13], landmarks[14], landmarks[16], cfg.minExtensionRatio);
  const pinky = isFingerExtended(wrist, landmarks[17], landmarks[18], landmarks[20], cfg.minExtensionRatio);
  const thumb = isThumbExtended(landmarks, handScale);

  const extendedFingers = { thumb, index, middle, ring, pinky };
  const fingerCount = [thumb, index, middle, ring, pinky].filter(Boolean).length;

  // Reject 0 (fist) or 5 (open wave / high-five) as answer choices
  if (fingerCount < 1 || fingerCount > 4) {
    return {
      isValidHand: false,
      fingerCount,
      answer: null,
      confidence: Number((detectorConfidence * 0.5).toFixed(3)),
      palmFacingCamera,
      handScale,
      extendedFingers,
      invalidReason: fingerCount === 0 ? 'NO_FINGERS_RAISED' : 'FIVE_FINGERS_NOT_AN_OPTION',
      boundingBox,
    };
  }

  // Standardized posture bonus: common natural poses for 1..4 get high confidence
  const canonicalPose =
    (fingerCount === 1 && index && !middle && !ring && !pinky) ||
    (fingerCount === 2 && index && middle && !ring && !pinky) ||
    (fingerCount === 3 && ((index && middle && ring && !pinky) || (thumb && index && middle && !ring))) ||
    (fingerCount === 4 && index && middle && ring && pinky && !thumb);

  const scaleBonus = Math.min(1, handScale / 0.14) * 0.08;
  const poseBonus = canonicalPose ? 0.06 : -0.06;
  const palmPenalty = palmFacingCamera ? 0 : -0.15;

  const rawConf = detectorConfidence * 0.92 + scaleBonus + poseBonus + palmPenalty;
  const confidence = Number(Math.max(0.1, Math.min(0.99, rawConf)).toFixed(3));
  const answer = FINGER_TO_ANSWER[fingerCount] ?? null;

  return {
    isValidHand: Boolean(answer),
    fingerCount,
    answer,
    confidence,
    palmFacingCamera,
    handScale: Number(handScale.toFixed(4)),
    extendedFingers,
    boundingBox,
  };
}

/**
 * Multi-frame sliding-window temporal filter to suppress jitter, partial occlusion,
 * and brief transition frames while moving from one finger count to another.
 */
interface FrameSample {
  fingerCount: number;
  answer: AnswerChoice | null;
  confidence: number;
  isValidHand: boolean;
  timestamp: number;
}

export class TemporalGestureFilter {
  private readonly windowMs: number;
  private readonly minFrames: number;
  private readonly requiredRatio: number;
  private readonly buffers = new Map<string, FrameSample[]>();

  constructor(options?: {
    windowMs?: number;
    minFrames?: number;
    requiredRatio?: number;
  }) {
    this.windowMs = options?.windowMs ?? 1200;
    this.minFrames = options?.minFrames ?? 5;
    this.requiredRatio = options?.requiredRatio ?? 0.68;
  }

  push(
    trackKey: string,
    classification: Pick<HandGestureClassification, 'fingerCount' | 'answer' | 'confidence' | 'isValidHand'>,
    timestamp = Date.now()
  ): {
    isStable: boolean;
    fingerCount: number;
    answer: AnswerChoice | null;
    avgConfidence: number;
    frameCount: number;
    agreementRatio: number;
  } {
    const existing = this.buffers.get(trackKey) || [];
    const cutoff = timestamp - this.windowMs;
    const pruned = existing.filter((s) => s.timestamp >= cutoff);
    pruned.push({
      fingerCount: classification.fingerCount,
      answer: classification.answer,
      confidence: classification.confidence,
      isValidHand: classification.isValidHand,
      timestamp,
    });
    this.buffers.set(trackKey, pruned);

    const validSamples = pruned.filter((s) => s.isValidHand && s.answer !== null);
    if (validSamples.length < this.minFrames) {
      return {
        isStable: false,
        fingerCount: classification.fingerCount,
        answer: null,
        avgConfidence: classification.confidence,
        frameCount: validSamples.length,
        agreementRatio: 0,
      };
    }

    const counts = new Map<AnswerChoice, { count: number; confSum: number; fingers: number }>();
    for (const s of validSamples) {
      if (!s.answer) continue;
      const entry = counts.get(s.answer) || { count: 0, confSum: 0, fingers: s.fingerCount };
      entry.count += 1;
      entry.confSum += s.confidence;
      counts.set(s.answer, entry);
    }

    let bestAnswer: AnswerChoice | null = null;
    let bestCount = 0;
    let bestConfSum = 0;
    let bestFingers = 0;

    counts.forEach((val, ans) => {
      if (val.count > bestCount) {
        bestAnswer = ans;
        bestCount = val.count;
        bestConfSum = val.confSum;
        bestFingers = val.fingers;
      }
    });

    const agreementRatio = validSamples.length > 0 ? bestCount / validSamples.length : 0;
    const avgConfidence = bestCount > 0 ? Number((bestConfSum / bestCount).toFixed(3)) : 0;

    return {
      isStable: Boolean(bestAnswer) && agreementRatio >= this.requiredRatio,
      fingerCount: bestFingers,
      answer: bestAnswer,
      avgConfidence,
      frameCount: bestCount,
      agreementRatio: Number(agreementRatio.toFixed(3)),
    };
  }

  reset(trackKey?: string): void {
    if (trackKey) {
      this.buffers.delete(trackKey);
    } else {
      this.buffers.clear();
    }
  }
}

/**
 * Simple helper to map a normalized hand center point to a seat ROI box if configured.
 */
export function matchBoundingBoxToSeatRoi(
  handBox: BoundingBoxNorm,
  rois: Array<{ studentId: string; studentCode: string; roiBox?: BoundingBoxNorm }>
): { studentId: string; studentCode: string } | null {
  const cx = (handBox.xMin + handBox.xMax) / 2;
  const cy = (handBox.yMin + handBox.yMax) / 2;
  for (const r of rois) {
    if (!r.roiBox) continue;
    if (cx >= r.roiBox.xMin && cx <= r.roiBox.xMax && cy >= r.roiBox.yMin && cy <= r.roiBox.yMax) {
      return { studentId: r.studentId, studentCode: r.studentCode };
    }
  }
  return null;
}
