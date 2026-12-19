import React, { useEffect, useState } from 'react';
import { X, Music, Eye, EyeOff, Save, CheckCircle2 } from 'lucide-react';
import { CauHinhVanNghe } from '../../types/vannghe';
import {
  DEFAULT_CAUHINH,
  getCauHinhVanNghe,
  updateCauHinhVanNghe,
} from '../../services/vanngheService';

interface VanNgheQuickSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (config: CauHinhVanNghe) => void;
}

export const VanNgheQuickSettingsModal: React.FC<VanNgheQuickSettingsModalProps> = ({
  isOpen,
  onClose,
  onSaved,
}) => {
  const [config, setConfig] = useState<CauHinhVanNghe>(DEFAULT_CAUHINH);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSavedNotice(false);
    getCauHinhVanNghe()
      .then((cfg) => {
        setConfig({
          ...DEFAULT_CAUHINH,
          ...cfg,
          menuLabel: cfg.menuLabel || DEFAULT_CAUHINH.menuLabel,
          badgeLabel: cfg.badgeLabel || DEFAULT_CAUHINH.badgeLabel,
        });
      })
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const next: CauHinhVanNghe = {
        ...config,
        tenHoiThi: config.tenHoiThi.trim() || DEFAULT_CAUHINH.tenHoiThi,
        menuLabel: (config.menuLabel || '').trim() || 'Chấm Thi Văn Nghệ 20/11',
        badgeLabel: (config.badgeLabel || '').trim() || '20/11',
      };
      await updateCauHinhVanNghe(next);
      setSavedNotice(true);
      if (onSaved) onSaved(next);
      setTimeout(() => {
        onClose();
      }, 500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={handleSave}
        className="bg-white rounded-3xl w-full max-w-lg shadow-2xl border border-slate-200 overflow-hidden"
      >
        <div className="px-5 py-4 bg-gradient-to-r from-rose-600 to-pink-600 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <Music className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-black truncate">
                Tùy chỉnh Chấm điểm Văn nghệ 20/11
              </h3>
              <p className="text-xs text-rose-100 truncate">
                Ẩn/hiện trên thanh menu và chỉnh sửa thông tin hiển thị.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 cursor-pointer shrink-0"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {savedNotice && (
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Đã lưu cấu hình Văn nghệ 20/11!</span>
            </div>
          )}

          {/* Show / Hide Toggle */}
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-black text-slate-900">
                Hiển thị mục Văn nghệ trên menu
              </p>
              <p className="text-xs text-slate-500">
                Tắt để ẩn khỏi học sinh và người dùng. Dữ liệu điểm vẫn được giữ nguyên.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setConfig((prev) => ({ ...prev, isEnabled: prev.isEnabled === false }))
              }
              className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors ${
                config.isEnabled !== false
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-slate-300 hover:bg-slate-400 text-slate-800'
              }`}
            >
              {config.isEnabled !== false ? (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Đang hiện</span>
                </>
              ) : (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Đang ẩn</span>
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Tên hiển thị trên menu
              </label>
              <input
                type="text"
                value={config.menuLabel ?? ''}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, menuLabel: e.target.value }))
                }
                placeholder="Chấm Thi Văn Nghệ 20/11"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:border-rose-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Nhãn phụ
              </label>
              <input
                type="text"
                value={config.badgeLabel ?? ''}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, badgeLabel: e.target.value }))
                }
                placeholder="20/11"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:border-rose-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Tên đầy đủ hội thi (trên trang chấm &amp; biên bản A4)
            </label>
            <input
              type="text"
              value={config.tenHoiThi}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, tenHoiThi: e.target.value }))
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:border-rose-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Năm học
              </label>
              <input
                type="text"
                value={config.namHoc}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, namHoc: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:border-rose-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Trưởng Ban Giám khảo
              </label>
              <input
                type="text"
                value={config.truongBan}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, truongBan: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:border-rose-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Thư ký Hội đồng
            </label>
            <input
              type="text"
              value={config.thuKy}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, thuKy: e.target.value }))
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:border-rose-500"
            />
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Đang lưu...' : 'Lưu cài đặt'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
