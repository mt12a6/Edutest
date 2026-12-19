/**
 * AI Classroom — Hand Gesture Answer Recognition Data Models
 * Stored in Firestore `examAssignments` under strictly namespaced `aic_*` doc IDs
 * so all real-time features work on both AI Studio and Vercel production rules
 * without touching or migrating existing collections.
 *
 * Schema Version: 1
 */

export const AI_CLASSROOM_SCHEMA_VERSION = 1;

export type AnswerChoice = 'A' | 'B' | 'C' | 'D';

export type RecognitionStatus =
  | 'DETECTED'
  | 'PENDING'
  | 'CONFIRMED'
  | 'LOW_CONFIDENCE'
  | 'REJECTED';

export type SessionStatus = 'idle' | 'open' | 'closed' | 'finalized';

export type CvSourceMode = 'browser_mediapipe' | 'python_ws' | 'manual_override';

export interface NormalizedPoint3D {
  x: number;
  y: number;
  z?: number;
}

export interface BoundingBoxNorm {
  xMin: number; // 0..1
  yMin: number; // 0..1
  xMax: number; // 0..1
  yMax: number; // 0..1
}

/**
 * seat_positions — Maps a student to a physical classroom seat & optional camera ROI
 */
export interface SeatPositionRecord {
  id: string; // `${classId}_${studentId}`
  schemaVersion: number;
  kind: 'aic_seat_position';
  classId: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  seatLabel: string; // e.g., "A1", "B3"
  row: number; // 1-based row (1 = front row near board)
  col: number; // 1-based column
  cardId?: number; // Linked QR card ID (1..100) from existing PlickersStudent
  qrToken: string; // Non-biometric student identifier token for QR badge
  roiBox?: BoundingBoxNorm; // Optional camera region-of-interest for auto-attribution
  isParticipating: boolean;
  updatedAt: number;
  updatedBy?: string;
}

/**
 * response_sessions — Tracks one teacher-led AI Classroom session for a class & exam
 */
export interface ResponseSessionRecord {
  id: string; // e.g., `s_${timestamp}_${rand}`
  schemaVersion: number;
  kind: 'aic_response_session';
  classId: string;
  className: string;
  examId: string;
  examTitle: string;
  subjectName: string;
  teacherId: string;
  teacherName: string;
  currentQuestionId: string;
  currentQuestionIndex: number;
  questionNumber: number;
  totalQuestions: number;
  status: SessionStatus;
  questionOpenedAt: number | null;
  questionClosedAt: number | null;
  isAnswerRevealed: boolean;
  totalStudents: number;
  minConfidence: number; // default 0.72
  consensusFrames: number; // default 5 frames
  allowChangeWhileOpen: boolean;
  syncedToEduTest: boolean;
  syncedAt?: number;
  createdAt: number;
  updatedAt: number;
}

/**
 * gesture_events — Ephemeral / anonymized gesture classification event log (NO images/video!)
 */
export interface GestureEventRecord {
  id: string;
  schemaVersion: number;
  kind: 'aic_gesture_event';
  sessionId: string;
  classId: string;
  questionId: string;
  studentId: string;
  studentCode: string;
  fingerCount: number; // 0..5
  mappedAnswer: AnswerChoice | null;
  confidence: number; // 0..1
  status: RecognitionStatus;
  source: CvSourceMode;
  reason?: string; // e.g., "PALM_FACING_AWAY", "OCCLUDED", "OUT_OF_RANGE_FINGERS"
  timestamp: number;
}

export interface AnswerHistoryEntry {
  answer: AnswerChoice | null;
  confidence: number;
  status: RecognitionStatus;
  source: CvSourceMode;
  reason?: string;
  changedBy?: string;
  timestamp: number;
}

/**
 * student_answers — Single final answer record per (sessionId, questionId, studentId)
 * Guarantees deduplication and preserves full edit history.
 */
export interface StudentAnswerRecord {
  id: string; // `${sessionId}_${questionId}_${studentId}`
  schemaVersion: number;
  kind: 'aic_student_answer';
  sessionId: string;
  classId: string;
  examId: string;
  questionId: string;
  questionNumber: number;
  studentId: string;
  studentCode: string;
  studentName: string;
  seatLabel?: string;
  fingerCount: number;
  answer: AnswerChoice | null;
  confidence: number;
  status: RecognitionStatus;
  source: CvSourceMode;
  isConfirmedByTeacher: boolean;
  isCorrect?: boolean;
  correctAnswer?: AnswerChoice;
  pointsEarned?: number;
  updatedAt: number;
  firstDetectedAt: number;
  history: AnswerHistoryEntry[];
}

/**
 * integration_logs — Audit log for EduTest Connector syncs, Excel imports/exports, backups & rollbacks
 */
export interface IntegrationLogRecord {
  id: string;
  schemaVersion: number;
  kind: 'aic_integration_log';
  sessionId?: string;
  classId?: string;
  action:
    | 'SYNC_TO_EDUTEST'
    | 'IMPORT_STUDENTS_EXCEL'
    | 'EXPORT_REPORT_EXCEL'
    | 'BACKUP_SNAPSHOT'
    | 'ROLLBACK_SNAPSHOT'
    | 'PYTHON_WS_CONNECT'
    | 'MANUAL_ANSWER_OVERRIDE'
    | 'SESSION_OPEN'
    | 'SESSION_CLOSE'
    | 'SESSION_FINALIZE';
  status: 'SUCCESS' | 'WARNING' | 'ERROR';
  actorId: string;
  actorName: string;
  summary: string;
  recordCount?: number;
  timestamp: number;
}

export interface AIClassroomBackupSnapshot {
  schemaVersion: number;
  exportedAt: string;
  exportedBy: string;
  classId?: string;
  seatPositions: SeatPositionRecord[];
  sessions: ResponseSessionRecord[];
  studentAnswers: StudentAnswerRecord[];
  gestureEvents: GestureEventRecord[];
  integrationLogs: IntegrationLogRecord[];
}

/**
 * AI Answer Engine contract (matches Master Prompt Section 6)
 */
export interface AnswerEngineInput {
  studentId: string;
  studentCode: string;
  studentName: string;
  seatLabel?: string;
  classId: string;
  examId: string;
  sessionId: string;
  questionId: string;
  questionNumber: number;
  fingerCount: number;
  confidence: number; // 0..1
  timestamp: number;
  source?: CvSourceMode;
  isValidHand?: boolean;
  invalidReason?: string;
}

export interface AnswerEngineOutput {
  studentId: string;
  answer: AnswerChoice | null;
  confidence: number;
  recognitionStatus: RecognitionStatus;
  timestamp: number;
  accepted: boolean;
  isDuplicate: boolean;
  isChange: boolean;
  reason?: string;
  record?: StudentAnswerRecord;
  event: GestureEventRecord;
}

export interface HandGestureClassification {
  isValidHand: boolean;
  fingerCount: number; // 0..5
  answer: AnswerChoice | null;
  confidence: number; // 0..1
  palmFacingCamera: boolean;
  handScale: number; // normalized wrist-to-middle-MCP size
  extendedFingers: {
    thumb: boolean;
    index: boolean;
    middle: boolean;
    ring: boolean;
    pinky: boolean;
  };
  invalidReason?: string;
  boundingBox: BoundingBoxNorm;
}

export interface PythonWsGestureMessage {
  type: 'gesture_event' | 'heartbeat' | 'status';
  studentId?: string;
  studentCode?: string;
  seatLabel?: string;
  fingerCount?: number;
  confidence?: number;
  isValidHand?: boolean;
  invalidReason?: string;
  timestamp?: number;
  fps?: number;
  cameraReady?: boolean;
}
