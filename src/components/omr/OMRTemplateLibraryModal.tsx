import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  GitBranch,
  Library,
  Lock,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';
import { OMRTemplateConfig, OMRTemplatePresetId } from '../../types/omr';
import {
  cloneTemplateAsCustom,
  createNewTemplateVersion,
  createTemplateFromLibraryPreset,
  OMR_TEMPLATE_LIBRARY_PRESETS,
  OMRTemplateLibraryPresetMeta,
} from '../../utils/omrTemplateLibrary';
import { OMRSheetSvg } from './OMRSheetSvg';
import { exportOMRSheetToPdf } from '../../utils/omrSheetExportUtils';

interface OMRTemplateLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  savedTemplates: OMRTemplateConfig[];
  activeTemplateId?: string;
  onSelectTemplate: (template: OMRTemplateConfig, targetTab?: 'print' | 'scan' | 'keys') => void;
  onSaveAsNewTemplate: (template: OMRTemplateConfig, targetTab?: 'print' | 'scan' | 'keys') => Promise<void> | void;
}

export const OMRTemplateLibraryModal: React.FC<OMRTemplateLibraryModalProps> = ({
  isOpen,
  onClose,
  savedTemplates,
  activeTemplateId,
  onSelectTemplate,
  onSaveAsNewTemplate,
}) => {
  const [selectedPresetMeta, setSelectedPresetMeta] = useState<OMRTemplateLibraryPresetMeta>(
    OMR_TEMPLATE_LIBRARY_PRESETS[0]
  );
  const [previewSavedTemplate, setPreviewSavedTemplate] = useState<OMRTemplateConfig | null>(null);
  const [busyAction, setBusyAction] = useState<boolean>(false);

  const previewTemplate: OMRTemplateConfig = useMemo(() => {
    if (previewSavedTemplate) return previewSavedTemplate;
    return createTemplateFromLibraryPreset(selectedPresetMeta.presetId);
  }, [previewSavedTemplate, selectedPresetMeta]);

  if (!isOpen) return null;

  const handleUsePreset = async (
    presetId: Exclude<OMRTemplatePresetId, 'custom'>,
    targetTab: 'print' | 'scan' = 'print',
    cloneForEdit = false
  ) => {
    setBusyAction(true);
    try {
      let tpl = createTemplateFromLibraryPreset(presetId);
      if (cloneForEdit) {
        tpl = cloneTemplateAsCustom(tpl);
      }
      await onSaveAsNewTemplate(tpl, targetTab);
      onClose();
    } finally {
      setBusyAction(false);
    }
  };

  const handleDuplicateTemplate = async (source: OMRTemplateConfig, editMode = false) => {
    setBusyAction(true);
    try {
      const cloned = cloneTemplateAsCustom(source);
      await onSaveAsNewTemplate(cloned, editMode ? 'print' : 'print');
      onClose();
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateVersion = async (source: OMRTemplateConfig) => {
    setBusyAction(true);
    try {
      const nextVer = createNewTemplateVersion(source);
      await onSaveAsNewTemplate(nextVer, 'print');
      onClose();
    } finally {
      setBusyAction(false);
    }
  };

  const handlePrintPreviewed = async () => {
    setBusyAction(true);
    try {
      await exportOMRSheetToPdf(previewTemplate, [{}]);
    } finally {
      setBusyAction(false);
    }
  };

  const badgeColors: Record<OMRTemplateLibraryPresetMeta['accentColor'], string> = {
    rose: 'bg-rose-50 text-rose-800 border-rose-200',
    teal: 'bg-teal-50 text-teal-800 border-teal-200',
    indigo: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    emerald: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    slate: 'bg-slate-100 text-slate-800 border-slate-200',
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-3xl border border-slate-200 max-w-6xl w-full h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-300 flex items-center justify-center">
              <Library className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold tracking-tight">
                Thư viện Mẫu Phiếu OMR Chuẩn 2026
              </h3>
              <p className="text-xs text-slate-300">
                Gồm mẫu tham khảo TN THPT 2026 (CV 1257/BGDĐT-QLCL 19/03/2026), mẫu Tiểu học/THCS và các mẫu tổng hợp
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Left: Library Catalog + Saved Versions */}
          <div className="lg:col-span-6 overflow-y-auto p-5 space-y-5 border-r border-slate-200">
            <div className="space-y-2.5">
              <h4 className="text-xs font-extrabold text-slate-500 uppercase tracking-wider">
                6 Mẫu Phiếu Chuẩn Hệ Thống (Năm 2026)
              </h4>

              {OMR_TEMPLATE_LIBRARY_PRESETS.map((preset) => {
                const isSelected = !previewSavedTemplate && selectedPresetMeta.presetId === preset.presetId;
                return (
                  <div
                    key={preset.presetId}
                    onClick={() => {
                      setPreviewSavedTemplate(null);
                      setSelectedPresetMeta(preset);
                    }}
                    className={`p-4 rounded-2xl border transition-all cursor-pointer space-y-2.5 ${
                      isSelected
                        ? 'border-slate-900 bg-slate-50 shadow-sm'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              badgeColors[preset.accentColor]
                            }`}
                          >
                            {preset.shortTag}
                          </span>
                          {preset.isOfficialReference && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-600 text-white">
                              <Lock className="w-2.5 h-2.5" />
                              <span>Khóa chuẩn BGD</span>
                            </span>
                          )}
                        </div>
                        <h5 className="text-sm font-extrabold text-slate-900">{preset.name}</h5>
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">{preset.description}</p>

                    <div className="text-[11px] font-semibold text-slate-700 bg-white/80 px-2.5 py-1.5 rounded-lg border border-slate-200/80">
                      {preset.summarySpecs}
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-2 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewSavedTemplate(null);
                          setSelectedPresetMeta(preset);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Xem trước</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => handleUsePreset(preset.presetId, 'print', false)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Chọn mẫu này</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => handleUsePreset(preset.presetId, 'print', true)}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        title={
                          preset.isOfficialReference
                            ? 'Tạo bản sao tùy chỉnh để sửa bố cục mà không làm sai lệch mẫu chuẩn BGD 2026'
                            : 'Nhân bản và chỉnh sửa tự do'
                        }
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{preset.isOfficialReference ? 'Nhân bản để sửa' : 'Nhân bản & Sửa'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Saved Templates & Versions */}
            {savedTemplates.length > 0 && (
              <div className="pt-4 border-t border-slate-200 space-y-2.5">
                <h4 className="text-xs font-extrabold text-slate-500 uppercase tracking-wider">
                  Mẫu phiếu đã lưu &amp; Phiên bản ({savedTemplates.length})
                </h4>
                <div className="space-y-2">
                  {savedTemplates.map((tpl) => {
                    const isActive = tpl.id === activeTemplateId;
                    const isPreviewing = previewSavedTemplate?.id === tpl.id;
                    return (
                      <div
                        key={tpl.id}
                        onClick={() => setPreviewSavedTemplate(tpl)}
                        className={`p-3 rounded-xl border transition-all cursor-pointer flex flex-col gap-2 ${
                          isPreviewing
                            ? 'border-slate-900 bg-slate-50'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-extrabold text-slate-900">
                                {tpl.title}
                              </span>
                              {tpl.templateVersion && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                                  {tpl.templateVersion}
                                </span>
                              )}
                              {tpl.isOfficialReference && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                                  Chuẩn 2026
                                </span>
                              )}
                              {isActive && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                  Đang chọn
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {tpl.part1Count} TN · {tpl.part2Count} Đ/S · {tpl.part3ShortCount || 0} TL ngắn · Font: {tpl.fontFamily || 'Arial'}
                            </p>
                          </div>
                        </div>

                        <div
                          className="flex flex-wrap items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectTemplate(tpl, 'print');
                              onClose();
                            }}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Mở sử dụng
                          </button>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => handleDuplicateTemplate(tpl, true)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            <span>Nhân bản</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => handleCreateVersion(tpl)}
                            className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <GitBranch className="w-3 h-3" />
                            <span>Tạo phiên bản mới</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right: Live A4 Preview & Metadata */}
          <div className="lg:col-span-6 bg-slate-100 p-5 overflow-y-auto flex flex-col gap-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold text-slate-900">
                    {previewTemplate.title}
                  </span>
                  {previewTemplate.isOfficialReference && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                      <ShieldCheck className="w-3 h-3" />
                      <span>Tham khảo BGD 2026 (Đã khóa bố cục gốc)</span>
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  {previewTemplate.sheetLayout?.paperSpecNote ||
                    'Khổ A4 (210 × 297 mm) · Dấu định vị an toàn ≥ 4,5 mm · Chuẩn tọa độ OMR'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={handlePrintPreviewed}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Tải PDF In ngay</span>
                </button>
                {previewSavedTemplate ? (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      onSelectTemplate(previewSavedTemplate, 'print');
                      onClose();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Mở chỉnh sửa</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() =>
                      handleUsePreset(selectedPresetMeta.presetId, 'print', false)
                    }
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Sử dụng mẫu này</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 flex justify-center items-start">
              <div className="w-full max-w-[520px] bg-white shadow-xl border border-slate-300 rounded-sm overflow-hidden">
                <OMRSheetSvg template={previewTemplate} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
