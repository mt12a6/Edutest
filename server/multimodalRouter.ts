/**
 * Independent Express API Router for Multimodal Student Recognition
 * Mounted at `/api/ai-classroom/*` in server.ts (zero changes to existing routes).
 *
 * Security & Privacy Safeguards:
 *   - Role check required (`x-edutest-role: teacher | admin`) on all mutating routes.
 *   - Rejects any payload containing raw images, video, or facial embeddings/biometrics.
 *   - AES-256-GCM sealing reads `process.env.AI_CLASSROOM_ENCRYPTION_KEY` (with safe
 *     in-memory randomBytes(32) fallback when not configured).
 *   - Strict input validation on retention policy bounds and landmark arrays.
 */

import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { runMultimodalFusion } from '../src/services/multimodalFusionEngine';
import {
  DataRetentionPolicyRecord,
  DatasetVersionRecord,
  GestureDatasetSample,
  MULTIMODAL_DATASET_VERSION,
  MULTIMODAL_MODEL_VERSION,
  MULTIMODAL_SCHEMA_VERSION,
  ModelVersionRecord,
  MultimodalFrameInput,
} from '../src/types/multimodal';

function resolveEncryptionKey(): { key: Buffer; configured: boolean } {
  const envVal = (process.env.AI_CLASSROOM_ENCRYPTION_KEY || '').trim();
  if (envVal.length >= 16) {
    return {
      key: crypto.createHash('sha256').update(envVal).digest(),
      configured: true,
    };
  }
  return {
    key: EPHEMERAL_FALLBACK_KEY,
    configured: false,
  };
}

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

const FORBIDDEN_BIOMETRIC_KEYS = new Set([
  'faceEmbedding',
  'face_embedding',
  'biometricTemplate',
  'biometric_template',
  'faceImage',
  'face_image',
  'videoBase64',
  'video_base64',
  'frameBase64',
  'frame_base64',
  'rawImage',
  'raw_image',
]);

function containsForbiddenBiometricField(obj: unknown, depth = 0): boolean {
  if (!obj || typeof obj !== 'object' || depth > 5) return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => containsForbiddenBiometricField(item, depth + 1));
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (FORBIDDEN_BIOMETRIC_KEYS.has(k)) return true;
    if (containsForbiddenBiometricField(v, depth + 1)) return true;
  }
  return false;
}

function requireStaffRole(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const role = String(req.headers['x-edutest-role'] || '').toLowerCase();
  if (role !== 'teacher' && role !== 'admin') {
    return res.status(403).json({
      success: false,
      error: 'Chỉ tài khoản Giáo viên hoặc Quản trị viên mới được phép thao tác.',
    });
  }
  return next();
}

function loadSeedDataset(): { versions: DatasetVersionRecord[]; samples: GestureDatasetSample[] } {
  const baseDir = path.resolve(process.cwd(), 'datasets', 'ai-classroom-gestures', 'v1.0.0');
  try {
    const manifestPath = path.resolve(baseDir, 'manifest.json');
    const samplesPath = path.resolve(baseDir, 'samples.json');
    if (
      manifestPath.startsWith(baseDir + path.sep) &&
      samplesPath.startsWith(baseDir + path.sep) &&
      fs.existsSync(manifestPath) &&
      fs.existsSync(samplesPath)
    ) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as DatasetVersionRecord;
      const samples = JSON.parse(fs.readFileSync(samplesPath, 'utf8')) as GestureDatasetSample[];
      return { versions: [manifest], samples };
    }
  } catch {}
  return { versions: [], samples: [] };
}

export function createMultimodalApiRouter(): express.Router {
  const router = express.Router();

  const seed = loadSeedDataset();
  const inMemorySamples: GestureDatasetSample[] = [...seed.samples];
  const datasetVersions: DatasetVersionRecord[] = [...seed.versions];

  const modelVersions: ModelVersionRecord[] = [
    {
      id: 'mm_fusion_v2_0_0',
      schemaVersion: MULTIMODAL_SCHEMA_VERSION,
      kind: 'aic_mm_model_ver',
      version: MULTIMODAL_MODEL_VERSION,
      name: 'Multimodal Fusion v2.0 (Non-Biometric)',
      components: {
        face_detector: 'OpenCV Haar/YuNet (Python) · MediaPipe FaceDetector (Browser)',
        person_tracker: 'IoU + Centroid Ephemeral Tracker v2',
        hand_landmarker: 'MediaPipe Hand Landmarker (21 points)',
        fusion_engine: 'Deterministic Fusion Engine v2.0',
      },
      accuracy_benchmark: 0.96,
      privacy_compliant: true,
      is_active: true,
      released_at: '2026-12-19',
      notes: 'Không tạo mẫu sinh trắc học khuôn mặt; xác thực học sinh qua QR và sơ đồ chỗ ngồi.',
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
      notes: 'Mô-đun cử chỉ gốc vẫn hoạt động độc lập.',
    },
  ];

  let retentionPolicy: DataRetentionPolicyRecord = {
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

  // Privacy guard: reject any biometric/video fields on all POST/PUT requests
  router.use((req, res, next) => {
    if ((req.method === 'POST' || req.method === 'PUT') && containsForbiddenBiometricField(req.body)) {
      return res.status(400).json({
        success: false,
        error: 'Chính sách quyền riêng tư: Không chấp nhận ảnh khuôn mặt, video hoặc mẫu sinh trắc học.',
      });
    }
    return next();
  });

  // GET /api/ai-classroom/status
  router.get('/status', (_req, res) => {
    const { configured } = resolveEncryptionKey();
    res.json({
      status: 'ok',
      schemaVersion: MULTIMODAL_SCHEMA_VERSION,
      modelVersion: MULTIMODAL_MODEL_VERSION,
      datasetVersion: MULTIMODAL_DATASET_VERSION,
      totalGestureSamples: inMemorySamples.length,
      privacy: {
        storeClassroomVideo: false,
        storeFaceBiometrics: false,
        encryptionConfigured: configured,
      },
    });
  });

  // GET /api/ai-classroom/model-versions
  router.get('/model-versions', (_req, res) => {
    res.json({ success: true, models: modelVersions });
  });

  // GET /api/ai-classroom/datasets
  router.get('/datasets', (_req, res) => {
    res.json({
      success: true,
      versions: datasetVersions,
      samples: inMemorySamples.slice(0, 200),
    });
  });

  // POST /api/ai-classroom/datasets/gesture-samples (anonymous 21-point landmarks only)
  router.post('/datasets/gesture-samples', requireStaffRole, (req, res) => {
    const body = req.body || {};
    const allowedLabels = new Set(['A', 'B', 'C', 'D', 'REJECT_0', 'REJECT_5', 'REJECT_NOISE']);
    const label = String(body.label || '').toUpperCase();
    const landmarks = body.landmarks;

    if (!allowedLabels.has(label)) {
      return res.status(400).json({ success: false, error: 'Nhãn cử chỉ không hợp lệ.' });
    }
    if (!Array.isArray(landmarks) || landmarks.length !== 21) {
      return res.status(400).json({
        success: false,
        error: 'Mẫu cử chỉ phải gồm đúng 21 tọa độ khớp tay chuẩn hóa (không kèm ảnh).',
      });
    }

    const sanitizedLandmarks = landmarks.map((p: any) => ({
      x: Math.max(0, Math.min(1, Number(p?.x) || 0)),
      y: Math.max(0, Math.min(1, Number(p?.y) || 0)),
      z: Number.isFinite(Number(p?.z)) ? Number(p.z) : 0,
    }));

    const sample: GestureDatasetSample = {
      id: `gs_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      schemaVersion: MULTIMODAL_SCHEMA_VERSION,
      kind: 'aic_mm_gesture_sample',
      dataset_version: String(body.dataset_version || MULTIMODAL_DATASET_VERSION).slice(0, 40),
      label: label as GestureDatasetSample['label'],
      finger_count: Math.max(0, Math.min(5, Math.floor(Number(body.finger_count) || 0))),
      landmarks: sanitizedLandmarks,
      handedness: ['Left', 'Right', 'Unknown'].includes(body.handedness) ? body.handedness : 'Unknown',
      condition: ['normal', 'low_light', 'partial_occlusion', 'tilted', 'noisy'].includes(body.condition)
        ? body.condition
        : 'normal',
      verified_by: String(body.verified_by || 'teacher').slice(0, 80),
      created_at: Date.now(),
    };

    inMemorySamples.unshift(sample);
    if (inMemorySamples.length > 500) inMemorySamples.pop();

    return res.status(201).json({ success: true, sample });
  });

  // GET /api/ai-classroom/retention-policy
  router.get('/retention-policy', (_req, res) => {
    res.json({ success: true, policy: retentionPolicy });
  });

  // PUT /api/ai-classroom/retention-policy
  router.put('/retention-policy', requireStaffRole, (req, res) => {
    const body = req.body || {};
    const clampDays = (v: unknown, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(1, Math.min(1825, Math.floor(n))) : fallback;
    };

    retentionPolicy = {
      ...retentionPolicy,
      store_classroom_video: false, // Locked off
      store_face_biometrics: false, // Locked off
      encrypt_exports: body.encrypt_exports !== undefined ? Boolean(body.encrypt_exports) : retentionPolicy.encrypt_exports,
      raw_gesture_event_days: clampDays(body.raw_gesture_event_days, retentionPolicy.raw_gesture_event_days),
      camera_session_meta_days: clampDays(body.camera_session_meta_days, retentionPolicy.camera_session_meta_days),
      review_queue_days: clampDays(body.review_queue_days, retentionPolicy.review_queue_days),
      answer_record_days: clampDays(body.answer_record_days, retentionPolicy.answer_record_days),
      auto_purge_enabled:
        body.auto_purge_enabled !== undefined ? Boolean(body.auto_purge_enabled) : retentionPolicy.auto_purge_enabled,
      updated_by: String(req.headers['x-edutest-role'] || 'teacher'),
      updated_at: Date.now(),
    };

    res.json({ success: true, policy: retentionPolicy });
  });

  // POST /api/ai-classroom/fuse (Server-side deterministic fusion API)
  router.post('/fuse', requireStaffRole, (req, res) => {
    const frame = req.body as MultimodalFrameInput;
    if (!frame || !frame.sessionId || !frame.classId || !frame.questionId) {
      return res.status(400).json({
        success: false,
        error: 'Thiếu sessionId, classId hoặc questionId.',
      });
    }
    const result = runMultimodalFusion({
      ...frame,
      faces: Array.isArray(frame.faces) ? frame.faces : [],
      hands: Array.isArray(frame.hands) ? frame.hands : [],
      qrDetections: Array.isArray(frame.qrDetections) ? frame.qrDetections : [],
      identities: Array.isArray(frame.identities) ? frame.identities : [],
      existingTracks: Array.isArray(frame.existingTracks) ? frame.existingTracks : [],
      existingAnswers: Array.isArray(frame.existingAnswers) ? frame.existingAnswers : [],
    });
    res.json({ success: true, result });
  });

  // POST /api/ai-classroom/encryption/seal (AES-256-GCM encrypted backup envelope)
  router.post('/encryption/seal', requireStaffRole, (req, res) => {
    const { payload } = req.body || {};
    if (payload === undefined) {
      return res.status(400).json({ success: false, error: 'Thiếu payload cần mã hóa.' });
    }
    const { key } = resolveEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();

    res.json({
      success: true,
      envelope: {
        algorithm: 'aes-256-gcm',
        iv: iv.toString('base64'),
        authTag: authTag.toString('base64'),
        ciphertext: encrypted.toString('base64'),
        createdAt: new Date().toISOString(),
      },
    });
  });

  // POST /api/ai-classroom/encryption/unseal
  router.post('/encryption/unseal', requireStaffRole, (req, res) => {
    try {
      const { envelope } = req.body || {};
      if (!envelope?.iv || !envelope?.authTag || !envelope?.ciphertext) {
        return res.status(400).json({ success: false, error: 'Thiếu thông tin gói mã hóa.' });
      }
      const { key } = resolveEncryptionKey();
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        key,
        Buffer.from(String(envelope.iv), 'base64')
      );
      decipher.setAuthTag(Buffer.from(String(envelope.authTag), 'base64'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(String(envelope.ciphertext), 'base64')),
        decipher.final(),
      ]);
      res.json({ success: true, payload: JSON.parse(decrypted.toString('utf8')) });
    } catch {
      res.status(400).json({
        success: false,
        error: 'Không thể giải mã dữ liệu (sai khóa hoặc dữ liệu đã bị thay đổi).',
      });
    }
  });

  return router;
}
