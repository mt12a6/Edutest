import React, { useEffect, useState } from 'react';
import {
  Database,
  Download,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Cpu,
  Camera,
  Users,
  Hand,
} from 'lucide-react';
import {
  CameraSessionMetadataRecord,
  DataRetentionPolicyRecord,
  DatasetVersionRecord,
  GestureDatasetSample,
  ModelVersionRecord,
  StudentMetadataRecord,
} from '../../../types/multimodal';
import {
  DEFAULT_RETENTION_POLICY,
  getCameraSessionMetadataList,
  getDatasetVersions,
  getGestureDatasetSamples,
  getModelVersions,
  getRetentionPolicy,
  getStudentMetadataList,
  purgeExpiredMultimodalData,
  runSchemaMigrationV1ToV2,
  saveRetentionPolicy,
} from '../../../services/multimodalDatasetService';
import {
  fetchServerDatasets,
  sealEncryptedBackup,
  syncRetentionPolicyToServer,
} from '../../../services/multimodalApiClient';

interface DatasetPrivacyPanelProps {
  classId: string;
  sessionId?: string;
  teacherId: string;
  teacherName: string;
  role: 'teacher' | 'admin';
}

export const DatasetPrivacyPanel: React.FC<DatasetPrivacyPanelProps> = ({
  classId,
  sessionId,
  teacherId,
  teacherName,
  role,
}) => {
  const [studentMeta, setStudentMeta] = useState<StudentMetadataRecord[]>([]);
  const [gestureSamples, setGestureSamples] = useState<GestureDatasetSample[]>([]);
  const [camSessions, setCamSessions] = useState<CameraSessionMetadataRecord[]>([]);
  const [models, setModels] = useState<ModelVersionRecord[]>([]);
  const [datasetVersions, setDatasetVersions] = useState<DatasetVersionRecord[]>([]);
  const [policy, setPolicy] = useState<DataRetentionPolicyRecord>(DEFAULT_RETENTION_POLICY);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const loadAll = async () => {
    setBusy(true);
    try {
      const [sm, gs, cs, mv, dv, pol, serverDs] = await Promise.all([
        getStudentMetadataList(classId),
        getGestureDatasetSamples(),
        getCameraSessionMetadataList(),
        getModelVersions(),
        getDatasetVersions(),
        getRetentionPolicy(),
        fetchServerDatasets(),
      ]);
      setStudentMeta(sm);
      setGestureSamples(gs.length > 0 ? gs : serverDs?.samples || []);
      setCamSessions(cs);
      setModels(mv);
      setDatasetVersions(serverDs?.versions?.length ? serverDs.versions : dv);
      setPolicy(pol);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [classId]);

  const handleSavePolicy = async () => {
    setBusy(true);
    try {
      const saved = await saveRetentionPolicy(policy, teacherName);
      setPolicy(saved);
      await syncRetentionPolicyToServer(saved, role);
      setMsg('Đã lưu chính sách lưu trữ (đã khóa tắt ghi video & sinh trắc học khuôn mặt).');
    } finally {
      setBusy(false);
    }
  };

  const handlePurge = async () => {
    setBusy(true);
    try {
      const dry = await purgeExpiredMultimodalData(policy, true);
      const total = dry.expiredAnswers + dry.expiredCameraSessions + dry.expiredReviews;
      if (total === 0) {
        setMsg('Không có bản ghi quá hạn theo chính sách lưu trữ hiện tại.');
      } else {
        await purgeExpiredMultimodalData(policy, false);
        setMsg(`Đã xóa ${total} bản ghi hết hạn (${dry.expiredReviews} hàng đợi, ${dry.expiredCameraSessions} phiên camera, ${dry.expiredAnswers} đáp án).`);
        await loadAll();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleMigration = async () => {
    setBusy(true);
    try {
      const report = await runSchemaMigrationV1ToV2(classId, sessionId, teacherId, teacherName);
      setMsg(
        `Migration v1 → v2 (${report.status}): ${report.migratedIdentities} hồ sơ ghế, ${report.migratedAnswers} đáp án (bỏ qua ${report.skippedExisting} đã có).`
      );
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleEncryptedExport = async () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      policy,
      studentMeta,
      camSessions,
      models,
      datasetVersions,
    };
    const sealed = await sealEncryptedBackup(payload, role);
    const out = sealed ? { encrypted: true, envelope: sealed } : { encrypted: false, payload };
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Multimodal_Dataset_${sealed ? 'AES256' : 'JSON'}_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMsg(sealed ? 'Đã xuất gói sao lưu mã hóa AES-256-GCM.' : 'Đã xuất bản sao lưu JSON (máy chủ mã hóa chưa bật).');
  };

  return (
    <div className="space-y-4">
      {msg && (
        <div className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-emerald-950/70 border border-emerald-500/30 text-emerald-200">
          {msg}
        </div>
      )}

      {/* Top Actions */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
            <Database className="w-4 h-4 text-emerald-500" />
            <span>Quản lý Dataset, Phiên bản &amp; Chính sách Lưu trữ</span>
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Tách biệt dữ liệu sinh trắc (bị khóa tắt) khỏi metadata học sinh, mẫu cử chỉ ẩn danh và phiên camera.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={busy}
            onClick={handleMigration}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600/15 border border-blue-500/30 text-blue-300 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Migration v1 → v2</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleEncryptedExport}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/15 border border-emerald-500/30 text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất bản mã hóa</span>
          </button>
        </div>
      </div>

      {/* 6 Dataset Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
            <Users className="w-4 h-4 text-emerald-400" />
            <span>1. Student Metadata</span>
          </div>
          <p className="text-xl font-black text-white">{studentMeta.length}</p>
          <p className="text-[11px] text-slate-400">Chỉ lưu mã HS, ghế &amp; QR (không sinh trắc học).</p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
            <Hand className="w-4 h-4 text-blue-400" />
            <span>2. Gesture Dataset</span>
          </div>
          <p className="text-xl font-black text-white">{gestureSamples.length}</p>
          <p className="text-[11px] text-slate-400">Mẫu 21 điểm khớp tay chuẩn hóa (không ảnh).</p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
            <Camera className="w-4 h-4 text-amber-400" />
            <span>3. Camera Session Metadata</span>
          </div>
          <p className="text-xl font-black text-white">{camSessions.length}</p>
          <p className="text-[11px] text-slate-400">Video &amp; ảnh khuôn mặt mặc định tắt.</p>
        </div>
      </div>

      {/* Model & Dataset Version Registries */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-2">
          <h4 className="text-xs font-bold text-slate-200 inline-flex items-center gap-1.5">
            <Cpu className="w-4 h-4 text-emerald-400" />
            <span>4. Model Version Registry</span>
          </h4>
          {models.map((m) => (
            <div key={m.id} className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-100">{m.version}</span>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${m.is_active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                  {m.is_active ? 'ACTIVE' : 'LEGACY'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">{m.notes}</p>
            </div>
          ))}
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-2">
          <h4 className="text-xs font-bold text-slate-200 inline-flex items-center gap-1.5">
            <Database className="w-4 h-4 text-blue-400" />
            <span>5. Dataset Version Registry</span>
          </h4>
          {datasetVersions.map((dv) => (
            <div key={dv.id} className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-100">{dv.version}</span>
                <span className="text-[10px] text-emerald-300 font-semibold">{dv.total_samples} mẫu ẩn danh</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">{dv.notes}</p>
            </div>
          ))}
        </div>
      </div>

      {/* 6. Retention Policy */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h4 className="text-xs font-bold text-slate-200 inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>6. Chính sách lưu trữ &amp; Xóa dữ liệu tự động</span>
          </h4>
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-300">
            <Lock className="w-3 h-3" />
            Khóa cứng: Không lưu video / không lưu sinh trắc học
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-slate-400">Sự kiện cử chỉ thô (ngày)</span>
            <input
              type="number"
              min={1}
              max={365}
              value={policy.raw_gesture_event_days}
              onChange={(e) => setPolicy({ ...policy, raw_gesture_event_days: Number(e.target.value) || 14 })}
              className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Hàng đợi xác nhận (ngày)</span>
            <input
              type="number"
              min={1}
              max={365}
              value={policy.review_queue_days}
              onChange={(e) => setPolicy({ ...policy, review_queue_days: Number(e.target.value) || 30 })}
              className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Metadata phiên camera (ngày)</span>
            <input
              type="number"
              min={1}
              max={730}
              value={policy.camera_session_meta_days}
              onChange={(e) => setPolicy({ ...policy, camera_session_meta_days: Number(e.target.value) || 90 })}
              className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Kết quả đáp án (ngày)</span>
            <input
              type="number"
              min={1}
              max={1825}
              value={policy.answer_record_days}
              onChange={(e) => setPolicy({ ...policy, answer_record_days: Number(e.target.value) || 365 })}
              className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100"
            />
          </label>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={busy}
            onClick={handleSavePolicy}
            className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
          >
            Lưu chính sách
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handlePurge}
            className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-rose-600/15 border border-rose-500/30 text-rose-300 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Xóa dữ liệu quá hạn</span>
          </button>
        </div>
      </div>
    </div>
  );
};
