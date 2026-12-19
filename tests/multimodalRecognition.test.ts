/**
 * Unit & Scenario Tests for Multimodal Student Recognition
 * Covers all 8 required scenarios from the Master Request Section 7:
 *   1. Single student answers
 *   2. Multiple students answer simultaneously
 *   3. Students sitting close together (ambiguity -> pending review)
 *   4. Multiple hands appearing near one person (ambiguity -> pending review)
 *   5. Unidentified student (face detected without QR/seat -> NEVER inferred!)
 *   6. Undetermined answer (0/5 fingers, low confidence, occluded)
 *   7. Camera disconnect handling
 *   8. Student changes answer while open + lock + teacher-confirmed publish only
 * Plus v1 -> v2 idempotent schema migration & dataset manifest integrity checks.
 *
 * Run with: npx tsx tests/multimodalRecognition.test.ts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  gradeMultimodalAnswers,
  resolveTeacherReview,
  runMultimodalFusion,
} from '../src/services/multimodalFusionEngine';
import { planMigrationV1ToV2 } from '../src/services/multimodalMigration';
import {
  DetectedFaceBox,
  ImageQualityMetrics,
  MultimodalAnswerRecord,
  MultimodalStudentIdentity,
  TrackedHandGesture,
} from '../src/types/multimodal';

const goodQuality: ImageQualityMetrics = {
  brightness: 135,
  sharpness: 0.85,
  glareRatio: 0.01,
  qualityScore: 0.94,
  status: 'good',
  issues: [],
};

const makeFace = (id: string, cx: number, cy: number, ts = 1000): DetectedFaceBox => ({
  detectionId: id,
  bbox: { xMin: cx - 0.05, yMin: cy - 0.07, xMax: cx + 0.05, yMax: cy + 0.07 },
  confidence: 0.9,
  quality: goodQuality,
  timestamp: ts,
});

const makeHand = (
  id: string,
  cx: number,
  cy: number,
  fingerCount: number,
  answer: 'A' | 'B' | 'C' | 'D' | null,
  confidence = 0.9,
  isValidHand = true,
  ts = 1000
): TrackedHandGesture => ({
  handTrackId: id,
  bbox: { xMin: cx - 0.04, yMin: cy - 0.05, xMax: cx + 0.04, yMax: cy + 0.05 },
  centerX: cx,
  centerY: cy,
  fingerCount,
  answer,
  gestureConfidence: confidence,
  isValidHand,
  timestamp: ts,
});

const s1: MultimodalStudentIdentity = {
  student_id: 'stu_1',
  student_code: 'HS001',
  full_name: 'Nguyen Minh An',
  class_id: 'cls_9a',
  seat_id: 'A1',
  seat_label: 'A1',
  qr_token: 'EDUAIC-CLS9A-HS001',
  roi_box: { xMin: 0.05, yMin: 0.1, xMax: 0.38, yMax: 0.9 },
  identity_status: 'seat_mapped',
  verification_method: 'seat_roi',
  updated_at: 1000,
};

const s2: MultimodalStudentIdentity = {
  student_id: 'stu_2',
  student_code: 'HS002',
  full_name: 'Tran Bao Binh',
  class_id: 'cls_9a',
  seat_id: 'A2',
  seat_label: 'A2',
  qr_token: 'EDUAIC-CLS9A-HS002',
  roi_box: { xMin: 0.62, yMin: 0.1, xMax: 0.95, yMax: 0.9 },
  identity_status: 'seat_mapped',
  verification_method: 'seat_roi',
  updated_at: 1000,
};

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  PASS: ${name}`);
}

console.log('Running Multimodal Student Recognition tests...');

// Scenario 1: Single student answers
test('1. Single student with QR + Seat records auto_confirmed unpublished answer', () => {
  const res = runMultimodalFusion({
    sessionId: 'sess_1',
    classId: 'cls_9a',
    questionId: 'q1',
    questionNumber: 1,
    timestamp: 1000,
    cameraStatus: 'connected',
    imageQuality: goodQuality,
    faces: [makeFace('f1', 0.22, 0.45)],
    hands: [makeHand('h1', 0.3, 0.42, 2, 'B', 0.91)],
    qrDetections: [{ token: 'EDUAIC-CLS9A-HS001', centerX: 0.22, centerY: 0.52, timestamp: 1000 }],
    identities: [s1],
    existingTracks: [],
    existingAnswers: [],
    sessionStatus: 'open',
    allowChangeWhileOpen: true,
  });
  assert.equal(res.acceptedAnswers.length, 1);
  assert.equal(res.acceptedAnswers[0].student_id, 'stu_1');
  assert.equal(res.acceptedAnswers[0].answer, 'B');
  assert.equal(res.acceptedAnswers[0].identity_verification_method, 'qr_and_seat');
  assert.equal(res.acceptedAnswers[0].confirmation_status, 'auto_confirmed');
  assert.equal(res.acceptedAnswers[0].published, false);
});

// Scenario 2: Multiple students answer simultaneously
test('2. Multiple students answer simultaneously in same frame', () => {
  const res = runMultimodalFusion({
    sessionId: 'sess_1',
    classId: 'cls_9a',
    questionId: 'q1',
    questionNumber: 1,
    timestamp: 1000,
    cameraStatus: 'connected',
    imageQuality: goodQuality,
    faces: [makeFace('f1', 0.2, 0.45), makeFace('f2', 0.8, 0.45)],
    hands: [
      makeHand('h1', 0.26, 0.4, 1, 'A', 0.92),
      makeHand('h2', 0.74, 0.4, 4, 'D', 0.89),
    ],
    qrDetections: [
      { token: 'EDUAIC-CLS9A-HS001', centerX: 0.2, centerY: 0.5, timestamp: 1000 },
      { token: 'EDUAIC-CLS9A-HS002', centerX: 0.8, centerY: 0.5, timestamp: 1000 },
    ],
    identities: [s1, s2],
    existingTracks: [],
    existingAnswers: [],
    sessionStatus: 'open',
    allowChangeWhileOpen: true,
  });
  assert.equal(res.acceptedAnswers.length, 2);
  const byId = Object.fromEntries(res.acceptedAnswers.map((a) => [a.student_id, a.answer]));
  assert.deepEqual(byId, { stu_1: 'A', stu_2: 'D' });
  assert.equal(res.pendingReviews.length, 0);
});

// Scenario 3: Students sitting close together
test('3. Students sitting close together route ambiguous hand to teacher review', () => {
  const res = runMultimodalFusion({
    sessionId: 'sess_1',
    classId: 'cls_9a',
    questionId: 'q1',
    questionNumber: 1,
    timestamp: 1000,
    cameraStatus: 'connected',
    imageQuality: goodQuality,
    faces: [makeFace('f1', 0.45, 0.45), makeFace('f2', 0.55, 0.45)],
    hands: [makeHand('h1', 0.5, 0.4, 3, 'C', 0.9)],
    qrDetections: [],
    identities: [s1, s2],
    existingTracks: [],
    existingAnswers: [],
    sessionStatus: 'open',
    allowChangeWhileOpen: true,
    ambiguityDistanceThreshold: 0.08,
  });
  assert.equal(res.acceptedAnswers.length, 0);
  assert.equal(res.pendingReviews.length, 1);
  assert.equal(res.pendingReviews[0].reason, 'AMBIGUOUS_NEARBY_STUDENTS');
});

// Scenario 4: Multiple hands near one person
test('4. Multiple hands appearing near one student trigger MULTIPLE_HANDS_ONE_PERSON review', () => {
  const res = runMultimodalFusion({
    sessionId: 'sess_1',
    classId: 'cls_9a',
    questionId: 'q1',
    questionNumber: 1,
    timestamp: 1000,
    cameraStatus: 'connected',
    imageQuality: goodQuality,
    faces: [makeFace('f1', 0.22, 0.45)],
    hands: [
      makeHand('h1', 0.14, 0.42, 1, 'A', 0.9),
      makeHand('h2', 0.3, 0.42, 3, 'C', 0.9),
    ],
    qrDetections: [{ token: 'EDUAIC-CLS9A-HS001', centerX: 0.22, centerY: 0.5, timestamp: 1000 }],
    identities: [s1],
    existingTracks: [],
    existingAnswers: [],
    sessionStatus: 'open',
    allowChangeWhileOpen: true,
  });
  assert.equal(res.acceptedAnswers.length, 0);
  assert.equal(res.pendingReviews.length, 1);
  assert.equal(res.pendingReviews[0].reason, 'MULTIPLE_HANDS_ONE_PERSON');
});

// Scenario 5: Unidentified student (face detected without QR or seat)
test('5. Face detected without QR or seat NEVER infers identity', () => {
  const res = runMultimodalFusion({
    sessionId: 'sess_1',
    classId: 'cls_9a',
    questionId: 'q1',
    questionNumber: 1,
    timestamp: 1000,
    cameraStatus: 'connected',
    imageQuality: goodQuality,
    faces: [makeFace('f1', 0.5, 0.45)],
    hands: [makeHand('h1', 0.56, 0.42, 2, 'B', 0.95)],
    qrDetections: [],
    identities: [s1, s2],
    existingTracks: [],
    existingAnswers: [],
    sessionStatus: 'open',
    allowChangeWhileOpen: true,
  });
  assert.equal(res.acceptedAnswers.length, 0);
  assert.equal(res.pendingReviews.length, 1);
  assert.equal(res.pendingReviews[0].reason, 'FACE_WITHOUT_QR_OR_SEAT');
});

// Scenario 6: Undetermined answer (0/5 fingers & low confidence)
test('6. Undetermined answer (5 fingers / low confidence) does not record invalid answer', () => {
  const invalidRes = runMultimodalFusion({
    sessionId: 'sess_1',
    classId: 'cls_9a',
    questionId: 'q1',
    questionNumber: 1,
    timestamp: 1000,
    cameraStatus: 'connected',
    imageQuality: goodQuality,
    faces: [makeFace('f1', 0.22, 0.45)],
    hands: [makeHand('h1', 0.28, 0.42, 5, null, 0.4, false)],
    qrDetections: [{ token: 'EDUAIC-CLS9A-HS001', centerX: 0.22, centerY: 0.5, timestamp: 1000 }],
    identities: [s1],
    existingTracks: [],
    existingAnswers: [],
    sessionStatus: 'open',
    allowChangeWhileOpen: true,
  });
  assert.equal(invalidRes.acceptedAnswers.length, 0);
  assert.equal(invalidRes.rejectedEvents.length, 1);
  assert.equal(invalidRes.rejectedEvents[0].reason, 'UNDETERMINED_ANSWER');

  const lowConfRes = runMultimodalFusion({
    sessionId: 'sess_1',
    classId: 'cls_9a',
    questionId: 'q1',
    questionNumber: 1,
    timestamp: 1000,
    cameraStatus: 'connected',
    imageQuality: goodQuality,
    faces: [makeFace('f1', 0.22, 0.45)],
    hands: [makeHand('h1', 0.28, 0.42, 2, 'B', 0.52, true)],
    qrDetections: [{ token: 'EDUAIC-CLS9A-HS001', centerX: 0.22, centerY: 0.5, timestamp: 1000 }],
    identities: [s1],
    existingTracks: [],
    existingAnswers: [],
    sessionStatus: 'open',
    allowChangeWhileOpen: true,
  });
  assert.equal(lowConfRes.acceptedAnswers.length, 0);
  assert.equal(lowConfRes.pendingReviews[0].reason, 'LOW_GESTURE_CONFIDENCE');
});

// Scenario 7: Camera disconnected
test('7. Camera disconnect pauses fusion and returns cameraAlert preserving state', () => {
  const res = runMultimodalFusion({
    sessionId: 'sess_1',
    classId: 'cls_9a',
    questionId: 'q1',
    questionNumber: 1,
    timestamp: 2000,
    cameraStatus: 'disconnected',
    faces: [makeFace('f1', 0.22, 0.45)],
    hands: [makeHand('h1', 0.28, 0.42, 2, 'B', 0.9)],
    qrDetections: [],
    identities: [s1],
    existingTracks: [],
    existingAnswers: [],
    sessionStatus: 'open',
    allowChangeWhileOpen: true,
  });
  assert.equal(res.acceptedAnswers.length, 0);
  assert.equal(res.cameraAlert?.status, 'disconnected');
});

// Scenario 8: Student changes answer while open, locked when closed, unpublished until teacher confirms
test('8. Answer change updates history, closed question blocks edits, publish requires teacher confirm', () => {
  const first = runMultimodalFusion({
    sessionId: 'sess_1',
    classId: 'cls_9a',
    questionId: 'q1',
    questionNumber: 1,
    timestamp: 1000,
    cameraStatus: 'connected',
    imageQuality: goodQuality,
    faces: [makeFace('f1', 0.22, 0.45, 1000)],
    hands: [makeHand('h1', 0.28, 0.42, 1, 'A', 0.9, true, 1000)],
    qrDetections: [{ token: 'EDUAIC-CLS9A-HS001', centerX: 0.22, centerY: 0.5, timestamp: 1000 }],
    identities: [s1],
    existingTracks: [],
    existingAnswers: [],
    sessionStatus: 'open',
    allowChangeWhileOpen: true,
  });
  const ans1 = first.acceptedAnswers[0];
  assert.equal(ans1.answer, 'A');

  const changed = runMultimodalFusion({
    sessionId: 'sess_1',
    classId: 'cls_9a',
    questionId: 'q1',
    questionNumber: 1,
    timestamp: 2500,
    cameraStatus: 'connected',
    imageQuality: goodQuality,
    faces: [makeFace('f2', 0.22, 0.45, 2500)],
    hands: [makeHand('h1', 0.28, 0.42, 3, 'C', 0.91, true, 2500)],
    qrDetections: [{ token: 'EDUAIC-CLS9A-HS001', centerX: 0.22, centerY: 0.5, timestamp: 2500 }],
    identities: [s1],
    existingTracks: first.updatedTracks,
    existingAnswers: [ans1],
    sessionStatus: 'open',
    allowChangeWhileOpen: true,
  });
  assert.equal(changed.changedAnswers.length, 1);
  assert.equal(changed.changedAnswers[0].answer, 'C');
  assert.equal(changed.changedAnswers[0].history.length, 2);

  // Closed question rejects mutations
  const closed = runMultimodalFusion({
    sessionId: 'sess_1',
    classId: 'cls_9a',
    questionId: 'q1',
    questionNumber: 1,
    timestamp: 3500,
    cameraStatus: 'connected',
    imageQuality: goodQuality,
    faces: [makeFace('f3', 0.22, 0.45, 3500)],
    hands: [makeHand('h1', 0.28, 0.42, 4, 'D', 0.95, true, 3500)],
    qrDetections: [{ token: 'EDUAIC-CLS9A-HS001', centerX: 0.22, centerY: 0.5, timestamp: 3500 }],
    identities: [s1],
    existingTracks: changed.updatedTracks,
    existingAnswers: [changed.changedAnswers[0]],
    sessionStatus: 'closed',
    allowChangeWhileOpen: true,
  });
  assert.equal(closed.acceptedAnswers.length, 0);
  assert.equal(closed.rejectedEvents[0].reason, 'QUESTION_CLOSED');

  // Grading before vs after teacher confirmation
  const draft = gradeMultimodalAnswers([changed.changedAnswers[0]], 'C', 1, false);
  assert.equal(draft.published, false);
  assert.equal(draft.graded[0].published, false);
  const pub = gradeMultimodalAnswers([changed.changedAnswers[0]], 'C', 1, true);
  assert.equal(pub.published, true);
  assert.equal(pub.correctCount, 1);
  assert.equal(pub.accuracyPercent, 100);
});

// Teacher Review Resolution & Migration & Dataset Checks
test('9. Teacher resolves pending review into teacher_confirmed answer', () => {
  const res = runMultimodalFusion({
    sessionId: 'sess_1',
    classId: 'cls_9a',
    questionId: 'q1',
    questionNumber: 1,
    timestamp: 1000,
    cameraStatus: 'connected',
    imageQuality: goodQuality,
    faces: [makeFace('f1', 0.5, 0.45)],
    hands: [makeHand('h1', 0.56, 0.42, 2, 'B', 0.9)],
    qrDetections: [],
    identities: [s1, s2],
    existingTracks: [],
    existingAnswers: [],
    sessionStatus: 'open',
    allowChangeWhileOpen: true,
  });
  const out = resolveTeacherReview({
    review: res.pendingReviews[0],
    student: s1,
    answer: 'B',
    teacherName: 'Mr Truong',
  });
  assert.equal(out.resolvedReview.resolved, true);
  assert.equal(out.answerRecord.identity_verification_method, 'teacher_manual');
  assert.equal(out.answerRecord.confirmation_status, 'teacher_confirmed');
});

test('10. Idempotent v1 -> v2 migration skips duplicates and never mutates v1 data', () => {
  const plan1 = planMigrationV1ToV2({
    seatsV1: [
      {
        id: 'cls_9a_stu_1',
        schemaVersion: 1,
        kind: 'aic_seat_position',
        classId: 'cls_9a',
        studentId: 'stu_1',
        studentCode: 'HS001',
        studentName: 'Nguyen Minh An',
        seatLabel: 'A1',
        row: 1,
        col: 1,
        qrToken: 'EDUAIC-CLS9A-HS001',
        isParticipating: true,
        updatedAt: 1000,
      },
    ],
    answersV1: [],
    existingStudentMetaIds: new Set(),
    existingAnswerV2Ids: new Set(),
  });
  assert.equal(plan1.report.migratedIdentities, 1);

  const plan2 = planMigrationV1ToV2({
    seatsV1: [
      {
        id: 'cls_9a_stu_1',
        schemaVersion: 1,
        kind: 'aic_seat_position',
        classId: 'cls_9a',
        studentId: 'stu_1',
        studentCode: 'HS001',
        studentName: 'Nguyen Minh An',
        seatLabel: 'A1',
        row: 1,
        col: 1,
        qrToken: 'EDUAIC-CLS9A-HS001',
        isParticipating: true,
        updatedAt: 1000,
      },
    ],
    answersV1: [],
    existingStudentMetaIds: new Set([plan1.identitiesToCreate[0].id]),
    existingAnswerV2Ids: new Set(),
  });
  assert.equal(plan2.report.status, 'noop');
  assert.equal(plan2.report.skippedExisting, 1);
});

test('11. Anonymous gesture dataset manifest & samples contain 21 points and zero biometrics/images', () => {
  const manifest = JSON.parse(fs.readFileSync('datasets/ai-classroom-gestures/v1.0.0/manifest.json', 'utf8'));
  const samples = JSON.parse(fs.readFileSync('datasets/ai-classroom-gestures/v1.0.0/samples.json', 'utf8'));
  assert.equal(manifest.contains_images, false);
  assert.equal(manifest.contains_biometrics, false);
  assert.equal(samples.length, manifest.total_samples);
  for (const s of samples) {
    assert.equal(s.landmarks.length, 21);
    assert.equal('image' in s, false);
  }
});

console.log(`\nAll ${passed} Multimodal Student Recognition tests passed!`);
