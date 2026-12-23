import React, { useEffect, useState } from 'react';
import { Building2, CheckCircle2, RotateCcw, Save, Sliders, X } from 'lucide-react';
import {
  DEFAULT_SCHOOL_CONFIG,
  DefaultExamFontFamily,
  getCachedSchoolConfig,
  loadSchoolConfig,
  saveSchoolConfig,
  SchoolConfig,
} from '../../services/schoolSettingsService';

interface SchoolSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (config: SchoolConfig) => void;
}

export const SchoolSettingsModal: React.FC<SchoolSettingsModalProps> = ({
  isOpen,
  onClose,
  onSaved,
}) => {
  const [form, setForm] = useState<SchoolConfig>(() => getCachedSchoolConfig());
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSavedNotice(false);
    setForm(getCachedSchoolConfig());
    loadSchoolConfig()
      .then((cfg) => setForm(cfg))
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await saveSchoolConfig(form);
      setForm(saved);
      setSavedNotice(true);
      if (onSaved) onSaved(saved);
      setTimeout(() => {
        setSavedNotice(false);
        onClose();
      }, 650);
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = () => {
    setForm({
      ...DEFAULT_SCHOOL_CONFIG,
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl border border-slate-200 max-w-xl w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-teal-500/20 border border-teal-400/40 text-teal-300 flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold tracking-tight">
                Cấu hình Trường học &amp; Điểm mặc định
              </h3>
              <p className="text-[11px] text-slate-300">
                Tự động điền vào phiếu OMR, đề in, file Word/PDF và câu hỏi tạo mới
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-5 text-xs">
          <div className="space-y-3">
            <div className="font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-teal-600" />
              <span>Thông tin Trường / Đơn vị</span>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Cơ quan chủ quản (Sở / Phòng GD&amp;ĐT)
              </label>
              <input
                type="text"
                value={form.departmentName}
                onChange={(e) => setForm({ ...form, departmentName: e.target.value })}
                placeholder="PHÒNG GIÁO DỤC VÀ ĐÀO TẠO"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Tên trường / Đơn vị mặc định
              </label>
              <input
                type="text"
                required
                value={form.schoolName}
                onChange={(e) => setForm({ ...form, schoolName: e.target.value })}
                placeholder="Trường Tiểu học và THCS Nguyễn Văn Trỗi"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 font-bold focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Áp dụng tự động cho mẫu phiếu OMR mới, bản xem trước và xuất Word/PDF. Không ghi đè dữ liệu đề thi đã lưu riêng.
              </p>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Font chữ chuẩn hóa mặc định khi in / xuất Word
              </label>
              <select
                value={form.defaultFontFamily}
                onChange={(e) =>
                  setForm({
                    ...form,
                    defaultFontFamily: e.target.value as DefaultExamFontFamily,
                  })
                }
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 font-semibold"
              >
                <option value="Arial">Arial (Chuẩn Unicode Windows &amp; OMR)</option>
                <option value="Times New Roman">Times New Roman (Chuẩn văn bản hành chính)</option>
              </select>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
              <Sliders className="w-4 h-4 text-indigo-600" />
              <span>Điểm mặc định theo loại câu hỏi (cho đề mới)</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Trắc nghiệm (A/B/C/D)
                </label>
                <input
                  type="number"
                  step={0.05}
                  min={0.05}
                  max={10}
                  value={form.defaultMultipleChoicePoints}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      defaultMultipleChoicePoints: Math.max(0.05, Number(e.target.value) || 0.25),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold text-right tabular-nums text-emerald-700"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Đúng / Sai (4 ý — mặc định 0.25đ/ý = 1đ/câu)
                </label>
                <input
                  type="number"
                  step={0.1}
                  min={0.1}
                  max={10}
                  value={form.defaultTrueFalsePoints}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      defaultTrueFalsePoints: Math.max(0.1, Number(e.target.value) || 1),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold text-right tabular-nums"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Trả lời ngắn
                </label>
                <input
                  type="number"
                  step={0.05}
                  min={0.05}
                  max={10}
                  value={form.defaultShortAnswerPoints}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      defaultShortAnswerPoints: Math.max(0.05, Number(e.target.value) || 0.5),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold text-right tabular-nums"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Tự luận
                </label>
                <input
                  type="number"
                  step={0.25}
                  min={0.25}
                  max={10}
                  value={form.defaultEssayPoints}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      defaultEssayPoints: Math.max(0.25, Number(e.target.value) || 2),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold text-right tabular-nums"
                />
              </div>
            </div>

            <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
              Lưu ý: Chỉ áp dụng cho câu hỏi tạo mới hoặc nhập mới chưa khai báo điểm. Điểm số của các đề thi đã lưu trước đó luôn được giữ nguyên vẹn.
            </p>
          </div>

          {savedNotice && (
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Đã lưu cấu hình Trường học &amp; Thang điểm mặc định!</span>
            </div>
          )}

          <div className="flex items-center justify-between pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={handleResetDefault}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Khôi phục mặc định</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Đang lưu...' : 'Lưu thiết lập'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
