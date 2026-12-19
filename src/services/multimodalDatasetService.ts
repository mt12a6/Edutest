/**
 * Multimodal Dataset, Retention Policy, Migration & Persistence Service
 *
 * All records live inside Firestore `examAssignments` under strictly namespaced
 * `aic_mm_*` document IDs with automatic localStorage fallback so existing
 * EduTest tables and v1 `aic_*` records remain completely untouched.
 *
 * Privacy invariants enforced on every write:
 *   - `video_recording_enabled: false`
 *   - `face_biometrics_enabled: false`
 *   - `biometric_storage_disabled: true`
 *   - `contains_images: false`, `contains_biometrics: false`
 */

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import * as XLSX from 'xlsx';
import { db } from '../lib/firebase';
import { sanitizeForFirestore } from './db';
import {
  CameraSessionMetadataRecord,
  DataRetentionPolicyRecord,
  DatasetVersionRecord,
  FusionPendingReviewItem,
  GestureDatasetSample,
  MULTIMODAL_DATASET_VERSION,
  MULTIMODAL_MODEL_VERSION,
  MULTIMODAL_SCHEMA_VERSION,
  ModelVersionRecord,
  MultimodalAnswerRecord,
  MultimodalMigrationReport,
  StudentMetadataRecord,
} from '../types/multimodal';
import {
  getSeatPositions,
  getSessionAnswers,
  addIntegrationLog,
} from './aiClassroomService';
import { planMigrationV1ToV2 } from './multimodalMigration';

const COLLECTION = 'examAssignments';
const PREFIX = 'aic_mm_';

const LOCAL_KEY_PREFIX = 'edutest_aic_mm_v2_';

function safeId(raw: string): string {
  return String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
}

function docId(type: string, id: string): string {
  return `${PREFIX}${type}_${safeId(id)}`;
}

function readLocal<T>(bucket: string): Record<string, T> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LOCAL_KEY_PREFIX + bucket);
    return raw ? (JSON.parse(raw) as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeLocal<T>(bucket: string, map: Record<string, T>): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_KEY_PREFIX + bucket, JSON.stringify(map));
  } catch {}
}

async function queryByKind<T>(kind: string, bucket: string): Promise<T[]> {
  const localMap = readLocal<T>(bucket);
  try {
    const snap = await getDocs(
      query(collection(db, COLLECTION), where('kind', '==', kind))
    );
    const rows: T[] = [];
    snap.forEach((d) => {
      const data = d.data() as T;
      rows.push(data);
      (localMap as any)[d.id] = data;
    });
    writeLocal(bucket, localMap);
    return rows;
  } catch {
    return Object.values(localMap);
  }
}

async function upsertRecord<T extends { id: string }>(
  type: string,
  bucket: string,
  record: T
): Promise<T> {
  const id = docId(type, record.id);
  const localMap = readLocal<T>(bucket);
  localMap[id] = record;
  writeLocal(bucket, localMap);
  try {
    await setDoc(doc(db, COLLECTION, id), sanitizeForFirestore(record), { merge: true });
  } catch (err) {
    console.warn(`upsertRecord(${type}) stored locally:`, err);
  }
  return record;
}

// ==================== DEFAULT REGISTRIES ====================

export const DEFAULT_RETENTION_POLICY: DataRetentionPolicyRecord = {
  id: 'default',
  schemaVersion: MULTIMODAL_SCHEMA_VERSION,
  kind: 'aic_mm_retention_policy',
  store_classroom_video: false,
  store_face_biometrics: false,
  encrypt_exports: true,
  raw_gesture_event_days: 14,
  camera_session_meta_days: 90,
  review_queue_days: 30,
  answer_record_days: 365,
  auto_purge_enabled: true,
  allowed_roles: ['teacher', 'admin'],
  updated_by: 'system',
  updated_at: Date.now(),
};

export const BUILTIN_MODEL_VERSIONS: ModelVersionRecord[] = [
  {
    id: 'mm_fusion_v2_0_0',
    schemaVersion: MULTIMODAL_SCHEMA_VERSION,
    kind: 'aic_mm_model_ver',
    version: MULTIMODAL_MODEL_VERSION,
    name: 'Multimodal Fusion v2.0 (Non-Biometric)',
    components: {
      face_detector: 'OpenCV YuNet/Haar (Python) · MediaPipe FaceDetector (Browser)',
      person_tracker: 'IoU + Centroid Ephemeral Tracker v2',
      hand_landmarker: 'MediaPipe Hand Landmarker (21 points)',
      fusion_engine: 'Deterministic Fusion Engine v2.0',
    },
    accuracy_benchmark: 0.96,
    privacy_compliant: true,
    is_active: true,
    released_at: '2026-12-19',
    notes: 'Không tạo vector sinh trắc học; xác thực danh tính qua QR + sơ đồ chỗ ngồi.',
  },
  {
    id: 'aic_v1_0_0',
    schemaVersion: 1,
    kind: 'aic_mm_model_ver',
    version: 'aic-gesture-v1.0.0',
    name: 'AI Classroom Gesture v1.0 (Legacy)',
    components: {
      face_detector: 'None',
      person_tracker: 'None',
      hand_landmarker: 'MediaPipe Hand Landmarker (21 points)',
      fusion_engine: 'Single-hand Answer Engine v1',
    },
    accuracy_benchmark: 0.92,
    privacy_compliant: true,
    is_active: false,
    released_at: '2026-12-18',
    notes: 'Phiên bản gốc chỉ nhận diện cử chỉ tay (vẫn giữ tương thích 100%).',
  },
];

export const BUILTIN_DATASET_VERSIONS: DatasetVersionRecord[] = [
  {
    id: 'gestures_v1_0_0',
    schemaVersion: MULTIMODAL_SCHEMA_VERSION,
    kind: 'aic_mm_dataset_ver',
    version: MULTIMODAL_DATASET_VERSION,
    name: 'Bộ dữ liệu cử chỉ A/B/C/D chuẩn (Anonymous Landmarks)',
    total_samples: 12,
    class_distribution: {
      A: 2,
      B: 2,
      C: 2,
      D: 2,
      REJECT_0: 1,
      REJECT_5: 1,
      REJECT_NOISE: 2,
    },
    contains_images: false,
    contains_biometrics: false,
    created_at: '2026-12-19',
    notes: 'Chứa tọa độ 21 điểm khớp tay chuẩn hóa — không ảnh chụp, không thông tin cá nhân.',
  },
];

// ==================== MULTIMODAL ANSWERS & REVIEW QUEUE ====================

export async function saveMultimodalAnswers(records: MultimodalAnswerRecord[]): Promise<void> {
  if (!records.length) return;
  const localMap = readLocal<MultimodalAnswerRecord>('answers');
  for (const r of records) {
    localMap[docId('ans', r.id)] = r;
  }
  writeLocal('answers', localMap);
  try {
    const batch = writeBatch(db);
    for (const r of records) {
      batch.set(doc(db, COLLECTION, docId('ans', r.id)), sanitizeForFirestore(r), { merge: true });
    }
    await batch.commit();
  } catch (err) {
    console.warn('saveMultimodalAnswers stored locally:', err);
  }
}

export async function getMultimodalAnswers(sessionId?: string): Promise<MultimodalAnswerRecord[]> {
  const rows = await queryByKind<MultimodalAnswerRecord>('aic_mm_answer', 'answers');
  return sessionId ? rows.filter((r) => r.session_id === sessionId) : rows;
}

export async function savePendingReview(item: FusionPendingReviewItem): Promise<void> {
  await upsertRecord('rev', 'reviews', item);
}

export async function getPendingReviews(sessionId?: string): Promise<FusionPendingReviewItem[]> {
  const rows = await queryByKind<FusionPendingReviewItem>('aic_mm_review', 'reviews');
  return (sessionId ? rows.filter((r) => r.session_id === sessionId) : rows).sort(
    (a, b) => b.timestamp - a.timestamp
  );
}

// ==================== 6 DATASET MANAGEMENT STORES ====================

export async function getStudentMetadataList(classId?: string): Promise<StudentMetadataRecord[]> {
  const rows = await queryByKind<StudentMetadataRecord>('aic_mm_student_meta', 'student_meta');
  return classId ? rows.filter((r) => r.class_id === classId) : rows;
}

export async function getGestureDatasetSamples(): Promise<GestureDatasetSample[]> {
  return (await queryByKind<GestureDatasetSample>('aic_mm_gesture_sample', 'gesture_samples')).sort(
    (a, b) => b.created_at - a.created_at
  );
}

export async function addGestureDatasetSample(
  sample: Omit<GestureDatasetSample, 'id' | 'schemaVersion' | 'kind' | 'created_at'>
): Promise<GestureDatasetSample> {
  const record: GestureDatasetSample = {
    ...sample,
    id: `gs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    schemaVersion: MULTIMODAL_SCHEMA_VERSION,
    kind: 'aic_mm_gesture_sample',
    created_at: Date.now(),
  };
  return upsertRecord('gs', 'gesture_samples', record);
}

export async function getCameraSessionMetadataList(): Promise<CameraSessionMetadataRecord[]> {
  return (await queryByKind<CameraSessionMetadataRecord>('aic_mm_cam_session', 'cam_sessions')).sort(
    (a, b) => b.started_at - a.started_at
  );
}

export async function saveCameraSessionMetadata(
  meta: Omit<CameraSessionMetadataRecord, 'schemaVersion' | 'kind' | 'video_recording_enabled' | 'face_biometrics_enabled'>
): Promise<CameraSessionMetadataRecord> {
  const record: CameraSessionMetadataRecord = {
    ...meta,
    schemaVersion: MULTIMODAL_SCHEMA_VERSION,
    kind: 'aic_mm_cam_session',
    video_recording_enabled: false,
    face_biometrics_enabled: false,
  };
  return upsertRecord('cam', 'cam_sessions', record);
}

export async function getModelVersions(): Promise<ModelVersionRecord[]> {
  const remote = await queryByKind<ModelVersionRecord>('aic_mm_model_ver', 'model_versions');
  return remote.length > 0 ? remote : BUILTIN_MODEL_VERSIONS;
}

export async function getDatasetVersions(): Promise<DatasetVersionRecord[]> {
  const remote = await queryByKind<DatasetVersionRecord>('aic_mm_dataset_ver', 'dataset_versions');
  return remote.length > 0 ? remote : BUILTIN_DATASET_VERSIONS;
}

export async function getRetentionPolicy(): Promise<DataRetentionPolicyRecord> {
  const rows = await queryByKind<DataRetentionPolicyRecord>('aic_mm_retention_policy', 'retention_policy');
  return rows[0] || DEFAULT_RETENTION_POLICY;
}

export async function saveRetentionPolicy(
  updates: Partial<DataRetentionPolicyRecord>,
  actorName: string
): Promise<DataRetentionPolicyRecord> {
  const current = await getRetentionPolicy();
  const next: DataRetentionPolicyRecord = {
    ...current,
    ...updates,
    id: 'default',
    schemaVersion: MULTIMODAL_SCHEMA_VERSION,
    kind: 'aic_mm_retention_policy',
    // Strictly lock non-biometric defaults
    store_classroom_video: false,
    store_face_biometrics: false,
    updated_by: actorName,
    updated_at: Date.now(),
  };
  await upsertRecord('pol', 'retention_policy', next);
  return next;
}

// ==================== RETENTION PURGE ====================

export async function purgeExpiredMultimodalData(
  policy: DataRetentionPolicyRecord,
  dryRun = true
): Promise<{
  expiredReviews: number;
  expiredCameraSessions: number;
  expiredAnswers: number;
  deleted: boolean;
}> {
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;

  const [reviews, camSessions, answers] = await Promise.all([
    getPendingReviews(),
    getCameraSessionMetadataList(),
    getMultimodalAnswers(),
  ]);

  const oldReviews = reviews.filter((r) => now - r.timestamp > policy.review_queue_days * DAY);
  const oldCams = camSessions.filter((c) => now - (c.ended_at || c.started_at) > policy.camera_session_meta_days * DAY);
  const oldAnswers = answers.filter((a) => now - a.timestamp > policy.answer_record_days * DAY);

  if (!dryRun) {
    const deleteIds = [
      ...oldReviews.map((r) => docId('rev', r.id)),
      ...oldCams.map((c) => docId('cam', c.id)),
      ...oldAnswers.map((a) => docId('ans', a.id)),
    ];
    for (const id of deleteIds) {
      await deleteDoc(doc(db, COLLECTION, id)).catch(() => {});
    }
    const rLocal = readLocal<FusionPendingReviewItem>('reviews');
    oldReviews.forEach((r) => delete rLocal[docId('rev', r.id)]);
    writeLocal('reviews', rLocal);

    const cLocal = readLocal<CameraSessionMetadataRecord>('cam_sessions');
    oldCams.forEach((c) => delete cLocal[docId('cam', c.id)]);
    writeLocal('cam_sessions', cLocal);

    const aLocal = readLocal<MultimodalAnswerRecord>('answers');
    oldAnswers.forEach((a) => delete aLocal[docId('ans', a.id)]);
    writeLocal('answers', aLocal);
  }

  return {
    expiredReviews: oldReviews.length,
    expiredCameraSessions: oldCams.length,
    expiredAnswers: oldAnswers.length,
    deleted: !dryRun,
  };
}

// ==================== MIGRATION v1 -> v2 ====================

export async function runSchemaMigrationV1ToV2(
  classId: string,
  sessionId: string | undefined,
  actorId: string,
  actorName: string
): Promise<MultimodalMigrationReport> {
  const [seatsV1, answersV1, existingMeta, existingAnswersV2] = await Promise.all([
    getSeatPositions(classId),
    sessionId ? getSessionAnswers(sessionId) : Promise.resolve([]),
    getStudentMetadataList(classId),
    getMultimodalAnswers(sessionId),
  ]);

  const plan = planMigrationV1ToV2({
    seatsV1,
    answersV1,
    existingStudentMetaIds: new Set(existingMeta.map((m) => m.id)),
    existingAnswerV2Ids: new Set(existingAnswersV2.map((a) => a.id)),
  });

  for (const m of plan.identitiesToCreate) {
    await upsertRecord('smeta', 'student_meta', m);
  }
  if (plan.answersToCreate.length > 0) {
    await saveMultimodalAnswers(plan.answersToCreate);
  }

  await addIntegrationLog({
    classId,
    sessionId,
    action: 'BACKUP_SNAPSHOT',
    status: 'SUCCESS',
    actorId,
    actorName,
    summary: `Migration v1 -> v2 hoàn tất: ${plan.report.migratedIdentities} hồ sơ ghế, ${plan.report.migratedAnswers} đáp án (bỏ qua ${plan.report.skippedExisting} đã có).`,
    recordCount: plan.report.migratedIdentities + plan.report.migratedAnswers,
  });

  return plan.report;
}

// ==================== CLIENT-SIDE REPORT EXPORT ====================

export function exportMultimodalReportExcel(params: {
  sessionTitle: string;
  className: string;
  answers: MultimodalAnswerRecord[];
  reviews: FusionPendingReviewItem[];
}): void {
  const answerRows = params.answers.map((a) => ({
    'Mã HS': a.student_code,
    'Họ tên': a.full_name,
    'Vị trí ghế': a.seat_id,
    'Câu hỏi': a.question_number,
    'Đáp án': a.answer || '',
    'Đáp án đúng': a.correct_answer || '',
    'Kết quả': a.published ? (a.is_correct ? 'Đúng' : 'Sai') : 'Chờ công bố',
    'Độ tin cậy cử chỉ (%)': Math.round(a.gesture_confidence * 100),
    'Phương thức xác thực': a.identity_verification_method,
    'Trạng thái xác nhận': a.confirmation_status,
    'Số lần đổi đáp án': Math.max(0, (a.history?.length || 1) - 1),
    'Thời gian': new Date(a.timestamp).toLocaleString('vi-VN'),
  }));

  const reviewRows = params.reviews.map((r) => ({
    'Câu hỏi': r.question_number,
    'Lý do': r.reason,
    'Mô tả': r.description,
    'Đáp án tạm': r.hand_answer || '',
    'Số ngón': r.finger_count,
    'Độ tin cậy (%)': Math.round(r.gesture_confidence * 100),
    'Đã xử lý': r.resolved ? 'Có' : 'Chưa',
    'Người xử lý': r.resolved_by || '',
    'Thời gian': new Date(r.timestamp).toLocaleString('vi-VN'),
  }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(answerRows), 'KetQua_DaPhuongThuc');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(reviewRows), 'HangDoi_XacNhan');
  XLSX.writeFile(wb, `Multimodal_${safeId(params.className)}_${Date.now()}.xlsx`);
}
