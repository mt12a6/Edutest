/**
 * AI Answer Engine — Central State Machine for Student Gesture Answers
 *
 * Responsibilities:
 *   - Map finger count (1..4) -> A/B/C/D
 *   - Enforce confidence thresholds (LOW_CONFIDENCE vs PENDING/CONFIRMED vs REJECTED)
 *   - Deduplicate repeated detections of the same answer
 *   - Allow students to change answers while question is open
 *   - Reject mutations after question is closed/finalized
 *   - Record immutable history of changes
 *   - Never auto-publish/sync official grades without teacher confirmation
 */

import {
  AI_CLASSROOM_SCHEMA_VERSION,
  AnswerChoice,
  AnswerEngineInput,
  AnswerEngineOutput,
  CvSourceMode,
  GestureEventRecord,
  RecognitionStatus,
  ResponseSessionRecord,
  StudentAnswerRecord,
} from '../types/aiClassroom';
import { FINGER_TO_ANSWER } from '../utils/handGestureClassifier';

export interface EngineOptions {
  minConfidence?: number; // Default 0.72
  autoConfirmThreshold?: number; // Default 0.85
  allowChangeWhileOpen?: boolean; // Default true
  dedupeWindowMs?: number; // Default 1500
}

export function buildAnswerDocKey(
  sessionId: string,
  questionId: string,
  studentId: string
): string {
  return `${sessionId}_${questionId}_${studentId}`;
}

export function mapFingerCountToAnswer(fingerCount: number): AnswerChoice | null {
  if (!Number.isInteger(fingerCount)) return null;
  return FINGER_TO_ANSWER[fingerCount] ?? null;
}

function makeEventId(input: AnswerEngineInput): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `evt_${input.timestamp}_${input.studentCode || input.studentId}_${rand}`;
}

/**
 * Evaluate a single gesture detection against session rules and existing answer record.
 * Pure & deterministic — safe for unit tests, browser client, and server validation.
 */
export function processGestureInput(
  input: AnswerEngineInput,
  session: Pick<
    ResponseSessionRecord,
    'status' | 'minConfidence' | 'allowChangeWhileOpen' | 'currentQuestionId'
  >,
  existingAnswer?: StudentAnswerRecord | null,
  options: EngineOptions = {}
): AnswerEngineOutput {
  const source: CvSourceMode = input.source || 'browser_mediapipe';
  const minConfidence = options.minConfidence ?? session.minConfidence ?? 0.72;
  const autoConfirmThreshold = options.autoConfirmThreshold ?? 0.85;
  const allowChangeWhileOpen = options.allowChangeWhileOpen ?? session.allowChangeWhileOpen ?? true;
  const dedupeWindowMs = options.dedupeWindowMs ?? 1500;
  const isManual = source === 'manual_override';

  const mappedAnswer = mapFingerCountToAnswer(input.fingerCount);

  const makeEvent = (
    status: RecognitionStatus,
    answer: AnswerChoice | null,
    reason?: string
  ): GestureEventRecord => ({
    id: makeEventId(input),
    schemaVersion: AI_CLASSROOM_SCHEMA_VERSION,
    kind: 'aic_gesture_event',
    sessionId: input.sessionId,
    classId: input.classId,
    questionId: input.questionId,
    studentId: input.studentId,
    studentCode: input.studentCode,
    fingerCount: input.fingerCount,
    mappedAnswer: answer,
    confidence: Number(Math.max(0, Math.min(1, input.confidence)).toFixed(3)),
    status,
    source,
    reason,
    timestamp: input.timestamp,
  });

  // 1. Validate question is open (manual teacher override allowed before finalization)
  if (session.status !== 'open' && !isManual) {
    const event = makeEvent('REJECTED', mappedAnswer, 'QUESTION_NOT_OPEN');
    return {
      studentId: input.studentId,
      answer: mappedAnswer,
      confidence: event.confidence,
      recognitionStatus: 'REJECTED',
      timestamp: input.timestamp,
      accepted: false,
      isDuplicate: false,
      isChange: false,
      reason: 'QUESTION_NOT_OPEN',
      event,
    };
  }

  if (session.status === 'finalized') {
    const event = makeEvent('REJECTED', mappedAnswer, 'SESSION_FINALIZED');
    return {
      studentId: input.studentId,
      answer: mappedAnswer,
      confidence: event.confidence,
      recognitionStatus: 'REJECTED',
      timestamp: input.timestamp,
      accepted: false,
      isDuplicate: false,
      isChange: false,
      reason: 'SESSION_FINALIZED',
      event,
    };
  }

  // 2. Reject invalid hand detections or out-of-range finger counts (except manual override)
  if (!isManual && (input.isValidHand === false || !mappedAnswer)) {
    const reason = input.invalidReason || (!mappedAnswer ? 'OUT_OF_RANGE_FINGERS' : 'INVALID_HAND');
    const event = makeEvent('REJECTED', null, reason);
    return {
      studentId: input.studentId,
      answer: null,
      confidence: event.confidence,
      recognitionStatus: 'REJECTED',
      timestamp: input.timestamp,
      accepted: false,
      isDuplicate: false,
      isChange: false,
      reason,
      event,
    };
  }

  // 3. Reject low-confidence detections without overwriting a valid answer
  if (!isManual && input.confidence < minConfidence) {
    const event = makeEvent('LOW_CONFIDENCE', mappedAnswer, 'CONFIDENCE_BELOW_THRESHOLD');
    return {
      studentId: input.studentId,
      answer: mappedAnswer,
      confidence: event.confidence,
      recognitionStatus: 'LOW_CONFIDENCE',
      timestamp: input.timestamp,
      accepted: false,
      isDuplicate: false,
      isChange: false,
      reason: 'CONFIDENCE_BELOW_THRESHOLD',
      event,
    };
  }

  const finalAnswer: AnswerChoice | null = mappedAnswer;
  if (!finalAnswer) {
    const event = makeEvent('REJECTED', null, 'MISSING_ANSWER');
    return {
      studentId: input.studentId,
      answer: null,
      confidence: event.confidence,
      recognitionStatus: 'REJECTED',
      timestamp: input.timestamp,
      accepted: false,
      isDuplicate: false,
      isChange: false,
      reason: 'MISSING_ANSWER',
      event,
    };
  }

  // 4. Deduplicate identical repeated answer (no DB churn / duplicate records)
  if (existingAnswer && !isManual) {
    const sameAnswer = existingAnswer.answer === finalAnswer;
    const withinWindow = input.timestamp - existingAnswer.updatedAt < dedupeWindowMs;

    if (sameAnswer) {
      const status: RecognitionStatus = existingAnswer.status;
      const reason = withinWindow ? 'DUPLICATE_WITHIN_WINDOW' : 'DUPLICATE_SAME_ANSWER';
      const event = makeEvent('DETECTED', finalAnswer, reason);
      return {
        studentId: input.studentId,
        answer: finalAnswer,
        confidence: event.confidence,
        recognitionStatus: status,
        timestamp: input.timestamp,
        accepted: false,
        isDuplicate: true,
        isChange: false,
        reason,
        record: existingAnswer,
        event,
      };
    }

    if (!allowChangeWhileOpen) {
      const event = makeEvent('REJECTED', finalAnswer, 'ANSWER_LOCKED_AFTER_FIRST_SUBMIT');
      return {
        studentId: input.studentId,
        answer: finalAnswer,
        confidence: event.confidence,
        recognitionStatus: 'REJECTED',
        timestamp: input.timestamp,
        accepted: false,
        isDuplicate: false,
        isChange: false,
        reason: 'ANSWER_LOCKED_AFTER_FIRST_SUBMIT',
        record: existingAnswer,
        event,
      };
    }
  }

  // 5. Determine recognition status
  const status: RecognitionStatus =
    isManual || input.confidence >= autoConfirmThreshold ? 'CONFIRMED' : 'PENDING';
  const isChange = Boolean(existingAnswer && existingAnswer.answer !== finalAnswer);
  const event = makeEvent(
    status,
    finalAnswer,
    isManual ? 'MANUAL_TEACHER_OVERRIDE' : isChange ? 'ANSWER_CHANGED' : 'ANSWER_RECORDED'
  );

  const historyEntry = {
    answer: finalAnswer,
    confidence: event.confidence,
    status,
    source,
    reason: event.reason,
    timestamp: input.timestamp,
  };

  const docId = buildAnswerDocKey(input.sessionId, input.questionId, input.studentId);
  const record: StudentAnswerRecord = existingAnswer
    ? {
        ...existingAnswer,
        fingerCount: input.fingerCount,
        answer: finalAnswer,
        confidence: event.confidence,
        status,
        source,
        isConfirmedByTeacher: isManual ? true : existingAnswer.isConfirmedByTeacher,
        updatedAt: input.timestamp,
        history: [...(existingAnswer.history || []), historyEntry],
      }
    : {
        id: docId,
        schemaVersion: AI_CLASSROOM_SCHEMA_VERSION,
        kind: 'aic_student_answer',
        sessionId: input.sessionId,
        classId: input.classId,
        examId: input.examId,
        questionId: input.questionId,
        questionNumber: input.questionNumber,
        studentId: input.studentId,
        studentCode: input.studentCode,
        studentName: input.studentName,
        seatLabel: input.seatLabel,
        fingerCount: input.fingerCount,
        answer: finalAnswer,
        confidence: event.confidence,
        status,
        source,
        isConfirmedByTeacher: isManual,
        firstDetectedAt: input.timestamp,
        updatedAt: input.timestamp,
        history: [historyEntry],
      };

  return {
    studentId: input.studentId,
    answer: finalAnswer,
    confidence: event.confidence,
    recognitionStatus: status,
    timestamp: input.timestamp,
    accepted: true,
    isDuplicate: false,
    isChange,
    reason: event.reason,
    record,
    event,
  };
}

/**
 * Score all final student answers for a question against the correct option.
 */
export function gradeQuestionAnswers(
  answers: StudentAnswerRecord[],
  correctAnswer: AnswerChoice,
  pointsPerQuestion = 1
): {
  graded: StudentAnswerRecord[];
  counts: Record<AnswerChoice, number>;
  correctCount: number;
  wrongCount: number;
  accuracyPercent: number;
} {
  const counts: Record<AnswerChoice, number> = { A: 0, B: 0, C: 0, D: 0 };
  let correctCount = 0;
  let wrongCount = 0;

  const graded = answers.map((rec) => {
    if (rec.answer) counts[rec.answer] += 1;
    const isCorrect = rec.answer === correctAnswer;
    if (rec.answer) {
      if (isCorrect) correctCount += 1;
      else wrongCount += 1;
    }
    return {
      ...rec,
      correctAnswer,
      isCorrect,
      pointsEarned: isCorrect ? pointsPerQuestion : 0,
    };
  });

  const totalAnswered = correctCount + wrongCount;
  const accuracyPercent =
    totalAnswered > 0 ? Math.round((correctCount / totalAnswered) * 100) : 0;

  return { graded, counts, correctCount, wrongCount, accuracyPercent };
}
