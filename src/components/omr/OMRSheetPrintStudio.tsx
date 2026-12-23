import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Printer,
  Sliders,
  Eye,
  FileDown,
  FileText,
  X,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  AlertTriangle,
  ShieldCheck,
  Lock,
  Copy,
  Library,
  Palette,
  Save,
  CheckCircle2
} from 'lucide-react';
import { SchoolClass, PlickersStudent } from '../../types';
import {
  OMRPart2ScoringMode,
  OMRSheetColorTheme,
  OMRSheetFontFamily,
  OMRSheetLayoutConfig,
  OMRTemplateConfig,
} from '../../types/omr';
import { OMRSheetPrefill, OMRSheetSvg } from './OMRSheetSvg';
import { getPlickersStudents } from '../../services/db';
import { exportOMRSheetToDocx, exportOMRSheetToPdf } from '../../utils/omrSheetExportUtils';
import {
  generateOMRSheetGeometry,
  getPart1ColumnLayout,
  validateOMRFiducialSafety,
} from '../../utils/omrSheetSpec';
import { getCachedSchoolConfig } from '../../services/schoolSettingsService';

interface OMRSheetPrintStudioProps {
  template: OMRTemplateConfig;
  onUpdateTemplate: (next: OMRTemplateConfig) => void;
  onSaveConfig?: (next: OMRTemplateConfig) => Promise<void>;
  onCloneAsCustom?: () => void;
  onOpenLibrary?: () => void;
  classes: SchoolClass[];
}

export const OMRSheetPrintStudio: React.FC<OMRSheetPrintStudioProps> = ({
  template,
  onUpdateTemplate,
  onSaveConfig,
  onCloneAsCustom,
  onOpenLibrary,
  classes,
}) => {
  const schoolCfg = getCachedSchoolConfig();
  const [printMode, setPrintMode] = useState<'blank' | 'class_batch'>('blank');
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.name || '');
  const [classStudents, setClassStudents] = useState<PlickersStudent[]>([]);
  const [blankCopies, setBlankCopies] = useState<number>(1);
  const [defaultExamCode, setDefaultExamCode] = useState<string>(
    template.examCodes[0]?.code || '101'
  );
  const [preFillSbdBubbles, setPreFillSbdBubbles] = useState<boolean>(true);
  const [preFillExamCodeBubbles, setPreFillExamCodeBubbles] = useState<boolean>(false);
  const [isPrintPortalMounted, setIsPrintPortalMounted] = useState<boolean>(false);
  const [showPreviewModal, setShowPreviewModal] = useState<boolean>(false);
  const [previewPageIndex, setPreviewPageIndex] = useState<number>(0);
  const [exportStatus, setExportStatus] = useState<'idle' | 'pdf' | 'docx'>('idle');
  const [exportProgressText, setExportProgressText] = useState<string>('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [saveConfigState, setSaveConfigState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [savedAtLabel, setSavedAtLabel] = useState<string | null>(null);

  const part1ColLayout = React.useMemo(() => getPart1ColumnLayout(template), [template]);
  const objectiveMaxScore =
    (template.part1Count > 0 ? template.part1TotalScore : 0) +
    (template.part2Count > 0 ? template.part2TotalScore : 0) +
    ((template.part3ShortCount || 0) > 0 ? template.part3ShortTotalScore ?? 2 : 0);
  const essayMaxScore = template.includePart3Essay ? template.part3MaxScore : 0;

  const handleSaveGradingConfig = async () => {
    setSaveConfigState('saving');
    try {
      if (onSaveConfig) {
        await onSaveConfig(template);
      } else {
        onUpdateTemplate(template);
      }
      const now = new Date();
      setSavedAtLabel(
        `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
      );
      setSaveConfigState('saved');
      setTimeout(() => {
        setSaveConfigState((s) => (s === 'saved' ? 'idle' : s));
      }, 3000);
    } catch {
      setSaveConfigState('idle');
    }
  };

  useEffect(() => {
    if (!selectedClassId) {
      setClassStudents([]);
      return;
    }
    getPlickersStudents(selectedClassId)
      .then((list: PlickersStudent[]) => setClassStudents(list))
      .catch(() => setClassStudents([]));
  }, [selectedClassId]);

  const pagesToPrint: OMRSheetPrefill[] = React.useMemo(() => {
    if (printMode === 'class_batch' && classStudents.length > 0) {
      return classStudents.map((st, idx) => ({
        studentName: st.displayName,
        className: selectedClassId,
        sbd: st.studentCode || String(idx + 1).padStart(template.sbdDigits, '0'),
        examCode: defaultExamCode,
        preFillSbdBubbles,
        preFillExamCodeBubbles,
      }));
    }
    const count = Math.max(1, Math.min(50, blankCopies));
    return Array.from({ length: count }).map(() => ({
      examCode: preFillExamCodeBubbles ? defaultExamCode : '',
      preFillExamCodeBubbles,
      preFillSbdBubbles: false,
    }));
  }, [
    printMode,
    classStudents,
    selectedClassId,
    template.sbdDigits,
    defaultExamCode,
    preFillSbdBubbles,
    preFillExamCodeBubbles,
    blankCopies,
  ]);

  useEffect(() => {
    if (previewPageIndex >= pagesToPrint.length) {
      setPreviewPageIndex(0);
    }
  }, [pagesToPrint.length, previewPageIndex]);

  const handlePrintNow = () => {
    setExportError(null);
    setIsPrintPortalMounted(true);
    setTimeout(() => {
      window.print();
    }, 140);
  };

  const handleDownloadPdf = async () => {
    setExportError(null);
    setExportStatus('pdf');
    setExportProgressText(`Đang tạo PDF (${pagesToPrint.length} trang)...`);
    try {
      await exportOMRSheetToPdf(template, pagesToPrint, (cur, tot) => {
        setExportProgressText(`Đang kết xuất trang ${cur}/${tot}...`);
      });
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Không thể xuất file PDF mẫu phiếu.'
      );
    } finally {
      setExportStatus('idle');
      setExportProgressText('');
    }
  };

  const handleDownloadDocx = async () => {
    setExportError(null);
    setExportStatus('docx');
    setExportProgressText('Đang tạo mẫu phiếu Word (.docx)...');
    try {
      await exportOMRSheetToDocx(template, pagesToPrint[0]);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Không thể xuất file Word (.docx).'
      );
    } finally {
      setExportStatus('idle');
      setExportProgressText('');
    }
  };

  useEffect(() => {
    const onAfterPrint = () => setIsPrintPortalMounted(false);
    window.addEventListener('afterprint', onAfterPrint);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, []);

  const updateField = <K extends keyof OMRTemplateConfig>(key: K, value: OMRTemplateConfig[K]) => {
    onUpdateTemplate({
      ...template,
      schemaVersion: key === 'part3ShortCount' && Number(value) > 0 ? 2 : template.schemaVersion,
      [key]: value,
    });
  };

  const layoutCfg: OMRSheetLayoutConfig = template.sheetLayout || {};
  const paperSize: 'A4' | 'A5' = layoutCfg.paperSize || 'A4';
  const colorTheme: OMRSheetColorTheme = layoutCfg.colorTheme || 'black';
  const fiducialInsetMm = layoutCfg.fiducialInsetMm ?? 5.5;
  const showPrintSafeGuide = Boolean(layoutCfg.showPrintSafeGuide);
  const isOfficialLocked = Boolean(template.isOfficialReference);

  const liveGeometry = React.useMemo(
    () =>
      generateOMRSheetGeometry({
        sbdDigits: template.sbdDigits,
        examCodeDigits: template.examCodeDigits,
        part1Count: template.part1Count,
        part2Count: template.part2Count,
        includePart3Essay: template.includePart3Essay,
        schemaVersion: template.schemaVersion,
        part3ShortCount: template.part3ShortCount,
        sheetLayout: template.sheetLayout,
      }),
    [
      template.sbdDigits,
      template.examCodeDigits,
      template.part1Count,
      template.part2Count,
      template.includePart3Essay,
      template.schemaVersion,
      template.part3ShortCount,
      template.sheetLayout,
    ]
  );

  const fiducialSafety = React.useMemo(
    () => validateOMRFiducialSafety(liveGeometry, template),
    [liveGeometry, template]
  );

  const layoutStyle: 'minimal' | 'standard' =
    layoutCfg.style || (template.schemaVersion === 2 || (template.part3ShortCount || 0) > 0 ? 'minimal' : 'standard');
  const showScoreBox =
    layoutCfg.showScoreBox !== undefined ? layoutCfg.showScoreBox : layoutStyle === 'standard';
  const showSignature =
    layoutCfg.showSignature !== undefined ? layoutCfg.showSignature : layoutStyle === 'standard';
  const showBubbleGuide =
    layoutCfg.showBubbleGuide !== undefined ? layoutCfg.showBubbleGuide : layoutStyle === 'standard';

  const updateLayoutField = <K extends keyof OMRSheetLayoutConfig>(
    key: K,
    value: OMRSheetLayoutConfig[K]
  ) => {
    onUpdateTemplate({
      ...template,
      schemaVersion: 2,
      sheetLayout: {
        ...layoutCfg,
        [key]: value,
      },
    });
  };

  const applyLayoutPreset = (style: 'minimal' | 'standard') => {
    onUpdateTemplate({
      ...template,
      schemaVersion: 2,
      sheetLayout: {
        ...layoutCfg,
        style,
        showScoreBox: style === 'standard',
        showSignature: style === 'standard',
        showBubbleGuide: style === 'standard',
      },
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Configurator */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-5 shadow-xs">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">Thiết kế Phiếu Trả Lời Thông Minh</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Phiên bản {template.templateVersion || 1} (tọa độ v{template.coordinateVersion || 2}) · Khổ {paperSize}
            </p>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap justify-end">
            <button
              type="button"
              disabled={saveConfigState === 'saving'}
              onClick={handleSaveGradingConfig}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors border ${
                saveConfigState === 'saved'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
              }`}
              title="Lưu toàn bộ cấu hình phiếu & thang điểm chấm thi này lên EduTest"
            >
              {saveConfigState === 'saved' ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>
                {saveConfigState === 'saving'
                  ? 'Đang lưu...'
                  : saveConfigState === 'saved'
                  ? `Đã lưu (${savedAtLabel})`
                  : 'Lưu cấu hình'}
              </span>
            </button>
            {onOpenLibrary && (
              <button
                type="button"
                onClick={onOpenLibrary}
                className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                title="Chọn mẫu từ Thư viện OMR 2026"
              >
                <Library className="w-3.5 h-3.5" />
                <span>Thư viện</span>
              </button>
            )}
            <Sliders className="w-5 h-5 text-emerald-600 shrink-0" />
          </div>
        </div>

        {/* Official Reference Lock Banner */}
        {isOfficialLocked && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-2">
            <div className="flex items-start gap-2">
              <Lock className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              <div className="text-xs text-rose-900 space-y-1">
                <p className="font-bold">
                  Mẫu tham khảo chuẩn THPT 2026 (CV 1257/BGDĐT-QLCL) — Khóa cấu trúc
                </p>
                <p className="text-[11px] text-rose-800 leading-relaxed">
                  Bảo toàn nguyên bản 40 câu P.I + 8 câu Đ/S P.II + 6 câu TL ngắn P.III, 2 màu đen-đỏ, khổ 205–210 × 295–297 mm, định lượng 100–120 g/m². Để thay đổi số câu hoặc bố cục, hãy nhân bản sang mẫu tùy chỉnh.
                </p>
              </div>
            </div>
            {onCloneAsCustom && (
              <button
                type="button"
                onClick={onCloneAsCustom}
                className="w-full py-2 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Nhân bản thành mẫu tùy chỉnh để sửa</span>
              </button>
            )}
          </div>
        )}

        {/* School & Title */}
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Tên trường / Đơn vị
            </label>
            <input
              type="text"
              value={template.schoolName}
              onChange={(e) => updateField('schoolName', e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              placeholder={schoolCfg.schoolName}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Môn học</label>
              <input
                type="text"
                value={template.subjectName}
                onChange={(e) => updateField('subjectName', e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Khối lớp</label>
              <input
                type="text"
                value={template.grade}
                onChange={(e) => updateField('grade', e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Tên kỳ kiểm tra / Tiêu đề phiếu
            </label>
            <input
              type="text"
              value={template.title}
              onChange={(e) => updateField('title', e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <label className="text-xs font-semibold text-slate-700">
              Font chữ chuẩn hóa (Unicode tiếng Việt)
            </label>
            <select
              value={template.fontFamily || 'Arial'}
              onChange={(e) => updateField('fontFamily', e.target.value as OMRSheetFontFamily)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold bg-white text-slate-800"
            >
              <option value="Arial">Arial (Mặc định chuẩn OMR)</option>
              <option value="Times New Roman">Times New Roman</option>
            </select>
          </div>
        </div>

        {/* Question Counts */}
        <fieldset disabled={isOfficialLocked} className={`pt-3 border-t border-slate-100 space-y-4 ${isOfficialLocked ? 'opacity-65' : ''}`}>
          {/* Phần I */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800">
                Phần I: Trắc nghiệm A, B, C, D ({template.part1Count} câu)
              </label>
              <span className="text-xs text-slate-500 tabular-nums">
                Tối đa 60 câu
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {[0, 12, 16, 20, 24, 28, 32, 40, 50].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => updateField('part1Count', cnt)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors tabular-nums ${
                    template.part1Count === cnt
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {cnt} câu
                </button>
              ))}
              <div className="inline-flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => updateField('part1Count', Math.max(0, template.part1Count - 4))}
                  className="px-2 py-1 text-xs font-bold text-slate-700 hover:bg-slate-200 rounded cursor-pointer"
                  title="Giảm 4 câu"
                >
                  -4
                </button>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={template.part1Count}
                  onChange={(e) =>
                    updateField('part1Count', Math.max(0, Math.min(60, Number(e.target.value) || 0)))
                  }
                  className="w-14 px-1.5 py-1 text-xs font-bold text-center rounded bg-white border border-slate-200 tabular-nums"
                  aria-label="Nhập số câu trắc nghiệm tùy chỉnh"
                />
                <button
                  type="button"
                  onClick={() => updateField('part1Count', Math.min(60, template.part1Count + 4))}
                  className="px-2 py-1 text-xs font-bold text-slate-700 hover:bg-slate-200 rounded cursor-pointer"
                  title="Tăng 4 câu"
                >
                  +4
                </button>
              </div>
            </div>
            {template.part1Count > 0 && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600">Tổng điểm Phần I:</span>
                <input
                  type="number"
                  step={0.25}
                  min={0}
                  max={20}
                  value={template.part1TotalScore}
                  onChange={(e) =>
                    updateField('part1TotalScore', Math.max(0, Number(e.target.value) || 0))
                  }
                  className="w-24 px-2.5 py-1 rounded-lg border border-slate-200 font-semibold text-right tabular-nums"
                />
              </div>
            )}
          </div>

          {/* Phần II */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800">
                Phần II: Đúng / Sai ({template.part2Count} câu × a,b,c,d)
              </label>
              <span className="text-xs text-slate-500 tabular-nums">Tối đa 8 câu</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[0, 2, 4, 6, 8].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => updateField('part2Count', cnt)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    template.part2Count === cnt
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {cnt} câu
                </button>
              ))}
            </div>
            {template.part2Count > 0 && (
              <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                <div>
                  <span className="block text-slate-600 mb-1">Tổng điểm Phần II</span>
                  <input
                    type="number"
                    step={0.25}
                    min={0}
                    max={20}
                    value={template.part2TotalScore}
                    onChange={(e) =>
                      updateField('part2TotalScore', Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-semibold tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-slate-600 mb-1">Thang chấm Đ/S</span>
                  <select
                    value={template.part2ScoringMode}
                    onChange={(e) =>
                      updateField('part2ScoringMode', e.target.value as OMRPart2ScoringMode)
                    }
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200 font-medium bg-white"
                  >
                    <option value="equal">Mặc định: Chia đều (0.25đ mỗi ý)</option>
                    <option value="moet_2025">Chuẩn Bộ GD (0.1/0.25/0.5/1)</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Phần III: Trả lời ngắn */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800">
                Phần III: Trả lời ngắn ({template.part3ShortCount || 0} câu)
              </label>
              <span className="text-xs text-slate-500 tabular-nums">Tô &apos;-&apos;, &apos;.&apos;, 0–9</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[0, 2, 4, 6, 8].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => updateField('part3ShortCount', cnt)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    (template.part3ShortCount || 0) === cnt
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {cnt} câu
                </button>
              ))}
            </div>
            {(template.part3ShortCount || 0) > 0 && (
              <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                <div>
                  <span className="block text-slate-600 mb-1">Tổng điểm TL ngắn</span>
                  <input
                    type="number"
                    step={0.25}
                    min={0}
                    max={20}
                    value={template.part3ShortTotalScore ?? 2}
                    onChange={(e) =>
                      updateField('part3ShortTotalScore', Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-semibold tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-slate-600 mb-1">Số ô ký tự / câu</span>
                  <select
                    value={layoutCfg.shortBoxChars || 4}
                    onChange={(e) =>
                      updateLayoutField('shortBoxChars', Number(e.target.value) as 4 | 5 | 6)
                    }
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200 font-medium bg-white"
                  >
                    <option value={4}>4 ký tự (chuẩn Bộ GD)</option>
                    <option value={5}>5 ký tự</option>
                    <option value={6}>6 ký tự</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Tự luận & SBD */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={template.includePart3Essay}
                  onChange={(e) => updateField('includePart3Essay', e.target.checked)}
                  className="w-4 h-4 rounded accent-emerald-600"
                />
                <span>
                  {(template.part3ShortCount || 0) > 0 ? 'Phần IV' : 'Phần III'}: Bố trí khu vực Tự luận trên giấy
                </span>
              </label>
              {template.includePart3Essay && (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-slate-500">Điểm tối đa:</span>
                  <input
                    type="number"
                    step={0.5}
                    min={0}
                    max={10}
                    value={template.part3MaxScore}
                    onChange={(e) =>
                      updateField('part3MaxScore', Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-16 px-2 py-1 rounded-lg border border-slate-200 font-semibold text-right tabular-nums"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">Số chữ số Số báo danh (SBD):</span>
              <div className="flex gap-1.5">
                {([4, 6] as const).map((digits) => (
                  <button
                    key={digits}
                    type="button"
                    onClick={() => updateField('sbdDigits', digits)}
                    className={`px-3 py-1 rounded-lg font-semibold cursor-pointer ${
                      template.sbdDigits === digits
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {digits} chữ số
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Smart Adaptive Layout Customization */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100 bg-slate-50/70 p-3 rounded-xl border border-slate-200/70">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">Tùy biến bố cục phiếu thông minh</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => applyLayoutPreset('minimal')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                    layoutStyle === 'minimal'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  Tối giản
                </button>
                <button
                  type="button"
                  onClick={() => applyLayoutPreset('standard')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                    layoutStyle === 'standard'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  Truyền thống
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                <span className="text-slate-600 font-medium">Khổ giấy:</span>
                <div className="flex gap-1">
                  {(['A4', 'A5'] as const).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => updateLayoutField('paperSize', sz)}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer ${
                        paperSize === sz ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              {template.part1Count > 0 && template.part1Count <= 30 && (
                <div className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                  <span className="text-slate-600 font-medium">Cột P.I:</span>
                  <div className="flex gap-1">
                    {([2, 4] as const).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updateLayoutField('part1Cols', c)}
                        className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer ${
                          (layoutCfg.part1Cols || 4) === c
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {c} cột
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {part1ColLayout.activeCols > 0 && (
              <div className="text-[11px] text-slate-600 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-slate-700">
                  Đồng bộ cột chấm ({part1ColLayout.activeCols} cột × {part1ColLayout.rowsPerCol} câu):
                </span>
                {part1ColLayout.columns.map((col) => (
                  <span
                    key={`col-prev-${col.colIndex}`}
                    className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono text-[10px] font-bold"
                  >
                    Cột {col.colIndex + 1}: {col.startQ}–{col.endQ}
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-0.5 text-[11px]">
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={showScoreBox}
                  onChange={(e) => updateLayoutField('showScoreBox', e.target.checked)}
                  className="accent-emerald-600"
                />
                <span>Khung ghi điểm</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={showSignature}
                  onChange={(e) => updateLayoutField('showSignature', e.target.checked)}
                  className="accent-emerald-600"
                />
                <span>Dòng chữ ký</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={showBubbleGuide}
                  onChange={(e) => updateLayoutField('showBubbleGuide', e.target.checked)}
                  className="accent-emerald-600"
                />
                <span>Hình minh họa tô ô</span>
              </label>
            </div>
          </div>
        </fieldset>

        {/* Color Theme & Fiducial Safety Margin (>= 4.5mm) — Preview/Safe-guide always usable */}
        <div className="pt-3 border-t border-slate-100 space-y-3 bg-slate-50/80 p-3 rounded-xl border border-slate-200/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-rose-600" />
              <span>Hệ màu &amp; Định vị mép giấy (≥ 4,5 mm)</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-1 ${
                fiducialSafety.isSafe
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-rose-100 text-rose-800'
              }`}
            >
              <ShieldCheck className="w-3 h-3" />
              <span>Cách mép {fiducialSafety.edgeClearanceMm} mm</span>
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-xs">
            <button
              type="button"
              disabled={isOfficialLocked}
              onClick={() => updateLayoutField('colorTheme', 'black')}
              className={`py-1.5 px-2.5 rounded-lg font-semibold cursor-pointer border text-left transition-colors ${
                colorTheme === 'black'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200'
              } disabled:opacity-60`}
            >
              Đen chuẩn (tiết kiệm mực)
            </button>
            <button
              type="button"
              disabled={isOfficialLocked}
              onClick={() => updateLayoutField('colorTheme', 'black_red')}
              className={`py-1.5 px-2.5 rounded-lg font-semibold cursor-pointer border text-left transition-colors ${
                colorTheme === 'black_red'
                  ? 'bg-rose-700 text-white border-rose-700'
                  : 'bg-white text-rose-800 border-rose-200'
              } disabled:opacity-60`}
            >
              Đen &amp; Đỏ (Chuẩn 2026)
            </button>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-700 font-medium">Lùi dấu định vị từ mép giấy:</span>
              <span className="font-bold text-slate-900 tabular-nums">{fiducialInsetMm.toFixed(1)} mm</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={4.5}
                max={12.0}
                step={0.5}
                value={fiducialInsetMm}
                onChange={(e) => updateLayoutField('fiducialInsetMm', Number(e.target.value))}
                className="flex-1 accent-emerald-600 cursor-pointer"
              />
              {[5.0, 6.5, 8.5].map((presetMm) => (
                <button
                  key={presetMm}
                  type="button"
                  onClick={() => updateLayoutField('fiducialInsetMm', presetMm)}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer border ${
                    Math.abs(fiducialInsetMm - presetMm) < 0.25
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  {presetMm}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-[11px] cursor-pointer text-slate-700 font-medium">
            <input
              type="checkbox"
              checked={showPrintSafeGuide}
              onChange={(e) => updateLayoutField('showPrintSafeGuide', e.target.checked)}
              className="accent-emerald-600"
            />
            <span>Hiển thị khung ranh giới an toàn 4,5 mm khi xem trước</span>
          </label>

          {fiducialSafety.warnings.length > 0 && (
            <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] space-y-1">
              {fiducialSafety.warnings.map((w, i) => (
                <p key={i}>• {w}</p>
              ))}
            </div>
          )}
        </div>

        {/* Batch Print Options */}
        <div className="pt-3 border-t border-slate-100 space-y-3">
          <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setPrintMode('blank')}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                printMode === 'blank' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              In phiếu mẫu trống
            </button>
            <button
              type="button"
              onClick={() => setPrintMode('class_batch')}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                printMode === 'class_batch' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              In sẵn theo lớp ({classStudents.length})
            </button>
          </div>

          {printMode === 'blank' ? (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">Số bản in</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={blankCopies}
                  onChange={(e) => setBlankCopies(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 font-semibold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Mã đề in sẵn (nếu bật)</label>
                <select
                  value={defaultExamCode}
                  onChange={(e) => setDefaultExamCode(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-semibold bg-white"
                >
                  {template.examCodes.map((v) => (
                    <option key={v.code} value={v.code}>
                      Mã {v.code}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-600 mb-1">Chọn lớp</label>
                  <select
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-semibold bg-white"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.name}>
                        Lớp {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Mã đề gán</label>
                  <select
                    value={defaultExamCode}
                    onChange={(e) => setDefaultExamCode(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-semibold bg-white"
                  >
                    {template.examCodes.map((v) => (
                      <option key={v.code} value={v.code}>
                        Mã {v.code}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {classStudents.length === 0 && (
                <p className="text-[11px] text-amber-700 bg-amber-50 p-2 rounded-lg border border-amber-200">
                  Lớp {selectedClassId || 'đang chọn'} chưa có danh sách học sinh. Hãy thêm ở mục Học sinh & Gán Thẻ ID hoặc in phiếu trống.
                </p>
              )}
              <label className="flex items-center gap-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={preFillSbdBubbles}
                  onChange={(e) => setPreFillSbdBubbles(e.target.checked)}
                  className="accent-emerald-600"
                />
                <span className="text-slate-700 font-medium">Tự động tô sẵn ô SBD của từng em</span>
              </label>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={preFillExamCodeBubbles}
              onChange={(e) => setPreFillExamCodeBubbles(e.target.checked)}
              className="accent-emerald-600"
            />
            <span className="text-slate-700 font-medium">Tô sẵn ô Mã đề {defaultExamCode} khi in</span>
          </label>

          {exportError && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{exportError}</span>
            </div>
          )}

          {exportStatus !== 'idle' && (
            <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-xs font-semibold flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-600 shrink-0" />
              <span>{exportProgressText}</span>
            </div>
          )}

          {/* 4 Action Buttons: Preview, Print, Download PDF, Download Word (.docx) */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setPreviewPageIndex(0);
                setShowPreviewModal(true);
              }}
              className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors border border-slate-200"
            >
              <Eye className="w-4 h-4 text-slate-700" />
              <span>Xem trước mẫu phiếu</span>
            </button>

            <button
              type="button"
              onClick={handlePrintNow}
              className="py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-colors"
            >
              <Printer className="w-4 h-4 text-emerald-400" />
              <span>In mẫu phiếu ({pagesToPrint.length} trang)</span>
            </button>

            <button
              type="button"
              disabled={exportStatus !== 'idle'}
              onClick={handleDownloadPdf}
              className="py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-colors"
            >
              <FileDown className="w-4 h-4" />
              <span>Tải mẫu phiếu PDF</span>
            </button>

            <button
              type="button"
              disabled={exportStatus !== 'idle'}
              onClick={handleDownloadDocx}
              className="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-colors"
            >
              <FileText className="w-4 h-4" />
              <span>Tải mẫu phiếu Word (.docx)</span>
            </button>
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            Hỗ trợ mọi máy in hệ thống (USB, mạng LAN, Wi-Fi). Khi in, hãy giữ tỉ lệ <strong>100% / Actual Size</strong> và khổ giấy <strong>{paperSize}</strong> để không cắt mất 4 dấu định vị góc.
          </p>
        </div>
      </div>

      {/* Right Live Preview */}
      <div className="lg:col-span-7 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700">
          <span className="font-semibold">
            Xem trước {paperSize} ({paperSize === 'A5' ? '148×210mm' : '210×297mm'} · {template.fontFamily || 'Arial'})
          </span>
          <div className="flex flex-wrap items-center gap-2 tabular-nums">
            <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
              Trắc nghiệm: {objectiveMaxScore.toFixed(2)} đ
            </span>
            {essayMaxScore > 0 && (
              <span className="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                Tự luận (nhập sau): {essayMaxScore.toFixed(2)} đ
              </span>
            )}
            <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-extrabold">
              Tổng: {(objectiveMaxScore + essayMaxScore).toFixed(2)} đ
            </span>
          </div>
        </div>

        <div className="bg-slate-200/80 p-3 sm:p-5 rounded-2xl border border-slate-300 overflow-hidden">
          <div className="max-w-[680px] mx-auto shadow-xl border border-slate-300 bg-white">
            <OMRSheetSvg template={template} prefill={pagesToPrint[0]} />
          </div>
        </div>
      </div>

      {/* Full-Screen A4 Print Preview Modal */}
      {showPreviewModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex flex-col">
          <div className="px-4 sm:px-6 py-3 bg-slate-900 text-white border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-sm font-bold">
                Xem trước mẫu phiếu {paperSize} ({previewPageIndex + 1}/{pagesToPrint.length})
              </span>
              {pagesToPrint.length > 1 && (
                <div className="inline-flex items-center gap-1 bg-slate-800 rounded-lg p-1 text-xs">
                  <button
                    type="button"
                    disabled={previewPageIndex === 0}
                    onClick={() => setPreviewPageIndex((p) => Math.max(0, p - 1))}
                    className="p-1 rounded hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="px-2 tabular-nums font-semibold">
                    Trang {previewPageIndex + 1}
                  </span>
                  <button
                    type="button"
                    disabled={previewPageIndex >= pagesToPrint.length - 1}
                    onClick={() =>
                      setPreviewPageIndex((p) => Math.min(pagesToPrint.length - 1, p + 1))
                    }
                    className="p-1 rounded hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrintNow}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>In ngay</span>
              </button>
              <button
                type="button"
                disabled={exportStatus !== 'idle'}
                onClick={handleDownloadPdf}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <FileDown className="w-4 h-4" />
                <span>Tải PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setShowPreviewModal(false)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-8 flex justify-center">
            <div className="w-full max-w-[794px] bg-white shadow-2xl border border-slate-300 self-start">
              <OMRSheetSvg template={template} prefill={pagesToPrint[previewPageIndex]} />
            </div>
          </div>
        </div>
      )}

      {/* Dedicated A4 Print Portal - Exact 100% A4 scale, zero OS header/footer clipping */}
      {isPrintPortalMounted &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <style>{`
              @media screen {
                #omr-print-portal { display: none !important; }
              }
              @media print {
                @page {
                  size: ${paperSize} portrait;
                  margin: 0;
                }
                html, body {
                  width: ${paperSize === 'A5' ? '148mm' : '210mm'} !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  background: #ffffff !important;
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
                body > *:not(#omr-print-portal) { display: none !important; }
                #omr-print-portal {
                  display: block !important;
                  position: static !important;
                  width: ${paperSize === 'A5' ? '148mm' : '210mm'} !important;
                  margin: 0 !important;
                  padding: 0 !important;
                }
                .omr-a4-page {
                  width: ${paperSize === 'A5' ? '148mm' : '210mm'};
                  height: ${paperSize === 'A5' ? '210mm' : '297mm'};
                  margin: 0;
                  padding: 0;
                  page-break-after: always;
                  break-after: page;
                  page-break-inside: avoid;
                  break-inside: avoid;
                  overflow: hidden;
                  background: #ffffff;
                }
                .omr-a4-page:last-child {
                  page-break-after: auto;
                  break-after: auto;
                }
              }
            `}</style>
            <div id="omr-print-portal">
              {pagesToPrint.map((prefillItem, idx) => (
                <div key={`omr-print-pg-${idx}`} className="omr-a4-page">
                  <OMRSheetSvg template={template} prefill={prefillItem} forPrint />
                </div>
              ))}
            </div>
          </>,
          document.body
        )}
    </div>
  );
};
