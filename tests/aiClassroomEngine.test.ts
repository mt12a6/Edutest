/**
 * Unit tests for AI Classroom Hand Gesture Classifier, Temporal Filter,
 * and AI Answer Engine state machine.
 *
 * Run with: npx tsx tests/aiClassroomEngine.test.ts
 */

import assert from 'node:assert/strict';
import {
  classifyHandLandmarks,
  matchBoundingBoxToSeatRoi,
  TemporalGestureFilter,
} from '../src/utils/handGestureClassifier';
import {
  buildAnswerDocKey,
  gradeQuestionAnswers,
  mapFingerCountToAnswer,
  processGestureInput,
} from '../src/services/aiAnswerEngine';
import {
  AnswerEngineInput,
  NormalizedPoint3D,
  StudentAnswerRecord,
} from '../src/types/aiClassroom';

/**
 * Helper to synthesize a realistic 21-point upright right hand facing camera.
 */
function buildSyntheticHand(
  raised: {
    thumb?: boolean;
    index?: boolean;
    middle?: boolean;
    ring?: boolean;
    pinky?: boolean;
  },
  options?: { scale?: number; upsideDown?: boolean }
): NormalizedPoint3D[] {
  const s = options?.scale ?? 1.0;
  const dir = options?.upsideDown ? 1 : -1;
  const wx = 0.5;
  const wy = options?.upsideDown ? 0.35 : 0.72;

  const pt = (dx: number, dy: number): NormalizedPoint3D => ({
    x: wx + dx * s,
    y: wy + dy * dir * s,
    z: 0,
  });

  const finger = (baseX: number, baseY: number, isOpen: boolean): [NormalizedPoint3D, NormalizedPoint3D, NormalizedPoint3D, NormalizedPoint3D] => {
    const mcp = pt(baseX, baseY);
    if (isOpen) {
      return [
        mcp,
        pt(baseX, baseY + 0.065),
        pt(baseX, baseY + 0.115),
        pt(baseX, baseY + 0.155),
      ];
    }
    // Curled finger: tip stays near MCP below PIP
    return [
      mcp,
      pt(baseX, baseY + 0.055),
      pt(baseX, baseY + 0.03),
      pt(baseX, baseY + 0.015),
    ];
  };

  const thumb: [NormalizedPoint3D, NormalizedPoint3D, NormalizedPoint3D, NormalizedPoint3D] =
    raised.thumb
      ? [pt(-0.04, 0.02), pt(-0.085, 0.055), pt(-0.13, 0.085), pt(-0.175, 0.115)]
      : [pt(-0.035, 0.02), pt(-0.055, 0.065), pt(-0.03, 0.095), pt(0.0, 0.105)];

  const index = finger(-0.055, 0.12, Boolean(raised.index));
  const middle = finger(-0.015, 0.13, Boolean(raised.middle));
  const ring = finger(0.025, 0.122, Boolean(raised.ring));
  const pinky = finger(0.062, 0.105, Boolean(raised.pinky));

  return [pt(0, 0), ...thumb, ...index, ...middle, ...ring, ...pinky];
}

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  PASS: ${name}`);
}

console.log('Running AI Classroom unit tests...');

// ==================== CLASSIFIER TESTS ====================

test('1 finger raised -> A', () => {
  const res = classifyHandLandmarks(buildSyntheticHand({ index: true }), 0.9);
  assert.equal(res.isValidHand, true);
  assert.equal(res.fingerCount, 1);
  assert.equal(res.answer, 'A');
  assert.ok(res.confidence >= 0.85, `expected >= 0.85, got ${res.confidence}`);
});

test('2 fingers raised -> B', () => {
  const res = classifyHandLandmarks(buildSyntheticHand({ index: true, middle: true }), 0.9);
  assert.equal(res.isValidHand, true);
  assert.equal(res.fingerCount, 2);
  assert.equal(res.answer, 'B');
});

test('3 fingers raised -> C', () => {
  const res = classifyHandLandmarks(
    buildSyntheticHand({ index: true, middle: true, ring: true }),
    0.9
  );
  assert.equal(res.isValidHand, true);
  assert.equal(res.fingerCount, 3);
  assert.equal(res.answer, 'C');
});

test('4 fingers raised -> D', () => {
  const res = classifyHandLandmarks(
    buildSyntheticHand({ index: true, middle: true, ring: true, pinky: true }),
    0.9
  );
  assert.equal(res.isValidHand, true);
  assert.equal(res.fingerCount, 4);
  assert.equal(res.answer, 'D');
});

test('0 fingers (fist) is rejected', () => {
  const res = classifyHandLandmarks(buildSyntheticHand({}), 0.9);
  assert.equal(res.isValidHand, false);
  assert.equal(res.fingerCount, 0);
  assert.equal(res.answer, null);
  assert.equal(res.invalidReason, 'NO_FINGERS_RAISED');
});

test('5 fingers (open palm) is rejected', () => {
  const res = classifyHandLandmarks(
    buildSyntheticHand({ thumb: true, index: true, middle: true, ring: true, pinky: true }),
    0.9
  );
  assert.equal(res.isValidHand, false);
  assert.equal(res.fingerCount, 5);
  assert.equal(res.answer, null);
  assert.equal(res.invalidReason, 'FIVE_FINGERS_NOT_AN_OPTION');
});

test('Distant/tiny hand is rejected', () => {
  const res = classifyHandLandmarks(buildSyntheticHand({ index: true }, { scale: 0.25 }), 0.9);
  assert.equal(res.isValidHand, false);
  assert.equal(res.invalidReason, 'HAND_TOO_SMALL_OR_DISTANT');
});

test('Upside-down hand is rejected', () => {
  const res = classifyHandLandmarks(
    buildSyntheticHand({ index: true, middle: true }, { upsideDown: true }),
    0.9
  );
  assert.equal(res.isValidHand, false);
  assert.equal(res.invalidReason, 'HAND_NOT_UPRIGHT');
});

test('Invalid landmarks array (< 21 points) is rejected', () => {
  const res = classifyHandLandmarks([{ x: 0.5, y: 0.5 }], 0.9);
  assert.equal(res.isValidHand, false);
  assert.equal(res.invalidReason, 'INVALID_LANDMARKS');
});

// ==================== TEMPORAL FILTER & ROI TESTS ====================

test('TemporalGestureFilter suppresses flicker and stabilizes after minFrames', () => {
  const filter = new TemporalGestureFilter({ windowMs: 1200, minFrames: 4, requiredRatio: 0.7 });
  const baseTs = 10000;
  assert.equal(filter.push('s1', { isValidHand: true, fingerCount: 2, answer: 'B', confidence: 0.88 }, baseTs).isStable, false);
  assert.equal(filter.push('s1', { isValidHand: true, fingerCount: 3, answer: 'C', confidence: 0.75 }, baseTs + 80).isStable, false);
  assert.equal(filter.push('s1', { isValidHand: true, fingerCount: 2, answer: 'B', confidence: 0.9 }, baseTs + 160).isStable, false);
  assert.equal(filter.push('s1', { isValidHand: true, fingerCount: 2, answer: 'B', confidence: 0.91 }, baseTs + 240).isStable, true);
  const final = filter.push('s1', { isValidHand: true, fingerCount: 2, answer: 'B', confidence: 0.92 }, baseTs + 320);
  assert.equal(final.isStable, true);
  assert.equal(final.answer, 'B');
  assert.equal(final.fingerCount, 2);
});

test('matchBoundingBoxToSeatRoi maps hand center to matching student ROI', () => {
  const matched = matchBoundingBoxToSeatRoi(
    { xMin: 0.1, yMin: 0.2, xMax: 0.3, yMax: 0.4 },
    [
      { studentId: 'st1', studentCode: 'HS01', roiBox: { xMin: 0, yMin: 0, xMax: 0.4, yMax: 0.5 } },
      { studentId: 'st2', studentCode: 'HS02', roiBox: { xMin: 0.5, yMin: 0, xMax: 1.0, yMax: 0.5 } },
    ]
  );
  assert.deepEqual(matched, { studentId: 'st1', studentCode: 'HS01' });
});

// ==================== AI ANSWER ENGINE TESTS ====================

const baseSession = {
  status: 'open' as const,
  minConfidence: 0.72,
  allowChangeWhileOpen: true,
  currentQuestionId: 'q1',
};

const baseInput = (overrides: Partial<AnswerEngineInput> = {}): AnswerEngineInput => ({
  studentId: 'st1',
  studentCode: 'HS01',
  studentName: 'Nguyen Van A',
  seatLabel: 'A1',
  classId: 'cls9a1',
  examId: 'exam1',
  sessionId: 'sess1',
  questionId: 'q1',
  questionNumber: 1,
  fingerCount: 2,
  confidence: 0.9,
  timestamp: 1000,
  source: 'browser_mediapipe',
  isValidHand: true,
  ...overrides,
});

test('mapFingerCountToAnswer maps 1..4 strictly and rejects others', () => {
  assert.equal(mapFingerCountToAnswer(1), 'A');
  assert.equal(mapFingerCountToAnswer(2), 'B');
  assert.equal(mapFingerCountToAnswer(3), 'C');
  assert.equal(mapFingerCountToAnswer(4), 'D');
  assert.equal(mapFingerCountToAnswer(0), null);
  assert.equal(mapFingerCountToAnswer(5), null);
  assert.equal(mapFingerCountToAnswer(2.5), null);
});

test('High confidence gesture while open -> CONFIRMED and creates answer record', () => {
  const out = processGestureInput(baseInput({ fingerCount: 1, confidence: 0.91 }), baseSession);
  assert.equal(out.accepted, true);
  assert.equal(out.recognitionStatus, 'CONFIRMED');
  assert.equal(out.answer, 'A');
  assert.equal(out.record?.id, buildAnswerDocKey('sess1', 'q1', 'st1'));
  assert.equal(out.record?.history.length, 1);
});

test('Medium confidence (0.72..0.84) -> PENDING', () => {
  const out = processGestureInput(baseInput({ fingerCount: 3, confidence: 0.78 }), baseSession);
  assert.equal(out.accepted, true);
  assert.equal(out.recognitionStatus, 'PENDING');
  assert.equal(out.answer, 'C');
});

test('Low confidence (<0.72) -> LOW_CONFIDENCE and does not overwrite', () => {
  const out = processGestureInput(baseInput({ fingerCount: 4, confidence: 0.5 }), baseSession);
  assert.equal(out.accepted, false);
  assert.equal(out.recognitionStatus, 'LOW_CONFIDENCE');
  assert.equal(out.record, undefined);
});

test('Duplicate identical answer is suppressed', () => {
  const first = processGestureInput(baseInput({ fingerCount: 2, confidence: 0.9, timestamp: 1000 }), baseSession);
  assert.ok(first.record);
  const dup = processGestureInput(
    baseInput({ fingerCount: 2, confidence: 0.92, timestamp: 1500 }),
    baseSession,
    first.record
  );
  assert.equal(dup.accepted, false);
  assert.equal(dup.isDuplicate, true);
  assert.equal(dup.record?.history.length, 1);
});

test('Changing answer while open records history', () => {
  const first = processGestureInput(baseInput({ fingerCount: 2, confidence: 0.9, timestamp: 1000 }), baseSession);
  assert.ok(first.record);
  const changed = processGestureInput(
    baseInput({ fingerCount: 4, confidence: 0.89, timestamp: 2500 }),
    baseSession,
    first.record
  );
  assert.equal(changed.accepted, true);
  assert.equal(changed.isChange, true);
  assert.equal(changed.answer, 'D');
  assert.equal(changed.record?.history.length, 2);
});

test('Closed question rejects camera gestures, allows manual teacher override', () => {
  const closedSession = { ...baseSession, status: 'closed' as const };
  const camOut = processGestureInput(baseInput({ fingerCount: 1 }), closedSession);
  assert.equal(camOut.accepted, false);
  assert.equal(camOut.reason, 'QUESTION_NOT_OPEN');

  const manualOut = processGestureInput(
    baseInput({ fingerCount: 3, source: 'manual_override', confidence: 1 }),
    closedSession
  );
  assert.equal(manualOut.accepted, true);
  assert.equal(manualOut.answer, 'C');
  assert.equal(manualOut.record?.isConfirmedByTeacher, true);
});

test('Finalized session rejects even manual override', () => {
  const finSession = { ...baseSession, status: 'finalized' as const };
  const out = processGestureInput(
    baseInput({ fingerCount: 2, source: 'manual_override', confidence: 1 }),
    finSession
  );
  assert.equal(out.accepted, false);
  assert.equal(out.reason, 'SESSION_FINALIZED');
});

test('gradeQuestionAnswers computes distribution and accuracy accurately', () => {
  const r1 = processGestureInput(baseInput({ studentId: 's1', studentCode: '1', fingerCount: 2 }), baseSession).record as StudentAnswerRecord;
  const r2 = processGestureInput(baseInput({ studentId: 's2', studentCode: '2', fingerCount: 2 }), baseSession).record as StudentAnswerRecord;
  const r3 = processGestureInput(baseInput({ studentId: 's3', studentCode: '3', fingerCount: 1 }), baseSession).record as StudentAnswerRecord;
  const r4 = processGestureInput(baseInput({ studentId: 's4', studentCode: '4', fingerCount: 4 }), baseSession).record as StudentAnswerRecord;

  const summary = gradeQuestionAnswers([r1, r2, r3, r4], 'B', 1);
  assert.deepEqual(summary.counts, { A: 1, B: 2, C: 0, D: 1 });
  assert.equal(summary.correctCount, 2);
  assert.equal(summary.wrongCount, 2);
  assert.equal(summary.accuracyPercent, 50);
});

console.log(`\nAll ${passed} AI Classroom unit tests passed!`);
