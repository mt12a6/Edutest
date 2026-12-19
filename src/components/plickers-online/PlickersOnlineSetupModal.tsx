import React, { useState, useMemo } from 'react';
import {
  X,
  MonitorPlay,
  Users,
  Clock,
  Lock,
  BarChart3,
  Zap,
  Play,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { Exam, SchoolClass } from '../../types';
import { getExamQuestions } from '../../services/db';
import {
  DEFAULT_PLICKERS_ONLINE_SETTINGS,
  PlickersOnlineMode,
  PlickersOnlineRoom,
  PlickersOnlineSettings,
} from '../../types/plickersOnline';
import { createPlickersOnlineRoom } from '../../services/plickersOnlineService';

interface PlickersOnlineSetupModalProps {
  isOpen: boolean;
  exams: Exam[];
  classes: SchoolClass[];
  teacherId: string;
  teacherName: string;
  initialExamId?: string;
  onClose: () => void;
  onRoomCreated: (room: PlickersOnlineRoom) => void;
}

const TIMER_PRESETS = [10, 15, 20, 30, 45, 60];

export const PlickersOnlineSetupModal: React.FC<PlickersOnlineSetupModalProps> = ({
  isOpen,
  exams,
  classes,
  teacherId,
  teacherName,
  initialExamId,
  onClose,
  onRoomCreated,
}) => {
  const usableExams = useMemo(() => exams.filter((e) => !e.isHidden), [exams]);

  const [selectedExamId, setSelectedExamId] = useState<string>(
    initialExamId || usableExams[0]?.id || ''
  );

  React.useEffect(() => {
    if (isOpen && initialExamId) {
      setSelectedExamId(initialExamId);
    } else if (isOpen && !selectedExamId && usableExams[0]?.id) {
      setSelectedExamId(usableExams[0].id);
    }
  }, [isOpen, initialExamId]);
  const [selectedClassId, setSelectedClassId] = useState<string>(
    classes[0]?.id || 'all_students'
  );
  const [mode, setMode] = useState<PlickersOnlineMode>('sync');
  const [settings, setSettings] = useState<PlickersOnlineSettings>({
    ...DEFAULT_PLICKERS_ONLINE_SETTINGS,
  });
  const [customSeconds, setCustomSeconds] = useState<string>('30');
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSelectPreset = (sec: number) => {
    setSettings((s) => ({ ...s, timePerQuestionSec: sec }));
    setCustomSeconds(String(sec));
  };

  const handleCustomSecondsChange = (val: string) => {
    setCustomSeconds(val);
    const num = parseInt(val, 10);
    if (!isNaN(num) && num >= 5 && num <= 600) {
      setSettings((s) => ({ ...s, timePerQuestionSec: num }));
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const exam = usableExams.find((ex) => ex.id === selectedExamId);
    if (!exam) {
      setErrorMsg('Vui lòng chọn đề thi để bắt đầu.');
      return;
    }

    const cls = classes.find((c) => c.id === selectedClassId);
    const classId = cls?.id || 'general';
    const className = cls?.name || 'Tự do / Chung';

    setCreating(true);
    try {
      const questions = await getExamQuestions(exam.id);
      if (!questions || questions.length === 0) {
        setErrorMsg('Đề thi này chưa có câu hỏi nào. Vui lòng chọn đề khác.');
        setCreating(false);
        return;
      }

      const finalSeconds = Math.max(5, Math.min(600, parseInt(customSeconds, 10) || settings.timePerQuestionSec));
      const room = await createPlickersOnlineRoom({
        exam,
        questions,
        classId,
        className,
        teacherId,
        teacherName,
        mode,
        settings: { ...settings, timePerQuestionSec: finalSeconds },
      });
      onRoomCreated(room);
    } catch (err: any) {
      console.error('createPlickersOnlineRoom error:', err);
      setErrorMsg(err?.message || 'Không thể tạo phòng kiểm tra. Vui lòng thử lại.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <form
        onSubmit={handleCreate}
        className="bg-white rounded-3xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl border border-blue-200 overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-blue-600 to-blue-800 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <MonitorPlay className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-black truncate">
                Tạo phòng Plickers Online (Phòng máy)
              </h3>
              <p className="text-xs text-blue-100 truncate">
                Học sinh làm bài trực tiếp trên máy tính — không cần thẻ QR hay camera.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/15 hover:bg-white/25 cursor-pointer shrink-0"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Exam & Class Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-black text-slate-700 mb-1.5 uppercase tracking-wide">
                1. Chọn đề kiểm tra *
              </label>
              <select
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
              >
                {usableExams.length === 0 ? (
                  <option value="">Chưa có đề thi nào</option>
                ) : (
                  usableExams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title} ({ex.questionCount || 0} câu)
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-black text-slate-700 mb-1.5 uppercase tracking-wide">
                2. Chọn lớp áp dụng
              </label>
              <select
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    Lớp {c.name}
                  </option>
                ))}
                <option value="all_students">Tự do (học sinh tự nhập họ tên)</option>
              </select>
            </div>
          </div>

          {/* A. Mode Selection */}
          <div className="space-y-2">
            <label className="block text-xs font-black text-slate-700 uppercase tracking-wide">
              A. Chế độ tổ chức kiểm tra
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMode('sync')}
                className={`text-left p-3.5 rounded-2xl border-2 transition-all cursor-pointer ${
                  mode === 'sync'
                    ? 'border-blue-600 bg-blue-50 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-blue-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-black text-blue-900 inline-flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-blue-600" />
                    Làm đồng thời
                  </span>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-blue-600 text-white">
                    KHUYÊN DÙNG
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Cả lớp xem cùng một câu hỏi. Giáo viên bấm &ldquo;HIỂN THỊ ĐÁP ÁN ĐÚNG&rdquo; để khóa và chấm, sau đó chuyển câu tiếp theo.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMode('self_paced')}
                className={`text-left p-3.5 rounded-2xl border-2 transition-all cursor-pointer ${
                  mode === 'self_paced'
                    ? 'border-blue-600 bg-blue-50 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-blue-300'
                }`}
              >
                <div className="flex items-center gap-1.5 mb-1">
                  <Clock className="w-4 h-4 text-blue-600" />
                  <span className="text-sm font-black text-slate-900">
                    Học sinh tự làm hết câu hỏi
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Học sinh chủ động chuyển sang câu tiếp theo sau khi trả lời. Giáo viên theo dõi tiến độ trực tiếp và kết thúc khi hoàn tất.
                </p>
              </button>
            </div>
          </div>

          {/* B. Timer Settings */}
          <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-blue-600" />
                <span className="text-xs font-black text-slate-900 uppercase tracking-wide">
                  B. Bộ đếm thời gian câu hỏi
                </span>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.timerEnabled}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, timerEnabled: e.target.checked }))
                  }
                  className="w-4 h-4 rounded border-slate-300 text-blue-600"
                />
                <span>Bật đếm ngược</span>
              </label>
            </div>

            {settings.timerEnabled && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {TIMER_PRESETS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => handleSelectPreset(sec)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                        settings.timePerQuestionSec === sec
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-blue-200 hover:bg-blue-100'
                      }`}
                    >
                      {sec} giây
                    </button>
                  ))}
                  <div className="flex items-center gap-1.5 bg-white border border-blue-200 rounded-xl px-2.5 py-1">
                    <span className="text-xs text-slate-500 font-semibold">Tùy chỉnh:</span>
                    <input
                      type="number"
                      min={5}
                      max={600}
                      value={customSeconds}
                      onChange={(e) => handleCustomSecondsChange(e.target.value)}
                      className="w-14 text-xs font-bold text-slate-900 focus:outline-none text-center"
                    />
                    <span className="text-xs text-slate-500">s</span>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.autoLockOnTimeout}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        autoLockOnTimeout: e.target.checked,
                      }))
                    }
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Tự động khóa câu hỏi khi hết thời gian (chế độ đồng thời)</span>
                </label>
              </>
            )}
          </div>

          {/* C. Submission Lock & Speed Stats */}
          <div className="space-y-2.5">
            <div className="text-xs font-black text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-blue-600" />
              <span>C. Tùy chọn khóa bài &amp; Thống kê tốc độ</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="p-3 rounded-xl border border-slate-200 bg-white flex items-start gap-2.5 cursor-pointer hover:border-blue-300">
                <input
                  type="checkbox"
                  checked={settings.lockAfterSubmit}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, lockAfterSubmit: e.target.checked }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-blue-600"
                />
                <div className="text-xs">
                  <span className="font-bold text-slate-900 inline-flex items-center gap-1">
                    <Lock className="w-3 h-3 text-blue-600" />
                    Khóa sau khi gửi
                  </span>
                  <p className="text-slate-500">Không cho học sinh đổi đáp án sau khi nhấn chọn.</p>
                </div>
              </label>

              <label className="p-3 rounded-xl border border-slate-200 bg-white flex items-start gap-2.5 cursor-pointer hover:border-blue-300">
                <input
                  type="checkbox"
                  checked={settings.showResponseTime}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, showResponseTime: e.target.checked }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-blue-600"
                />
                <div className="text-xs">
                  <span className="font-bold text-slate-900 inline-flex items-center gap-1">
                    <Zap className="w-3 h-3 text-blue-600" />
                    Hiện thời gian trả lời
                  </span>
                  <p className="text-slate-500">Ghi và hiển thị số giây học sinh phản hồi.</p>
                </div>
              </label>

              <label className="p-3 rounded-xl border border-slate-200 bg-white flex items-start gap-2.5 cursor-pointer hover:border-blue-300">
                <input
                  type="checkbox"
                  checked={settings.showSubmitOrder}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, showSubmitOrder: e.target.checked }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-blue-600"
                />
                <div className="text-xs">
                  <span className="font-bold text-slate-900">Hiện thứ tự gửi</span>
                  <p className="text-slate-500">Đánh số học sinh trả lời #1, #2, #3...</p>
                </div>
              </label>

              <label className="p-3 rounded-xl border border-slate-200 bg-white flex items-start gap-2.5 cursor-pointer hover:border-blue-300">
                <input
                  type="checkbox"
                  checked={settings.showSpeedRanking}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, showSpeedRanking: e.target.checked }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-blue-600"
                />
                <div className="text-xs">
                  <span className="font-bold text-slate-900">Xếp hạng tốc độ &amp; điểm</span>
                  <p className="text-slate-500">Hiện thứ hạng và bảng xếp hạng cho học sinh.</p>
                </div>
              </label>

              <label className="p-3 rounded-xl border border-slate-200 bg-white flex items-start gap-2.5 cursor-pointer hover:border-blue-300 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={settings.showScoreStats}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, showScoreStats: e.target.checked }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-blue-600"
                />
                <div className="text-xs">
                  <span className="font-bold text-slate-900">
                    Hiển thị thống kê đúng / sai / tổng điểm
                  </span>
                  <p className="text-slate-500">
                    Tổng hợp biểu đồ A/B/C/D, số câu đúng/sai và tổng điểm tích lũy.
                  </p>
                </div>
              </label>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={creating || usableExams.length === 0}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-black cursor-pointer inline-flex items-center gap-2 shadow-sm disabled:opacity-60"
          >
            {creating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4 fill-white" />
            )}
            <span>{creating ? 'Đang tạo phòng...' : 'Tạo phòng kiểm tra'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
