/**
 * Multimodal Student Recognition — Schema v2 Data Models
 *
 * Strictly preserves privacy & non-biometric guarantees:
 *   - Face detection outputs bounding boxes & image quality metrics ONLY.
 *   - NO facial embeddings, NO biometric templates, NO face-based identity inference.
 *   - Student identity comes strictly from student_code, QR badge token, and seat map.
 *   - Stored inside `examAssignments` under isolated `aic_mm_*` document IDs
 *     (zero impact on existing EduTest tables or v1 `aic_*` records).
 */

import {
  AnswerChoice,
  BoundingBoxNorm,
  NormalizedPoint3D,
} from './aiClassroom';

export const MULTIMODAL_SCHEMA_VERSION = 2;
export const MULTIMODAL_MODEL_VERSION = 'mm-fusion-v2.0.0';
export const MULTIMODAL_DATASET_VERSION = 'gestures-v1.0.0';

// ==================== 1. FACE DETECTION (NON-BIOMETRIC) ====================

export interface ImageQualityMetrics {
  brightness: number; // 0..255 average luminance
  sharpness: number; // variance of Laplacian (normalized 0..1)
  glareRatio: number; // fraction of clipped bright pixels 0..1
  qualityScore: number; // composite 0..1
  status: 'good' | 'fair' | 'poor';
  issues: Array<'TOO_DARK' | 'OVEREXPOSED' | 'BLURRY' | 'GLARE'>;
}

/**
 * Ephemeral face bounding box detected in a frame.
 * NEVER stores face crops, images, landmarks for recognition, or embeddings.
 */
export interface DetectedFaceBox {
  detectionId: string;
  bbox: BoundingBoxNorm;
  confidence: number; // 0..1 detector confidence
  quality: ImageQualityMetrics;
  timestamp: number;
}

export interface TrackedPerson {
  trackId: string; // Ephemeral session-only ID, e.g. "trk_1"
  bbox: BoundingBoxNorm;
  centerX: number;
  centerY: number;
  confidence: number;
  firstSeenAt: number;
  lastSeenAt: number;
  framesSeen: number;
  // Optional verified non-biometric link (ONLY from QR or confirmed seat ROI)
  linkedStudentId?: string;
  linkedStudentCode?: string;
  linkedSeatId?: string;
  identityStatus: IdentityStatus;
  identityMethod: IdentityVerificationMethod;
  lastQuality?: ImageQualityMetrics;
}

// ==================== 2. STUDENT IDENTITY (NON-BIOMETRIC) ====================

export type IdentityStatus =
  | 'unverified'
  | 'qr_verified'
  | 'seat_mapped'
  | 'teacher_confirmed'
  | 'ambiguous'
  | 'unknown';

export type IdentityVerificationMethod =
  | 'qr_badge'
  | 'seat_roi'
  | 'qr_and_seat'
  | 'teacher_manual'
  | 'none';

export interface MultimodalStudentIdentity {
  student_id: string;
  student_code: string;
  full_name: string;
  class_id: string;
  seat_id: string;
  seat_label: string;
  qr_token: string;
  roi_box?: BoundingBoxNorm;
  identity_status: IdentityStatus;
  verification_method: IdentityVerificationMethod;
  updated_at: number;
}

// ==================== 3. HAND TRACKING & GESTURE CANDIDATE ====================

export interface TrackedHandGesture {
  handTrackId: string;
  bbox: BoundingBoxNorm;
  centerX: number;
  centerY: number;
  fingerCount: number; // 0..5
  answer: AnswerChoice | null;
  gestureConfidence: number; // 0..1
  isValidHand: boolean;
  isOccluded?: boolean;
  invalidReason?: string;
  stableFrames?: number;
  timestamp: number;
}

export interface QrDetection {
  token: string; // Must start with "EDUAIC-"
  bbox?: BoundingBoxNorm;
  centerX?: number;
  centerY?: number;
  timestamp: number;
}

// ==================== 4. MULTIMODAL FUSION INPUT & OUTPUT ====================

export interface MultimodalFrameInput {
  sessionId: string;
  classId: string;
  questionId: string;
  questionNumber: number;
  timestamp: number;
  cameraStatus: 'connected' | 'reconnecting' | 'disconnected';
  imageQuality?: ImageQualityMetrics;
  faces: DetectedFaceBox[];
  hands: TrackedHandGesture[];
  qrDetections: QrDetection[];
  identities: MultimodalStudentIdentity[];
  existingTracks: TrackedPerson[];
  existingAnswers: MultimodalAnswerRecord[];
  sessionStatus: 'idle' | 'open' | 'closed' | 'finalized';
  allowChangeWhileOpen: boolean;
  minGestureConfidence?: number; // default 0.72
  ambiguityDistanceThreshold?: number; // default 0.08 normalized distance margin
}

export type ConfirmationStatus =
  | 'auto_confirmed'
  | 'pending_teacher_review'
  | 'teacher_confirmed'
  | 'rejected'
  | 'locked';

export interface MultimodalAnswerHistoryItem {
  answer: AnswerChoice | null;
  gesture_confidence: number;
  identity_verification_method: IdentityVerificationMethod;
  confirmation_status: ConfirmationStatus;
  reason: string;
  changed_by?: string;
  timestamp: number;
}

/**
 * Multimodal Answer Record (matches Master Request Section 5 exactly)
 */
export interface MultimodalAnswerRecord {
  id: string; // `${session_id}_${question_id}_${student_id}`
  schemaVersion: number;
  kind: 'aic_mm_answer';
  student_id: string;
  student_code: string;
  full_name: string;
  seat_id: string;
  class_id: string;
  session_id: string;
  question_id: string;
  question_number: number;
  answer: AnswerChoice | null;
  gesture_confidence: number; // 0..1
  identity_verification_method: IdentityVerificationMethod;
  identity_status: IdentityStatus;
  timestamp: number;
  confirmation_status: ConfirmationStatus;
  is_correct?: boolean;
  correct_answer?: AnswerChoice;
  points_earned?: number;
  published: boolean; // ONLY true after teacher explicitly confirms publication
  track_id?: string;
  history: MultimodalAnswerHistoryItem[];
}

export type FusionReviewReason =
  | 'AMBIGUOUS_NEARBY_STUDENTS'
  | 'MULTIPLE_HANDS_ONE_PERSON'
  | 'IDENTITY_NOT_VERIFIED'
  | 'FACE_WITHOUT_QR_OR_SEAT'
  | 'LOW_GESTURE_CONFIDENCE'
  | 'UNDETERMINED_ANSWER'
  | 'POOR_IMAGE_QUALITY'
  | 'CAMERA_DISCONNECTED'
  | 'QUESTION_CLOSED';

export interface FusionPendingReviewItem {
  id: string;
  schemaVersion: number;
  kind: 'aic_mm_review';
  session_id: string;
  class_id: string;
  question_id: string;
  question_number: number;
  reason: FusionReviewReason;
  description: string;
  hand_answer: AnswerChoice | null;
  finger_count: number;
  gesture_confidence: number;
  candidate_students: Array<{
    student_id: string;
    student_code: string;
    full_name: string;
    seat_id: string;
    score: number;
  }>;
  track_id?: string;
  hand_bbox?: BoundingBoxNorm;
  resolved: boolean;
  resolved_by?: string;
  resolved_answer?: AnswerChoice | null;
  resolved_student_id?: string;
  timestamp: number;
}

export interface MultimodalFusionResult {
  updatedTracks: TrackedPerson[];
  acceptedAnswers: MultimodalAnswerRecord[];
  changedAnswers: MultimodalAnswerRecord[];
  pendingReviews: FusionPendingReviewItem[];
  rejectedEvents: Array<{
    reason: FusionReviewReason;
    handTrackId?: string;
    student_id?: string;
    detail: string;
    timestamp: number;
  }>;
  cameraAlert?: {
    status: 'reconnecting' | 'disconnected';
    message: string;
    timestamp: number;
  };
  metrics: {
    facesDetected: number;
    tracksActive: number;
    handsDetected: number;
    qrVerifiedCount: number;
    ambiguousCount: number;
    unknownIdentityCount: number;
    undeterminedAnswerCount: number;
  };
}

// ==================== 5. DATASET MANAGEMENT & GOVERNANCE ====================

export interface StudentMetadataRecord {
  id: string;
  schemaVersion: number;
  kind: 'aic_mm_student_meta';
  student_id: string;
  student_code: string;
  full_name: string;
  class_id: string;
  seat_id: string;
  qr_token: string;
  consent_granted: boolean;
  biometric_storage_disabled: true; // Always true — invariant
  updated_at: number;
}

export interface GestureDatasetSample {
  id: string;
  schemaVersion: number;
  kind: 'aic_mm_gesture_sample';
  dataset_version: string;
  label: AnswerChoice | 'REJECT_0' | 'REJECT_5' | 'REJECT_NOISE';
  finger_count: number;
  landmarks: NormalizedPoint3D[]; // 21 normalized points (NO image!)
  handedness: 'Left' | 'Right' | 'Unknown';
  condition: 'normal' | 'low_light' | 'partial_occlusion' | 'tilted' | 'noisy';
  verified_by?: string;
  created_at: number;
}

export interface CameraSessionMetadataRecord {
  id: string;
  schemaVersion: number;
  kind: 'aic_mm_cam_session';
  session_id: string;
  class_id: string;
  source_mode: 'browser_multimodal' | 'python_multimodal_ws';
  model_version: string;
  dataset_version: string;
  video_recording_enabled: false; // Default & enforced false
  face_biometrics_enabled: false; // Default & enforced false
  started_at: number;
  ended_at?: number;
  disconnect_count: number;
  avg_quality_score: number;
  total_faces_detected_peak: number;
  total_hands_detected_peak: number;
  total_pending_reviews: number;
  status: 'active' | 'paused_camera_lost' | 'completed';
}

export interface ModelVersionRecord {
  id: string;
  schemaVersion: number;
  kind: 'aic_mm_model_ver';
  version: string;
  name: string;
  components: {
    face_detector: string;
    person_tracker: string;
    hand_landmarker: string;
    fusion_engine: string;
  };
  accuracy_benchmark?: number;
  privacy_compliant: boolean;
  is_active: boolean;
  released_at: string;
  notes: string;
}

export interface DatasetVersionRecord {
  id: string;
  schemaVersion: number;
  kind: 'aic_mm_dataset_ver';
  version: string;
  name: string;
  total_samples: number;
  class_distribution: Record<string, number>;
  contains_images: false;
  contains_biometrics: false;
  created_at: string;
  notes: string;
}

export interface DataRetentionPolicyRecord {
  id: string; // 'default'
  schemaVersion: number;
  kind: 'aic_mm_retention_policy';
  store_classroom_video: false; // Enforced off by policy
  store_face_biometrics: false; // Enforced off by policy
  encrypt_exports: boolean;
  raw_gesture_event_days: number; // e.g., 14 days
  camera_session_meta_days: number; // e.g., 90 days
  review_queue_days: number; // e.g., 30 days
  answer_record_days: number; // e.g., 365 days
  auto_purge_enabled: boolean;
  allowed_roles: Array<'teacher' | 'admin'>;
  updated_by: string;
  updated_at: number;
}

export interface MultimodalMigrationReport {
  fromVersion: number;
  toVersion: number;
  migratedIdentities: number;
  migratedAnswers: number;
  skippedExisting: number;
  backupCreatedAt: string;
  completedAt: string;
  status: 'success' | 'noop';
}
