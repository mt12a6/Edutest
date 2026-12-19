/**
 * Multimodal Fusion Engine
 * Pure TypeScript, zero DOM/WASM dependencies — runs identically in browser,
 * Node.js API server, and automated unit tests.
 *
 * Strictly enforces:
 *   1. Face detection is used ONLY for presence, position, tracking & image quality.
 *   2. Identity is NEVER inferred from a face. Only QR badge token + verified seat map.
 *   3. Ambiguous attributions (nearby students, multiple hands on 1 person, unverified ID)
 *      are ALWAYS placed into `pendingReviews` for teacher confirmation.
 *   4. Answers remain `published: false` until the teacher explicitly confirms publication.
 */

import { AnswerChoice, BoundingBoxNorm } from '../types/aiClassroom';
import {
  ConfirmationStatus,
  DetectedFaceBox,
  FusionPendingReviewItem,
  FusionReviewReason,
  IdentityStatus,
  IdentityVerificationMethod,
  MULTIMODAL_SCHEMA_VERSION,
  MultimodalAnswerRecord,
  MultimodalFrameInput,
  MultimodalFusionResult,
  MultimodalStudentIdentity,
  QrDetection,
  TrackedHandGesture,
  TrackedPerson,
} from '../types/multimodal';

function bboxCenter(b: BoundingBoxNorm): { cx: number; cy: number } {
  return { cx: (b.xMin + b.xMax) / 2, cy: (b.yMin + b.yMax) / 2 };
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

function computeIoU(a: BoundingBoxNorm, b: BoundingBoxNorm): number {
  const x1 = Math.max(a.xMin, b.xMin);
  const y1 = Math.max(a.yMin, b.yMin);
  const x2 = Math.min(a.xMax, b.xMax);
  const y2 = Math.min(a.yMax, b.yMax);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (inter <= 0) return 0;
  const areaA = Math.max(0, a.xMax - a.xMin) * Math.max(0, a.yMax - a.yMin);
  const areaB = Math.max(0, b.xMax - b.xMin) * Math.max(0, b.yMax - b.yMin);
  const union = areaA + areaB - inter;
  return union > 0 ? inter / union : 0;
}

function pointInsideBox(x: number, y: number, b: BoundingBoxNorm, pad = 0): boolean {
  return (
    x >= b.xMin - pad &&
    x <= b.xMax + pad &&
    y >= b.yMin - pad &&
    y <= b.yMax + pad
  );
}

function buildReviewItem(params: {
  sessionId: string;
  classId: string;
  questionId: string;
  questionNumber: number;
  reason: FusionReviewReason;
  description: string;
  hand?: TrackedHandGesture;
  candidates?: Array<{
    student_id: string;
    student_code: string;
    full_name: string;
    seat_id: string;
    score: number;
  }>;
  trackId?: string;
  timestamp: number;
}): FusionPendingReviewItem {
  const rand = Math.random().toString(36).slice(2, 7);
  return {
    id: `rev_${params.timestamp}_${rand}`,
    schemaVersion: MULTIMODAL_SCHEMA_VERSION,
    kind: 'aic_mm_review',
    session_id: params.sessionId,
    class_id: params.classId,
    question_id: params.questionId,
    question_number: params.questionNumber,
    reason: params.reason,
    description: params.description,
    hand_answer: params.hand?.answer ?? null,
    finger_count: params.hand?.fingerCount ?? 0,
    gesture_confidence: params.hand?.gestureConfidence ?? 0,
    candidate_students: params.candidates || [],
    track_id: params.trackId,
    hand_bbox: params.hand?.bbox,
    resolved: false,
    timestamp: params.timestamp,
  };
}

/**
 * Step 1: Track anonymous person/face detections across frames using IoU + centroid proximity.
 * Ephemeral track IDs do NOT encode biometric identity.
 */
export function updatePersonTracks(
  faces: DetectedFaceBox[],
  existingTracks: TrackedPerson[],
  timestamp: number,
  maxAgeMs = 5000
): TrackedPerson[] {
  const alive = existingTracks.filter((t) => timestamp - t.lastSeenAt <= maxAgeMs);
  const usedTrackIds = new Set<string>();
  const nextTracks: TrackedPerson[] = [];

  for (const face of faces) {
    const { cx, cy } = bboxCenter(face.bbox);
    let bestTrack: TrackedPerson | null = null;
    let bestScore = 0;

    for (const trk of alive) {
      if (usedTrackIds.has(trk.trackId)) continue;
      const iou = computeIoU(trk.bbox, face.bbox);
      const d = dist(trk.centerX, trk.centerY, cx, cy);
      const proxScore = Math.max(0, 1 - d / 0.25);
      const score = iou * 0.6 + proxScore * 0.4;
      if (score > 0.28 && score > bestScore) {
        bestScore = score;
        bestTrack = trk;
      }
    }

    if (bestTrack) {
      usedTrackIds.add(bestTrack.trackId);
      nextTracks.push({
        ...bestTrack,
        bbox: face.bbox,
        centerX: cx,
        centerY: cy,
        confidence: face.confidence,
        lastSeenAt: timestamp,
        framesSeen: bestTrack.framesSeen + 1,
        lastQuality: face.quality,
      });
    } else {
      const id = `trk_${timestamp.toString(36).slice(-4)}_${Math.random().toString(36).slice(2, 5)}`;
      nextTracks.push({
        trackId: id,
        bbox: face.bbox,
        centerX: cx,
        centerY: cy,
        confidence: face.confidence,
        firstSeenAt: timestamp,
        lastSeenAt: timestamp,
        framesSeen: 1,
        identityStatus: 'unverified',
        identityMethod: 'none',
        lastQuality: face.quality,
      });
    }
  }

  // Retain recently seen unmatched tracks briefly to tolerate brief occlusions
  for (const trk of alive) {
    if (!usedTrackIds.has(trk.trackId) && timestamp - trk.lastSeenAt <= 2500) {
      nextTracks.push(trk);
    }
  }

  return nextTracks;
}

/**
 * Step 2: Match non-biometric QR tokens & verified seat ROIs to person tracks.
 * NEVER uses face features to guess identity.
 */
function bindIdentityToTracks(
  tracks: TrackedPerson[],
  qrDetections: QrDetection[],
  identities: MultimodalStudentIdentity[],
  ambiguityMargin: number
): TrackedPerson[] {
  const byToken = new Map<string, MultimodalStudentIdentity>();
  for (const id of identities) {
    if (id.qr_token) byToken.set(id.qr_token.trim().toUpperCase(), id);
  }

  const qrMatched = qrDetections
    .map((q) => ({
      qr: q,
      identity: byToken.get(q.token.trim().toUpperCase()) || null,
    }))
    .filter((m): m is { qr: QrDetection; identity: MultimodalStudentIdentity } => Boolean(m.identity));

  return tracks.map((trk) => {
    // Check QR detections positioned near this track
    const nearQrs = qrMatched.filter(({ qr }) => {
      if (qr.centerX === undefined || qr.centerY === undefined) {
        // Single-track frame fallback when QR has no spatial bbox
        return tracks.length === 1;
      }
      return dist(qr.centerX, qr.centerY, trk.centerX, trk.centerY) <= 0.34;
    });

    // Check configured seat ROIs containing this track
    const seatCandidates = identities.filter(
      (id) => id.roi_box && pointInsideBox(trk.centerX, trk.centerY, id.roi_box, 0.02)
    );

    if (nearQrs.length === 1) {
      const qrId = nearQrs[0].identity;
      const matchesSeat = seatCandidates.some((s) => s.student_id === qrId.student_id);
      return {
        ...trk,
        linkedStudentId: qrId.student_id,
        linkedStudentCode: qrId.student_code,
        linkedSeatId: qrId.seat_id,
        identityStatus: 'qr_verified',
        identityMethod: matchesSeat ? 'qr_and_seat' : 'qr_badge',
      };
    }

    if (nearQrs.length > 1) {
      return {
        ...trk,
        linkedStudentId: undefined,
        linkedStudentCode: undefined,
        linkedSeatId: undefined,
        identityStatus: 'ambiguous',
        identityMethod: 'none',
      };
    }

    // No QR in this frame: check seat ROI strictly
    if (seatCandidates.length === 1) {
      const seatId = seatCandidates[0];
      // Verify no other student track is overlapping inside this same seat ROI
      const competingTrack = tracks.find(
        (other) =>
          other.trackId !== trk.trackId &&
          seatId.roi_box &&
          pointInsideBox(other.centerX, other.centerY, seatId.roi_box, ambiguityMargin * 0.5)
      );
      if (competingTrack) {
        return {
          ...trk,
          linkedStudentId: undefined,
          linkedStudentCode: undefined,
          linkedSeatId: undefined,
          identityStatus: 'ambiguous',
          identityMethod: 'none',
        };
      }
      return {
        ...trk,
        linkedStudentId: seatId.student_id,
        linkedStudentCode: seatId.student_code,
        linkedSeatId: seatId.seat_id,
        identityStatus: trk.identityStatus === 'qr_verified' ? 'qr_verified' : 'seat_mapped',
        identityMethod: trk.identityStatus === 'qr_verified' ? 'qr_and_seat' : 'seat_roi',
      };
    }

    if (seatCandidates.length > 1) {
      return {
        ...trk,
        linkedStudentId: undefined,
        linkedStudentCode: undefined,
        linkedSeatId: undefined,
        identityStatus: 'ambiguous',
        identityMethod: 'none',
      };
    }

    // Preserve prior QR link on the exact same continuous track (within track lifetime)
    if (trk.linkedStudentId && (trk.identityStatus === 'qr_verified' || trk.identityStatus === 'teacher_confirmed')) {
      return trk;
    }

    return {
      ...trk,
      identityStatus: 'unknown',
      identityMethod: 'none',
    };
  });
}

/**
 * Step 3: Main Fusion Engine Entry Point
 * Combines Face detections + Person tracking + Hand tracking + QR identity + Seat map + Gesture classification.
 */
export function runMultimodalFusion(input: MultimodalFrameInput): MultimodalFusionResult {
  const minConf = input.minGestureConfidence ?? 0.72;
  const ambiguityMargin = input.ambiguityDistanceThreshold ?? 0.08;
  const acceptedAnswers: MultimodalAnswerRecord[] = [];
  const changedAnswers: MultimodalAnswerRecord[] = [];
  const pendingReviews: FusionPendingReviewItem[] = [];
  const rejectedEvents: MultimodalFusionResult['rejectedEvents'] = [];

  // Handle camera disconnect / reconnect safely
  if (input.cameraStatus !== 'connected') {
    const msg =
      input.cameraStatus === 'disconnected'
        ? 'Camera đã mất kết nối. Hệ thống tạm dừng nhận diện và giữ nguyên các đáp án đã xác nhận.'
        : 'Đang kết nối lại camera...';
    return {
      updatedTracks: input.existingTracks,
      acceptedAnswers,
      changedAnswers,
      pendingReviews,
      rejectedEvents,
      cameraAlert: {
        status: input.cameraStatus,
        message: msg,
        timestamp: input.timestamp,
      },
      metrics: {
        facesDetected: 0,
        tracksActive: input.existingTracks.length,
        handsDetected: 0,
        qrVerifiedCount: input.existingTracks.filter((t) => t.identityStatus === 'qr_verified').length,
        ambiguousCount: 0,
        unknownIdentityCount: 0,
        undeterminedAnswerCount: 0,
      },
    };
  }

  // Track faces (non-biometric) & bind non-biometric identity (QR / seat ROI)
  const trackedRaw = updatePersonTracks(input.faces, input.existingTracks, input.timestamp);
  const updatedTracks = bindIdentityToTracks(
    trackedRaw,
    input.qrDetections,
    input.identities,
    ambiguityMargin
  );

  // Build quick lookup maps
  const identityById = new Map<string, MultimodalStudentIdentity>();
  for (const id of input.identities) identityById.set(id.student_id, id);

  const existingAnswerByStudent = new Map<string, MultimodalAnswerRecord>();
  for (const ans of input.existingAnswers) {
    if (ans.question_id === input.questionId) {
      existingAnswerByStudent.set(ans.student_id, ans);
    }
  }

  // Warn if frame image quality is poor
  const poorQuality = input.imageQuality && input.imageQuality.status === 'poor';

  // Count hands assigned to each track to detect multi-hand conflicts
  const handAssignments = new Map<string, TrackedHandGesture[]>();
  const unassignedHands: TrackedHandGesture[] = [];

  for (const hand of input.hands) {
    // Pair hand with closest valid person track (within reasonable torso/head radius)
    const ranked = updatedTracks
      .map((trk) => {
        // Expect raised hand slightly beside or above/below face center
        const d = dist(hand.centerX, hand.centerY, trk.centerX, trk.centerY);
        return { trk, d };
      })
      .filter((r) => r.d <= 0.42)
      .sort((a, b) => a.d - b.d);

    if (ranked.length === 0) {
      unassignedHands.push(hand);
      continue;
    }

    // Check if two nearby students are too close to distinguish reliably
    if (ranked.length >= 2 && Math.abs(ranked[1].d - ranked[0].d) < ambiguityMargin) {
      const candidates = ranked.slice(0, 2).map((r) => {
        const id = r.trk.linkedStudentId ? identityById.get(r.trk.linkedStudentId) : undefined;
        return {
          student_id: id?.student_id || r.trk.trackId,
          student_code: id?.student_code || 'UNKNOWN',
          full_name: id?.full_name || 'Chưa định danh',
          seat_id: id?.seat_id || '-',
          score: Number(Math.max(0, 1 - r.d).toFixed(2)),
        };
      });
      pendingReviews.push(
        buildReviewItem({
          sessionId: input.sessionId,
          classId: input.classId,
          questionId: input.questionId,
          questionNumber: input.questionNumber,
          reason: 'AMBIGUOUS_NEARBY_STUDENTS',
          description: 'Hai học sinh ngồi quá gần nhau — cần giáo viên xác nhận bàn tay thuộc về ai.',
          hand,
          candidates,
          timestamp: input.timestamp,
        })
      );
      continue;
    }

    const targetTrack = ranked[0].trk;
    const list = handAssignments.get(targetTrack.trackId) || [];
    list.push(hand);
    handAssignments.set(targetTrack.trackId, list);
  }

  let ambiguousCount = pendingReviews.length;
  let unknownIdentityCount = 0;
  let undeterminedAnswerCount = 0;

  // Handle hands without any nearby tracked face/person (could still match explicit seat ROI + QR)
  for (const hand of unassignedHands) {
    // Check explicit seat ROIs strictly
    const matchedRois = input.identities.filter(
      (id) => id.roi_box && pointInsideBox(hand.centerX, hand.centerY, id.roi_box, 0)
    );
    if (matchedRois.length === 1 && hand.isValidHand && hand.answer && hand.gestureConfidence >= minConf) {
      const student = matchedRois[0];
      const hasQrMatch = input.qrDetections.some(
        (q) => q.token.trim().toUpperCase() === student.qr_token.trim().toUpperCase()
      );
      const method: IdentityVerificationMethod = hasQrMatch ? 'qr_and_seat' : 'seat_roi';
      const idStatus: IdentityStatus = hasQrMatch ? 'qr_verified' : 'seat_mapped';

      const outcome = evaluateAndRecordAnswer({
        input,
        student,
        hand,
        method,
        idStatus,
        existing: existingAnswerByStudent.get(student.student_id),
        poorQuality: Boolean(poorQuality),
      });
      if (outcome.record) {
        acceptedAnswers.push(outcome.record);
        if (outcome.isChange) changedAnswers.push(outcome.record);
      }
      if (outcome.review) pendingReviews.push(outcome.review);
      if (outcome.rejected) rejectedEvents.push(outcome.rejected);
    } else if (matchedRois.length > 1) {
      ambiguousCount += 1;
      pendingReviews.push(
        buildReviewItem({
          sessionId: input.sessionId,
          classId: input.classId,
          questionId: input.questionId,
          questionNumber: input.questionNumber,
          reason: 'AMBIGUOUS_NEARBY_STUDENTS',
          description: 'Bàn tay nằm giao nhau giữa nhiều vị trí ngồi — cần giáo viên xác nhận.',
          hand,
          candidates: matchedRois.map((s) => ({
            student_id: s.student_id,
            student_code: s.student_code,
            full_name: s.full_name,
            seat_id: s.seat_id,
            score: 0.5,
          })),
          timestamp: input.timestamp,
        })
      );
    } else {
      unknownIdentityCount += 1;
      pendingReviews.push(
        buildReviewItem({
          sessionId: input.sessionId,
          classId: input.classId,
          questionId: input.questionId,
          questionNumber: input.questionNumber,
          reason: 'IDENTITY_NOT_VERIFIED',
          description: 'Phát hiện bàn tay nhưng chưa có mã QR hoặc sơ đồ chỗ ngồi xác thực học sinh.',
          hand,
          timestamp: input.timestamp,
        })
      );
    }
  }

  // Process hands paired with tracked persons
  for (const trk of updatedTracks) {
    const hands = handAssignments.get(trk.trackId) || [];
    if (hands.length === 0) continue;

    const student = trk.linkedStudentId ? identityById.get(trk.linkedStudentId) : undefined;

    // Multiple hands near a single person track -> ALWAYS flag for teacher confirmation
    if (hands.length > 1) {
      ambiguousCount += 1;
      pendingReviews.push(
        buildReviewItem({
          sessionId: input.sessionId,
          classId: input.classId,
          questionId: input.questionId,
          questionNumber: input.questionNumber,
          reason: 'MULTIPLE_HANDS_ONE_PERSON',
          description: `Phát hiện ${hands.length} bàn tay cùng lúc gần một vị trí học sinh — chờ giáo viên xác nhận.`,
          hand: hands[0],
          candidates: student
            ? [
                {
                  student_id: student.student_id,
                  student_code: student.student_code,
                  full_name: student.full_name,
                  seat_id: student.seat_id,
                  score: 0.6,
                },
              ]
            : [],
          trackId: trk.trackId,
          timestamp: input.timestamp,
        })
      );
      continue;
    }

    const hand = hands[0];

    // CRITICAL PRIVACY RULE: Never infer identity from face detection alone!
    if (!student || trk.identityStatus === 'unknown' || trk.identityStatus === 'unverified') {
      unknownIdentityCount += 1;
      pendingReviews.push(
        buildReviewItem({
          sessionId: input.sessionId,
          classId: input.classId,
          questionId: input.questionId,
          questionNumber: input.questionNumber,
          reason: 'FACE_WITHOUT_QR_OR_SEAT',
          description:
            'Đã phát hiện khuôn mặt & bàn tay nhưng KHÔNG tự suy luận danh tính từ khuôn mặt. Cần quét QR hoặc gắn sơ đồ chỗ ngồi.',
          hand,
          trackId: trk.trackId,
          timestamp: input.timestamp,
        })
      );
      continue;
    }

    if (trk.identityStatus === 'ambiguous') {
      ambiguousCount += 1;
      pendingReviews.push(
        buildReviewItem({
          sessionId: input.sessionId,
          classId: input.classId,
          questionId: input.questionId,
          questionNumber: input.questionNumber,
          reason: 'AMBIGUOUS_NEARBY_STUDENTS',
          description: 'Vị trí ngồi/mã QR trùng lặp — đưa vào hàng đợi chờ giáo viên xác nhận.',
          hand,
          candidates: [
            {
              student_id: student.student_id,
              student_code: student.student_code,
              full_name: student.full_name,
              seat_id: student.seat_id,
              score: 0.5,
            },
          ],
          trackId: trk.trackId,
          timestamp: input.timestamp,
        })
      );
      continue;
    }

    // Undetermined answer (0/5 fingers, occluded, invalid hand)
    if (!hand.isValidHand || !hand.answer || hand.isOccluded) {
      undeterminedAnswerCount += 1;
      rejectedEvents.push({
        reason: 'UNDETERMINED_ANSWER',
        handTrackId: trk.trackId,
        student_id: student.student_id,
        detail: hand.invalidReason || (hand.isOccluded ? 'HAND_OCCLUDED' : 'OUT_OF_RANGE_FINGERS'),
        timestamp: input.timestamp,
      });
      continue;
    }

    const outcome = evaluateAndRecordAnswer({
      input,
      student,
      hand,
      method: trk.identityMethod,
      idStatus: trk.identityStatus,
      existing: existingAnswerByStudent.get(student.student_id),
      trackId: trk.trackId,
      poorQuality: Boolean(poorQuality),
    });

    if (outcome.record) {
      acceptedAnswers.push(outcome.record);
      if (outcome.isChange) changedAnswers.push(outcome.record);
    }
    if (outcome.review) pendingReviews.push(outcome.review);
    if (outcome.rejected) rejectedEvents.push(outcome.rejected);
  }

  return {
    updatedTracks,
    acceptedAnswers,
    changedAnswers,
    pendingReviews,
    rejectedEvents,
    metrics: {
      facesDetected: input.faces.length,
      tracksActive: updatedTracks.length,
      handsDetected: input.hands.length,
      qrVerifiedCount: updatedTracks.filter((t) => t.identityStatus === 'qr_verified').length,
      ambiguousCount,
      unknownIdentityCount,
      undeterminedAnswerCount,
    },
  };
}

function evaluateAndRecordAnswer(params: {
  input: MultimodalFrameInput;
  student: MultimodalStudentIdentity;
  hand: TrackedHandGesture;
  method: IdentityVerificationMethod;
  idStatus: IdentityStatus;
  existing?: MultimodalAnswerRecord;
  trackId?: string;
  poorQuality: boolean;
}): {
  record?: MultimodalAnswerRecord;
  isChange?: boolean;
  review?: FusionPendingReviewItem;
  rejected?: MultimodalFusionResult['rejectedEvents'][number];
} {
  const { input, student, hand, method, idStatus, existing, trackId, poorQuality } = params;
  const minConf = input.minGestureConfidence ?? 0.72;

  if (input.sessionStatus !== 'open') {
    return {
      rejected: {
        reason: 'QUESTION_CLOSED',
        handTrackId: trackId,
        student_id: student.student_id,
        detail: 'Câu hỏi hiện đã khóa hoặc chưa mở nhận đáp án.',
        timestamp: input.timestamp,
      },
    };
  }

  if (!hand.answer) {
    return {
      rejected: {
        reason: 'UNDETERMINED_ANSWER',
        handTrackId: trackId,
        student_id: student.student_id,
        detail: 'Không xác định được đáp án hợp lệ (A/B/C/D).',
        timestamp: input.timestamp,
      },
    };
  }

  if (hand.gestureConfidence < minConf || poorQuality) {
    return {
      review: buildReviewItem({
        sessionId: input.sessionId,
        classId: input.classId,
        questionId: input.questionId,
        questionNumber: input.questionNumber,
        reason: poorQuality ? 'POOR_IMAGE_QUALITY' : 'LOW_GESTURE_CONFIDENCE',
        description: poorQuality
          ? 'Chất lượng hình ảnh thấp (mờ/tối/lóa) — cần giáo viên xác nhận đáp án.'
          : `Độ tin cậy cử chỉ thấp (${Math.round(hand.gestureConfidence * 100)}%) — chờ giáo viên xác nhận.`,
        hand,
        candidates: [
          {
            student_id: student.student_id,
            student_code: student.student_code,
            full_name: student.full_name,
            seat_id: student.seat_id,
            score: hand.gestureConfidence,
          },
        ],
        trackId,
        timestamp: input.timestamp,
      }),
    };
  }

  // Deduplicate identical answer
  if (existing && existing.answer === hand.answer) {
    return {};
  }

  if (existing && !input.allowChangeWhileOpen) {
    return {
      rejected: {
        reason: 'QUESTION_CLOSED',
        handTrackId: trackId,
        student_id: student.student_id,
        detail: 'Không cho phép thay đổi đáp án sau khi đã ghi nhận.',
        timestamp: input.timestamp,
      },
    };
  }

  const confStatus: ConfirmationStatus =
    method === 'qr_and_seat' || (method === 'qr_badge' && hand.gestureConfidence >= 0.82)
      ? 'auto_confirmed'
      : 'pending_teacher_review';

  const isChange = Boolean(existing && existing.answer !== hand.answer);
  const historyItem = {
    answer: hand.answer,
    gesture_confidence: Number(hand.gestureConfidence.toFixed(3)),
    identity_verification_method: method,
    confirmation_status: confStatus,
    reason: isChange ? 'STUDENT_CHANGED_ANSWER' : 'MULTIMODAL_RECORDED',
    timestamp: input.timestamp,
  };

  const docId = `${input.sessionId}_${input.questionId}_${student.student_id}`;
  const record: MultimodalAnswerRecord = existing
    ? {
        ...existing,
        answer: hand.answer,
        gesture_confidence: Number(hand.gestureConfidence.toFixed(3)),
        identity_verification_method: method,
        identity_status: idStatus,
        timestamp: input.timestamp,
        confirmation_status: confStatus,
        track_id: trackId,
        published: false,
        history: [...(existing.history || []), historyItem],
      }
    : {
        id: docId,
        schemaVersion: MULTIMODAL_SCHEMA_VERSION,
        kind: 'aic_mm_answer',
        student_id: student.student_id,
        student_code: student.student_code,
        full_name: student.full_name,
        seat_id: student.seat_id,
        class_id: input.classId,
        session_id: input.sessionId,
        question_id: input.questionId,
        question_number: input.questionNumber,
        answer: hand.answer,
        gesture_confidence: Number(hand.gestureConfidence.toFixed(3)),
        identity_verification_method: method,
        identity_status: idStatus,
        timestamp: input.timestamp,
        confirmation_status: confStatus,
        published: false,
        track_id: trackId,
        history: [historyItem],
      };

  return { record, isChange };
}

/**
 * Grade multimodal answers against the official answer key.
 * Results remain `published: false` until `confirmAndPublishResults()` is called by teacher.
 */
export function gradeMultimodalAnswers(
  answers: MultimodalAnswerRecord[],
  correctAnswer: AnswerChoice,
  pointsPerQuestion = 1,
  teacherConfirmedPublish = false
): {
  graded: MultimodalAnswerRecord[];
  counts: Record<AnswerChoice, number>;
  correctCount: number;
  wrongCount: number;
  accuracyPercent: number;
  published: boolean;
} {
  const counts: Record<AnswerChoice, number> = { A: 0, B: 0, C: 0, D: 0 };
  let correctCount = 0;
  let wrongCount = 0;

  const graded = answers.map((ans) => {
    if (ans.answer) counts[ans.answer] += 1;
    const isCorrect = ans.answer === correctAnswer;
    if (ans.answer) {
      if (isCorrect) correctCount += 1;
      else wrongCount += 1;
    }
    return {
      ...ans,
      correct_answer: correctAnswer,
      is_correct: isCorrect,
      points_earned: isCorrect ? pointsPerQuestion : 0,
      confirmation_status: teacherConfirmedPublish ? 'teacher_confirmed' : ans.confirmation_status,
      published: teacherConfirmedPublish,
    };
  });

  const total = correctCount + wrongCount;
  return {
    graded,
    counts,
    correctCount,
    wrongCount,
    accuracyPercent: total > 0 ? Math.round((correctCount / total) * 100) : 0,
    published: teacherConfirmedPublish,
  };
}

/**
 * Resolve a teacher review item manually into a confirmed MultimodalAnswerRecord.
 */
export function resolveTeacherReview(params: {
  review: FusionPendingReviewItem;
  student: MultimodalStudentIdentity;
  answer: AnswerChoice;
  teacherName: string;
  existing?: MultimodalAnswerRecord;
  timestamp?: number;
}): {
  resolvedReview: FusionPendingReviewItem;
  answerRecord: MultimodalAnswerRecord;
} {
  const now = params.timestamp ?? Date.now();
  const docId = `${params.review.session_id}_${params.review.question_id}_${params.student.student_id}`;
  const histItem = {
    answer: params.answer,
    gesture_confidence: params.review.gesture_confidence,
    identity_verification_method: 'teacher_manual' as IdentityVerificationMethod,
    confirmation_status: 'teacher_confirmed' as ConfirmationStatus,
    reason: `TEACHER_RESOLVED_${params.review.reason}`,
    changed_by: params.teacherName,
    timestamp: now,
  };

  const answerRecord: MultimodalAnswerRecord = params.existing
    ? {
        ...params.existing,
        answer: params.answer,
        identity_verification_method: 'teacher_manual',
        identity_status: 'teacher_confirmed',
        confirmation_status: 'teacher_confirmed',
        timestamp: now,
        published: false,
        history: [...(params.existing.history || []), histItem],
      }
    : {
        id: docId,
        schemaVersion: MULTIMODAL_SCHEMA_VERSION,
        kind: 'aic_mm_answer',
        student_id: params.student.student_id,
        student_code: params.student.student_code,
        full_name: params.student.full_name,
        seat_id: params.student.seat_id,
        class_id: params.review.class_id,
        session_id: params.review.session_id,
        question_id: params.review.question_id,
        question_number: params.review.question_number,
        answer: params.answer,
        gesture_confidence: params.review.gesture_confidence,
        identity_verification_method: 'teacher_manual',
        identity_status: 'teacher_confirmed',
        timestamp: now,
        confirmation_status: 'teacher_confirmed',
        published: false,
        track_id: params.review.track_id,
        history: [histItem],
      };

  const resolvedReview: FusionPendingReviewItem = {
    ...params.review,
    resolved: true,
    resolved_by: params.teacherName,
    resolved_answer: params.answer,
    resolved_student_id: params.student.student_id,
  };

  return { resolvedReview, answerRecord };
}
