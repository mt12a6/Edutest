import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Printer,
  Users,
  Sliders,
  CheckCircle2,
  FileCheck,
  Sparkles,
  Copy,
  Layers
} from 'lucide-react';
import { SchoolClass, PlickersStudent } from '../../types';
import { OMRPart2ScoringMode, OMRTemplateConfig } from '../../types/omr';
import { OMRSheetPrefill, OMRSheetSvg } from './OMRSheetSvg';
import { getPlickersStudents } from '../../services/db';

interface OMRSheetPrintStudioProps {
  template: OMRTemplateConfig;
  onUpdateTemplate: (next: OMRTemplateConfig) => void;
  classes: SchoolClass[];
}

export const OMRSheetPrintStudio: React.FC<OMRSheetPrintStudioProps> = ({
  template,
  onUpdateTemplate,
  classes,
}) => {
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

  const handlePrintNow = () => {
    setIsPrintPortalMounted(true);
    setTimeout(() => {
      window.print();
    }, 120);
  };

  useEffect(() => {
    const onAfterPrint = () => setIsPrintPortalMounted(false);
    window.addEventListener('afterprint', onAfterPrint);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, []);

  const updateField = <K extends keyof OMRTemplateConfig>(key: K, value: OMRTemplateConfig[K]) => {
    onUpdateTemplate({
      ...template,
      [key]: value,
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Configurator */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-5 shadow-xs">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">Thiết kế Phiếu Trả Lời A4</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Tự động gắn 4 dấu định vị chuẩn để camera iPhone nhận diện chính xác
            </p>
          </div>
          <Sliders className="w-5 h-5 text-emerald-600 shrink-0" />
        </div>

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
              placeholder="Ví dụ: Trường THCS Nguyễn Văn Trỗi"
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
        </div>

        {/* Question Counts */}
        <div className="pt-3 border-t border-slate-100 space-y-4">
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
                    <option value="moet_2025">Chuẩn Bộ GD (0.1/0.25/0.5/1)</option>
                    <option value="equal">Chia đều (0.25 mỗi ý)</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Phần III Tự luận & SBD */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={template.includePart3Essay}
                  onChange={(e) => updateField('includePart3Essay', e.target.checked)}
                  className="w-4 h-4 rounded accent-emerald-600"
                />
                <span>Phần III: Bố trí khu vực Tự luận trên giấy</span>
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

          <button
            type="button"
            onClick={handlePrintNow}
            className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-colors"
          >
            <Printer className="w-4 h-4 text-emerald-400" />
            <span>In phiếu A4 / Lưu PDF ({pagesToPrint.length} trang)</span>
          </button>
        </div>
      </div>

      {/* Right Live A4 Preview */}
      <div className="lg:col-span-7 space-y-3">
        <div className="flex items-center justify-between px-1 text-xs text-slate-600">
          <span className="font-semibold">
            Xem trước khổ giấy A4 chuẩn (210mm × 297mm)
          </span>
          <span className="tabular-nums">
            Tổng thang điểm: {(
              (template.part1Count > 0 ? template.part1TotalScore : 0) +
              (template.part2Count > 0 ? template.part2TotalScore : 0) +
              (template.includePart3Essay ? template.part3MaxScore : 0)
            ).toFixed(2)} đ
          </span>
        </div>

        <div className="bg-slate-200/80 p-3 sm:p-5 rounded-2xl border border-slate-300 overflow-hidden">
          <div className="max-w-[680px] mx-auto shadow-xl border border-slate-300 bg-white">
            <OMRSheetSvg template={template} prefill={pagesToPrint[0]} />
          </div>
        </div>
      </div>

      {/* Dedicated A4 Print Portal - Clean @media print CSS without touching document.body.innerHTML */}
      {isPrintPortalMounted &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <style>{`
              @media screen {
                #omr-print-portal { display: none !important; }
              }
              @media print {
                @page { size: A4 portrait; margin: 0; }
                html, body { margin: 0 !important; padding: 0 !important; background: #ffffff !important; }
                body > *:not(#omr-print-portal) { display: none !important; }
                #omr-print-portal {
                  display: block !important;
                  position: static !important;
                  width: 210mm !important;
                  margin: 0 !important;
                  padding: 0 !important;
                }
                .omr-a4-page {
                  width: 210mm;
                  height: 297mm;
                  page-break-after: always;
                  break-after: page;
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
