import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Printer,
  FileText,
  KeyRound,
  ClipboardCheck,
  Check,
  Shuffle,
  FileDown,
  RefreshCw,
} from 'lucide-react';
import { Exam, Question } from '../../types';
import { MathRenderer } from './MathRenderer';
import { getExamQuestions } from '../../services/db';
import { OMRSheetSvg } from '../omr/OMRSheetSvg';
import { OMRTemplateConfig } from '../../types/omr';
import { getCachedSchoolConfig } from '../../services/schoolSettingsService';
import { saveOMRTemplate } from '../../services/omrService';
import {
  buildExamPrintOMRTemplate,
  exportExamBundleToPdf,
  exportExamBundleToWord,
  getQuestionsForExamCode,
} from '../../utils/examBundleExportUtils';
import { RegularAnswerSheet } from './RegularAnswerSheet';
import {
  AISheetHeaderOptions,
  AnswerSheetAttachmentMode,
  AnswerSheetPosition,
  DEFAULT_AI_SHEET_HEADER_OPTIONS,
  DEFAULT_ESSAY_SPACE_CONFIG,
  EssaySpaceConfig,
  RegularSheetColumns,
  resolveEssayLinesForQuestion,
} from '../../utils/regularAnswerSheetUtils';

export type ExamPrintMode = 'exam' | 'omr_only' | 'exam_with_omr' | 'bundle_codes' | 'answers';

interface ExamPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  exam: Exam;
  questions?: Question[];
  defaultMode?: ExamPrintMode | 'answer_key';
  mode?: ExamPrintMode | 'answer_key';
}

function deterministicShuffleQuestions(list: Question[], seedNum: number): Question[] {
  if (list.length <= 1) return [...list];
  const copy = [...list];
  let m = copy.length;
  let s = seedNum;
  while (m) {
    s = (s * 9301 + 49297) % 233280;
    const i = Math.floor((s / 233280) * m--);
    const tmp = copy[m];
    copy[m] = copy[i];
    copy[i] = tmp;
  }
  return copy;
}

function getQuestionsForCode(
  exam: Exam,
  questions: Question[],
  code: string
): { p1: Question[]; p2: Question[]; p3: Question[]; p4: Question[] } {
  const p1Raw = questions.filter((q) => q.type === 'multiple_choice');
  const p2Raw = questions.filter((q) => q.type === 'true_false');
  const p3Raw = questions.filter((q) => q.type === 'fill_blank');
  const p4Raw = questions.filter((q) => q.type === 'essay');

  const useOriginalOrder = Boolean(
    (exam.examCode && exam.examCode === code) || (exam.trialCode && exam.trialCode === code)
  );
  if (useOriginalOrder) {
    return { p1: p1Raw, p2: p2Raw, p3: p3Raw, p4: p4Raw };
  }

  const seed = (exam.id + '_' + code)
    .split('')
    .reduce((acc, c) => acc + c.charCodeAt(0), 0);

  return {
    p1: deterministicShuffleQuestions(p1Raw, seed + 11),
    p2: deterministicShuffleQuestions(p2Raw, seed + 37),
    p3: deterministicShuffleQuestions(p3Raw, seed + 53),
    p4: deterministicShuffleQuestions(p4Raw, seed + 73),
  };
}

export const ExamPrintModal: React.FC<ExamPrintModalProps> = ({
  isOpen,
  onClose,
  exam,
  questions: initialQuestions,
  defaultMode = 'exam',
  mode,
}) => {
  const schoolCfg = getCachedSchoolConfig();
  const resolveInitialMode = (): ExamPrintMode => {
    const raw = mode || defaultMode;
    if (raw === 'answer_key') return 'answers';
    if (raw === 'exam_with_omr') return 'exam';
    return raw;
  };

  const resolveInitialSheetMode = (): AnswerSheetAttachmentMode => {
    const raw = mode || defaultMode;
    if (raw === 'exam_with_omr' || raw === 'bundle_codes') return 'omr_attached';
    if (raw === 'exam') return 'regular';
    return 'none';
  };

  const [printMode, setPrintMode] = useState<ExamPrintMode>(resolveInitialMode);
  const [sheetMode, setSheetMode] = useState<AnswerSheetAttachmentMode>(resolveInitialSheetMode);
  const [sheetPosition, setSheetPosition] = useState<AnswerSheetPosition>('top');
  const [regularSheetCols, setRegularSheetCols] = useState<RegularSheetColumns>(3);
  const [includeEssayOnRegular, setIncludeEssayOnRegular] = useState<boolean>(true);
  const [essaySpaceConfig, setEssaySpaceConfig] = useState<EssaySpaceConfig>(DEFAULT_ESSAY_SPACE_CONFIG);
  const [aiSheetHeaderOpts, setAiSheetHeaderOpts] = useState<AISheetHeaderOptions>(
    DEFAULT_AI_SHEET_HEADER_OPTIONS
  );
  const [loadedQuestions, setLoadedQuestions] = useState<Question[]>(initialQuestions || []);
  const [schoolName, setSchoolName] = useState<string>(schoolCfg.schoolName.toUpperCase());
  const [examHeaderTitle, setExamHeaderTitle] = useState<string>('BÀI KIỂM TRA ĐÁNH GIÁ ĐỊNH KỲ');
  const [teacherName, setTeacherName] = useState<string>(exam.createdByName || 'Tổ bộ môn');
  const [fontFamily, setFontFamily] = useState<'Arial' | 'Times New Roman'>('Times New Roman');
  const [omrPresetChoice, setOmrPresetChoice] = useState<
    'auto' | 'edutest_primary_thcs' | 'official_thpt_2026'
  >('auto');
  const [examCode, setExamCode] = useState<string>(exam.examCode || exam.trialCode || '101');
  const [bundleCodes, setBundleCodes] = useState<string[]>(() => {
    const base = ['101', '102', '103', '104'];
    const own = exam.examCode || exam.trialCode;
    if (own && !base.includes(own)) return [own, '101', '102', '103'];
    return base;
  });
  const [customCodeInput, setCustomCodeInput] = useState<string>('');
  const [preFillExamCodeBubbles, setPreFillExamCodeBubbles] = useState<boolean>(true);
  const [includeAnswerKeyAtEnd, setIncludeAnswerKeyAtEnd] = useState<boolean>(false);
  const [omrPaperSize, setOmrPaperSize] = useState<'A4' | 'A5'>('A4');
  const [isPrintPortalMounted, setIsPrintPortalMounted] = useState<boolean>(false);
  const [exportBusy, setExportBusy] = useState<'idle' | 'pdf' | 'docx'>('idle');
  const [exportStatus, setExportStatus] = useState<string>('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [omrSyncState, setOmrSyncState] = useState<'idle' | 'saving' | 'saved'>('idle');

  useEffect(() => {
    if (isOpen) {
      setPrintMode(resolveInitialMode());
      setSheetMode(resolveInitialSheetMode());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, mode, defaultMode]);

  useEffect(() => {
    if (!initialQuestions || initialQuestions.length === 0) {
      getExamQuestions(exam.id)
        .then((qList) => setLoadedQuestions(qList))
        .catch(() => {});
    } else {
      setLoadedQuestions(initialQuestions);
    }
  }, [exam.id, initialQuestions]);

  useEffect(() => {
    const onAfterPrint = () => setIsPrintPortalMounted(false);
    window.addEventListener('afterprint', onAfterPrint);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, []);

  const questions = loadedQuestions;

  const activeCodes = useMemo(() => {
    if (printMode === 'bundle_codes') {
      return bundleCodes.length > 0 ? bundleCodes : [examCode || '101'];
    }
    return [examCode || '101'];
  }, [printMode, bundleCodes, examCode]);

  const baseOmrTemplate: OMRTemplateConfig = useMemo(() => {
    const tpl = buildExamPrintOMRTemplate(exam, questions, {
      presetId: omrPresetChoice,
      schoolName,
      examSessionLabel: examHeaderTitle,
      paperSize: omrPaperSize,
      fontFamily,
      codes: activeCodes,
    });
    return {
      ...tpl,
      title: exam.title || examHeaderTitle,
    };
  }, [exam, questions, omrPresetChoice, schoolName, examHeaderTitle, omrPaperSize, fontFamily, activeCodes]);

  const adjustEssayQuestionLines = (q: Question, idx: number, nextCount: number) => {
    const clamped = Math.max(2, Math.min(24, nextCount));
    const key = q.id || `idx_${idx}`;
    setEssaySpaceConfig((prev) => ({
      ...prev,
      perQuestionLines: {
        ...(prev.perQuestionLines || {}),
        [key]: clamped,
      },
    }));
  };

  const handleSyncOmrTemplate = async () => {
    setOmrSyncState('saving');
    try {
      await saveOMRTemplate(baseOmrTemplate);
      setOmrSyncState('saved');
      setTimeout(() => setOmrSyncState('idle'), 2800);
    } catch {
      setOmrSyncState('idle');
    }
  };

  const toggleBundleCode = (code: string) => {
    setBundleCodes((prev) => {
      if (prev.includes(code)) {
        return prev.length > 1 ? prev.filter((c) => c !== code) : prev;
      }
      return [...prev, code];
    });
  };

  const handleAddCustomCode = () => {
    const cleaned = customCodeInput.replace(/\D/g, '').slice(0, 3);
    if (!cleaned) return;
    const padded = cleaned.padStart(3, '0');
    if (!bundleCodes.includes(padded)) {
      setBundleCodes((prev) => [...prev, padded]);
    }
    setCustomCodeInput('');
  };

  const handlePrint = () => {
    setExportError(null);
    setIsPrintPortalMounted(true);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const handleDownloadPdf = async () => {
    setExportError(null);
    setExportBusy('pdf');
    setExportStatus('Đang kết xuất PDF chuẩn...');
    try {
      await exportExamBundleToPdf({
        exam,
        questions,
        mode: printMode,
        sheetMode,
        sheetPosition,
        regularSheetCols,
        includeEssayOnRegularSheet: includeEssayOnRegular,
        essaySpaceConfig,
        aiSheetHeaderOptions: aiSheetHeaderOpts,
        codes: activeCodes,
        schoolName,
        departmentName: schoolCfg.departmentName,
        examHeaderTitle,
        teacherName,
        fontFamily,
        omrTemplate: baseOmrTemplate,
        preFillExamCodeBubbles,
        includeAnswerKeyAtEnd,
        onProgress: (label) => setExportStatus(label),
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Không thể xuất file PDF.');
    } finally {
      setExportBusy('idle');
      setExportStatus('');
    }
  };

  const handleDownloadWord = async () => {
    setExportError(null);
    setExportBusy('docx');
    setExportStatus('Đang tạo tài liệu Word (.docx)...');
    try {
      await exportExamBundleToWord({
        exam,
        questions,
        mode: printMode,
        sheetMode,
        sheetPosition,
        regularSheetCols,
        includeEssayOnRegularSheet: includeEssayOnRegular,
        essaySpaceConfig,
        aiSheetHeaderOptions: aiSheetHeaderOpts,
        codes: activeCodes,
        schoolName,
        departmentName: schoolCfg.departmentName,
        examHeaderTitle,
        fontFamily,
        omrTemplate: baseOmrTemplate,
        preFillExamCodeBubbles,
        includeAnswerKeyAtEnd,
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Không thể xuất file Word (.docx).');
    } finally {
      setExportBusy('idle');
      setExportStatus('');
    }
  };

  if (!isOpen) return null;

  const docFontClass = fontFamily === 'Times New Roman' ? 'font-serif' : 'font-sans';

  const renderExamPaper = (code: string, isForPrint = false, embedRegularSheet = false) => {
    const { p1, p2, p3, p4 } = getQuestionsForExamCode(exam, questions, code);
    const essaySectionNum = p3.length > 0 ? 'PHẦN IV' : 'PHẦN III';
    const isTopAISheet = embedRegularSheet && sheetPosition === 'top';
    const isTopFlow = sheetMode !== 'none' && sheetPosition === 'top';
    const p2StartNum = isTopAISheet ? p1.length + 1 : 1;
    const p3StartNum = isTopAISheet ? p1.length + p2.length + 1 : 1;

    return (
      <div
        className={
          isForPrint
            ? `exam-print-doc-page bg-white text-slate-950 ${docFontClass} leading-normal space-y-3`
            : `bg-white p-6 sm:p-10 shadow-lg text-slate-950 ${docFontClass} leading-normal space-y-4`
        }
      >
        {isTopAISheet && (
          <RegularAnswerSheet
            exam={exam}
            questions={questions}
            examCode={code}
            schoolName={schoolName}
            examHeaderTitle={examHeaderTitle}
            fontFamily={fontFamily}
            columnCount={regularSheetCols}
            position="top"
            includeEssayArea={includeEssayOnRegular}
            essaySpaceConfig={essaySpaceConfig}
            aiSheetHeaderOptions={aiSheetHeaderOpts}
            compact
            isForPrint={isForPrint}
          />
        )}

        {isTopAISheet ? (
          <div className="text-center font-bold text-sm text-slate-950 pb-1 break-inside-avoid">
            {exam.title.toUpperCase()} — Môn: {exam.subjectName || 'Chung'} — Thời gian: {exam.durationMinutes || 45} phút
          </div>
        ) : (
          <>
            {isTopFlow && (
              <div className="exam-section-header border-l-4 border-indigo-700 bg-indigo-50/70 px-3 py-2 text-xs font-black uppercase tracking-wide text-slate-950 flex flex-wrap items-center justify-between gap-2">
                <span>PHẦN B. NỘI DUNG ĐỀ THI (MÃ ĐỀ: {code})</span>
                <span className="font-semibold text-[11px] text-slate-700 normal-case">
                  Môn {exam.subjectName} · Khối {exam.grade} · {exam.durationMinutes} phút
                </span>
              </div>
            )}

            {/* Header section (Nghị định 30/2020 style) */}
            <div className="border-b-2 border-slate-900 pb-3 break-inside-avoid">
              <div className="grid grid-cols-2 gap-4 text-center">
                <div className="space-y-0.5">
                  <p className="font-bold text-xs uppercase tracking-wider">{schoolName}</p>
                  <p className="font-bold text-xs uppercase tracking-wide">
                    TỔ CHUYÊN MÔN: {exam.subjectName?.toUpperCase()}
                  </p>
                  <p className="text-[11px] italic text-slate-700">
                    Mã đề thi: <strong className="text-slate-950 text-xs">{code}</strong>
                  </p>
                </div>
                <div className="space-y-0.5 border-l border-slate-300 pl-4">
                  <p className="font-black text-sm uppercase tracking-wider">{examHeaderTitle}</p>
                  <p className="font-bold text-xs uppercase text-slate-800">
                    MÔN: {exam.subjectName} – KHỐI {exam.grade}
                  </p>
                  <p className="text-[11px] italic text-slate-700">
                    Thời gian làm bài: <strong>{exam.durationMinutes} phút</strong> (Không kể thời gian phát đề)
                  </p>
                </div>
              </div>

              {!isTopFlow && (
                <div className="mt-4 pt-3 border-t border-dashed border-slate-400 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div>Họ và tên thí sinh: .......................................</div>
                  <div>Lớp: ............................</div>
                  <div>Số báo danh: ................</div>
                  <div>Phòng thi: ....................</div>
                </div>
              )}
            </div>
          </>
        )}

        {/* Questions Body */}
        <div className="space-y-4 text-[13px] leading-relaxed">
          {p1.length > 0 && (
            <div className="space-y-2.5">
              <div className="exam-section-header font-bold text-xs uppercase bg-slate-100 p-1.5 border-l-4 border-slate-900">
                {isTopAISheet
                  ? `PHẦN I. Trắc nghiệm nhiều phương án lựa chọn (Câu 1 đến Câu ${p1.length})`
                  : `PHẦN I. Thí sinh trả lời từ câu 1 đến câu ${p1.length}. Mỗi câu hỏi thí sinh chỉ chọn một phương án.`}
              </div>
              <div className="space-y-3.5">
                {p1.map((q, idx) => (
                  <div key={`${code}-p1-${q.id}`} className="space-y-1.5 break-inside-avoid">
                    <div className="font-semibold text-slate-900">
                      <strong>Câu {idx + 1}: </strong>
                      <MathRenderer content={q.prompt} inline />
                    </div>
                    {q.imageUrl && (
                      <div className="py-1">
                        <img
                          src={q.imageUrl}
                          alt="Hình minh họa"
                          className="max-h-40 max-w-sm border p-1 rounded"
                        />
                      </div>
                    )}
                    {q.options &&
                      (() => {
                        const maxLen = Math.max(
                          ...(['A', 'B', 'C', 'D'] as const).map(
                            (k) => (q.options?.[k] || '').length
                          )
                        );
                        const gridClass =
                          maxLen > 60
                            ? 'grid grid-cols-1 gap-1.5 pl-3 pt-0.5'
                            : maxLen > 30
                            ? 'grid grid-cols-1 sm:grid-cols-2 gap-2 pl-3 pt-0.5'
                            : 'grid grid-cols-2 sm:grid-cols-4 gap-2 pl-3 pt-0.5';

                        return (
                          <div className={gridClass}>
                            {(['A', 'B', 'C', 'D'] as const).map((k) => (
                              <div key={k} className="flex items-start gap-1">
                                <strong className="shrink-0">{k}.</strong>
                                <div className="space-y-1">
                                  <MathRenderer content={q.options?.[k] || ''} inline />
                                  {q.optionImages?.[k] && (
                                    <img
                                      src={q.optionImages[k]}
                                      alt=""
                                      className="max-h-20 max-w-full border rounded p-0.5 mt-0.5"
                                    />
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                  </div>
                ))}
              </div>
            </div>
          )}

          {p2.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="font-bold text-xs uppercase bg-slate-100 p-1.5 border-l-4 border-slate-900">
                {isTopAISheet
                  ? `PHẦN II. Trắc nghiệm Đúng / Sai (Câu ${p2StartNum} đến Câu ${p2StartNum + p2.length - 1})`
                  : `PHẦN II. Thí sinh trả lời từ câu 1 đến câu ${p2.length}. Trong mỗi ý a), b), c), d) ở mỗi câu, thí sinh chọn Đúng hoặc Sai.`}
              </div>
              <div className="space-y-3.5">
                {p2.map((q, idx) => (
                  <div key={`${code}-p2-${q.id}`} className="space-y-1.5 break-inside-avoid">
                    <div className="font-semibold text-slate-900">
                      <strong>Câu {p2StartNum + idx}: </strong>
                      <MathRenderer content={q.prompt} inline />
                    </div>
                    {q.imageUrl && (
                      <div className="py-1">
                        <img
                          src={q.imageUrl}
                          alt="Hình minh họa"
                          className="max-h-40 max-w-sm border p-1 rounded"
                        />
                      </div>
                    )}
                    <div className="space-y-1 pl-4">
                      {(q.subQuestions || []).map((sub) => (
                        <div key={sub.key} className="flex items-start gap-2">
                          <strong>{sub.key})</strong>
                          <span>
                            <MathRenderer content={sub.text} inline />
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {p3.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="font-bold text-xs uppercase bg-slate-100 p-1.5 border-l-4 border-slate-900">
                {isTopAISheet
                  ? `PHẦN III. Trắc nghiệm trả lời ngắn (Câu ${p3StartNum} đến Câu ${p3StartNum + p3.length - 1})`
                  : `PHẦN III. Thí sinh trả lời từ câu 1 đến câu ${p3.length}. Ghi và tô kết quả trả lời ngắn vào phiếu OMR.`}
              </div>
              <div className="space-y-3.5">
                {p3.map((q, idx) => (
                  <div key={`${code}-p3-${q.id}`} className="space-y-1.5 break-inside-avoid">
                    <div className="font-semibold text-slate-900">
                      <strong>Câu {p3StartNum + idx}: </strong>
                      <MathRenderer content={q.prompt} inline />
                    </div>
                    {q.imageUrl && (
                      <div className="py-1">
                        <img
                          src={q.imageUrl}
                          alt="Hình minh họa"
                          className="max-h-40 max-w-sm border p-1 rounded"
                        />
                      </div>
                    )}
                    <div className="pl-4 text-xs italic text-slate-600">
                      Trả lời: ........................................................................................................
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {p4.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="exam-section-header font-bold text-xs uppercase bg-slate-100 p-1.5 border-l-4 border-slate-900">
                {essaySectionNum}. Tự luận (Trình bày bài làm vào phần trống dưới đây)
              </div>
              <div className="space-y-4">
                {p4.map((q, idx) => {
                  const writingLines = resolveEssayLinesForQuestion(q, idx, essaySpaceConfig);
                  return (
                    <div key={`${code}-p4-${q.id}`} className="space-y-2 break-inside-avoid">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="font-semibold text-slate-900 flex-1">
                          <strong>
                            Câu {idx + 1} ({q.points || 2.5} điểm):{' '}
                          </strong>
                          <MathRenderer content={q.prompt} inline />
                        </div>
                        {!isForPrint && (
                          <div className="flex items-center gap-1 text-[10px] bg-slate-100 border border-slate-200 rounded-lg px-2 py-0.5 shrink-0">
                            <span className="text-slate-600 font-semibold">Vùng viết:</span>
                            <button
                              type="button"
                              onClick={() => adjustEssayQuestionLines(q, idx, writingLines - 1)}
                              className="w-4 h-4 rounded bg-white border border-slate-300 font-bold hover:bg-slate-200 cursor-pointer"
                              title="Giảm 1 dòng làm bài"
                            >
                              -
                            </button>
                            <span className="font-bold text-slate-900 px-1">{writingLines} dòng</span>
                            <button
                              type="button"
                              onClick={() => adjustEssayQuestionLines(q, idx, writingLines + 1)}
                              className="w-4 h-4 rounded bg-white border border-slate-300 font-bold hover:bg-slate-200 cursor-pointer"
                              title="Thêm 1 dòng làm bài"
                            >
                              +
                            </button>
                          </div>
                        )}
                      </div>
                      {q.imageUrl && (
                        <div className="py-1">
                          <img
                            src={q.imageUrl}
                            alt="Hình minh họa"
                            className="max-h-48 max-w-sm border p-1 rounded"
                          />
                        </div>
                      )}
                      {essaySpaceConfig.showGuides !== false ? (
                        <div className="space-y-1 pt-0.5 leading-[1.3]">
                          {Array.from({ length: writingLines }).map((_, lineIdx) => (
                            <div
                              key={lineIdx}
                              className="h-5 border-b border-dotted border-slate-500 w-full"
                            />
                          ))}
                        </div>
                      ) : (
                        <div
                          className="border-b border-dashed border-slate-300 text-xs text-slate-400 italic"
                          style={{ minHeight: `${writingLines * 22}px` }}
                        >
                          Không gian làm bài ({writingLines} dòng)...
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="text-center text-xs font-bold pt-4 border-t border-slate-300 text-slate-600 break-inside-avoid">
            ---------- HẾT (Mã đề {code}) ----------
          </div>

          {embedRegularSheet && sheetPosition === 'bottom' && (
            <RegularAnswerSheet
              exam={exam}
              questions={questions}
              examCode={code}
              schoolName={schoolName}
              examHeaderTitle={examHeaderTitle}
              fontFamily={fontFamily}
              columnCount={regularSheetCols}
              position="bottom"
              includeEssayArea={includeEssayOnRegular}
              essaySpaceConfig={essaySpaceConfig}
              compact
              isForPrint={isForPrint}
            />
          )}
        </div>
      </div>
    );
  };

  const renderAnswersPaper = (code: string, isForPrint = false) => {
    const { p1, p2, p3, p4 } = getQuestionsForExamCode(exam, questions, code);

    return (
      <div
        className={
          isForPrint
            ? `exam-print-doc-page bg-white text-slate-950 ${docFontClass} leading-normal space-y-4`
            : `bg-white p-6 sm:p-10 shadow-lg text-slate-950 ${docFontClass} leading-normal space-y-5`
        }
      >
        <div className="border-b-2 border-slate-900 pb-3">
          <div className="grid grid-cols-2 gap-4 text-center">
            <div className="space-y-0.5">
              <p className="font-bold text-xs uppercase tracking-wider">{schoolName}</p>
              <p className="font-bold text-xs uppercase tracking-wide">
                TỔ CHUYÊN MÔN: {exam.subjectName?.toUpperCase()}
              </p>
            </div>
            <div className="space-y-0.5 border-l border-slate-300 pl-4">
              <p className="font-black text-sm uppercase tracking-wider">{examHeaderTitle}</p>
              <p className="font-bold text-xs uppercase text-slate-800">
                MÔN: {exam.subjectName} – KHỐI {exam.grade}
              </p>
            </div>
          </div>
          <div className="mt-3 p-2 bg-emerald-50 border border-emerald-300 text-center text-xs font-bold text-emerald-900 rounded">
            ĐÁP ÁN CHÍNH THỨC VÀ BIỂU ĐIỂM CHI TIẾT – MÃ ĐỀ: {code}
          </div>
        </div>

        <div className="space-y-6 text-[13px] leading-relaxed">
          {p1.length > 0 && (
            <div className="space-y-2 break-inside-avoid">
              <h4 className="font-bold text-xs uppercase bg-slate-100 p-1.5 border-l-4 border-slate-900">
                BẢNG ĐÁP ÁN PHẦN I (TRẮC NGHIỆM 4 LỰA CHỌN)
              </h4>
              <div className="grid grid-cols-5 sm:grid-cols-10 border border-slate-900 text-center divide-x divide-y divide-slate-900 text-xs font-bold">
                {p1.map((q, idx) => (
                  <div key={`${code}-ak1-${q.id}`} className="p-1.5">
                    <div className="text-slate-500 text-[10px]">C{idx + 1}</div>
                    <div className={`text-sm font-black ${q.correctOption ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {q.correctOption || '---'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {p2.length > 0 && (
            <div className="space-y-2 break-inside-avoid">
              <h4 className="font-bold text-xs uppercase bg-slate-100 p-1.5 border-l-4 border-slate-900">
                BẢNG ĐÁP ÁN PHẦN II (ĐÚNG / SAI 4 Ý a, b, c, d)
              </h4>
              <div className="border border-slate-900 overflow-hidden text-xs">
                <table className="w-full text-center divide-y divide-slate-900">
                  <thead className="bg-slate-100 font-bold">
                    <tr className="divide-x divide-slate-900">
                      <th className="p-2">Câu hỏi</th>
                      <th className="p-2">Ý a)</th>
                      <th className="p-2">Ý b)</th>
                      <th className="p-2">Ý c)</th>
                      <th className="p-2">Ý d)</th>
                      <th className="p-2">Biểu điểm chuẩn</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900 font-semibold">
                    {p2.map((q, idx) => {
                      const subMap = (q.subQuestions || []).reduce((acc, sub) => {
                        acc[sub.key] = sub.correct;
                        return acc;
                      }, {} as Record<string, boolean>);

                      return (
                        <tr key={`${code}-ak2-${q.id}`} className="divide-x divide-slate-900">
                          <td className="p-2 font-bold bg-slate-50">Câu {idx + 1}</td>
                          <td className="p-2">{subMap['a'] ? 'ĐÚNG' : 'SAI'}</td>
                          <td className="p-2">{subMap['b'] ? 'ĐÚNG' : 'SAI'}</td>
                          <td className="p-2">{subMap['c'] ? 'ĐÚNG' : 'SAI'}</td>
                          <td className="p-2">{subMap['d'] ? 'ĐÚNG' : 'SAI'}</td>
                          <td className="p-2 text-[11px] text-slate-600 font-normal">
                            Mỗi ý đúng: 0.25đ (1 ý: 0.25đ • 2 ý: 0.50đ • 3 ý: 0.75đ • 4 ý: 1.00đ)
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {p3.length > 0 && (
            <div className="space-y-2 break-inside-avoid">
              <h4 className="font-bold text-xs uppercase bg-slate-100 p-1.5 border-l-4 border-slate-900">
                ĐÁP ÁN PHẦN III (TRẢ LỜI NGẮN)
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                {p3.map((q, idx) => (
                  <div key={`${code}-ak3-${q.id}`} className="p-2 border border-slate-300 rounded bg-slate-50">
                    <span className="font-bold text-slate-800">Câu {idx + 1}: </span>
                    <strong className="text-emerald-700">
                      {(q.acceptableAnswers || [q.correctOption || q.sampleAnswer || '']).filter(Boolean).join(' hoặc ') || '---'}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}

          {p4.length > 0 && (
            <div className="space-y-3 pt-2">
              <h4 className="font-bold text-xs uppercase bg-slate-100 p-1.5 border-l-4 border-slate-900">
                HƯỚNG DẪN CHẤM VÀ THANG ĐIỂM CHI TIẾT {p3.length > 0 ? 'PHẦN IV' : 'PHẦN III'} (TỰ LUẬN)
              </h4>
              <div className="space-y-4">
                {p4.map((q, idx) => (
                  <div
                    key={`${code}-ak4-${q.id}`}
                    className="p-3 border border-slate-300 rounded-lg space-y-2 bg-white break-inside-avoid text-xs"
                  >
                    <div className="flex items-center justify-between border-b pb-1 font-bold">
                      <span>Câu {idx + 1}</span>
                      <span className="text-indigo-700">Điểm tối đa: {q.points || 2.5} điểm</span>
                    </div>
                    <div>
                      <span className="font-bold text-slate-700">Nội dung câu hỏi:</span>
                      <div className="p-2 bg-slate-50 rounded mt-0.5">
                        <MathRenderer content={q.prompt} />
                      </div>
                    </div>
                    {q.sampleAnswer && (
                      <div>
                        <span className="font-bold text-emerald-800">Đáp án mẫu / Các bước giải:</span>
                        <div className="p-2 bg-emerald-50/50 border border-emerald-200 rounded mt-0.5 whitespace-pre-line font-mono text-[11px]">
                          {q.sampleAnswer}
                        </div>
                      </div>
                    )}
                    {q.rubric && (
                      <div>
                        <span className="font-bold text-slate-700">Biểu điểm chi tiết từng ý:</span>
                        <div className="p-2 bg-slate-50 rounded mt-0.5 text-[11px] text-slate-700">
                          {q.rubric}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-slate-300 text-right text-xs italic">
            Người lập hướng dẫn chấm: <strong>{teacherName}</strong>
          </div>
        </div>
      </div>
    );
  };

  const renderOmrSheetBlock = (code: string, isForPrint = false) => {
    const isA5 = baseOmrTemplate.sheetLayout?.paperSize === 'A5';
    return (
      <div
        className={
          isForPrint
            ? 'omr-print-sheet-page bg-white'
            : `${isA5 ? 'max-w-[148mm]' : 'max-w-[210mm]'} mx-auto bg-white shadow-lg border border-slate-300`
        }
        style={{
          width: isA5 ? '148mm' : '210mm',
          height: isA5 ? '210mm' : '297mm',
          maxWidth: '100%',
        }}
      >
        <OMRSheetSvg
          template={baseOmrTemplate}
          prefill={{
            examCode: code,
            preFillExamCodeBubbles,
            durationMinutes: exam.durationMinutes,
            examSessionLabel: examHeaderTitle,
          }}
          forPrint={isForPrint}
        />
      </div>
    );
  };

  const renderPrintSequence = (isForPrint: boolean) => {
    if (printMode === 'omr_only') {
      return (
        <div key={`print-omr-only-${examCode}`}>
          {renderOmrSheetBlock(examCode, isForPrint)}
        </div>
      );
    }

    if (printMode === 'answers') {
      return (
        <div key={`print-answers-${examCode}`}>
          {renderAnswersPaper(examCode, isForPrint)}
        </div>
      );
    }

    if (printMode === 'exam' || printMode === 'exam_with_omr') {
      const embedRegular = sheetMode === 'regular';
      const attachOmr = sheetMode === 'omr_attached' || sheetMode === 'omr_separate';
      const omrFirst = attachOmr && sheetPosition === 'top';
      return (
        <div className={isForPrint ? '' : 'space-y-8'}>
          {omrFirst && (
            <>
              {!isForPrint && (
                <div className="flex items-center gap-3 text-xs font-bold text-emerald-800 uppercase tracking-wider">
                  <div className="h-px flex-1 bg-emerald-300" />
                  <span>
                    PHẦN A: Phiếu OMR tự động đặt đầu đề thi (Tỷ lệ 1:1 · Mã {examCode})
                  </span>
                  <div className="h-px flex-1 bg-emerald-300" />
                </div>
              )}
              <div className={isForPrint ? 'print-section-break' : ''}>
                {renderOmrSheetBlock(examCode, isForPrint)}
              </div>
            </>
          )}

          {!isForPrint && sheetMode === 'omr_separate' && (
            <div className="flex items-center gap-3 text-xs font-bold text-slate-700 uppercase tracking-wider">
              <div className="h-px flex-1 bg-slate-300" />
              <span>PHẦN B: Nội dung Đề thi chính thức (Mã đề {examCode})</span>
              <div className="h-px flex-1 bg-slate-300" />
            </div>
          )}

          <div className={isForPrint && attachOmr && !omrFirst ? 'print-section-break' : ''}>
            {renderExamPaper(examCode, isForPrint, embedRegular)}
          </div>

          {attachOmr && !omrFirst && (
            <>
              {!isForPrint && (
                <div className="flex items-center gap-3 text-xs font-bold text-emerald-800 uppercase tracking-wider">
                  <div className="h-px flex-1 bg-emerald-300" />
                  <span>
                    {sheetMode === 'omr_separate'
                      ? `Bộ 2: Phiếu OMR tự động tách bộ riêng (Tỷ lệ 1:1 · Mã ${examCode})`
                      : `Trang ngắt tự động — Phiếu OMR tự động tỷ lệ 1:1 (Mã ${examCode})`}
                  </span>
                  <div className="h-px flex-1 bg-emerald-300" />
                </div>
              )}
              <div>{renderOmrSheetBlock(examCode, isForPrint)}</div>
            </>
          )}

          {includeAnswerKeyAtEnd && (
            <>
              {!isForPrint && (
                <div className="flex items-center gap-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  <div className="h-px flex-1 bg-slate-300" />
                  <span>Đáp án &amp; Biểu điểm Mã đề {examCode}</span>
                  <div className="h-px flex-1 bg-slate-300" />
                </div>
              )}
              <div className={isForPrint ? 'print-section-break-before' : ''}>
                {renderAnswersPaper(examCode, isForPrint)}
              </div>
            </>
          )}
        </div>
      );
    }

    // printMode === 'bundle_codes'
    if (sheetMode === 'omr_separate') {
      const omrStack = activeCodes.map((code, idx) => (
        <React.Fragment key={`sep-omr-${code}`}>
          {!isForPrint && (
            <div className="text-[11px] font-bold text-emerald-700 uppercase">
              Phiếu OMR {idx + 1}/{activeCodes.length} — Mã đề {code}
            </div>
          )}
          <div className={isForPrint ? 'print-section-break' : ''}>
            {renderOmrSheetBlock(code, isForPrint)}
          </div>
        </React.Fragment>
      ));
      const examStack = activeCodes.map((code, idx) => (
        <React.Fragment key={`sep-exam-${code}`}>
          {!isForPrint && (
            <div className="text-[11px] font-bold text-slate-600 uppercase">
              Đề thi {idx + 1}/{activeCodes.length} — Mã đề {code}
            </div>
          )}
          <div className={isForPrint ? 'print-section-break' : ''}>
            {renderExamPaper(code, isForPrint, false)}
          </div>
        </React.Fragment>
      ));

      return (
        <div className={isForPrint ? '' : 'space-y-8'}>
          {sheetPosition === 'top' ? (
            <>
              {!isForPrint && (
                <div className="flex items-center gap-3 text-xs font-bold text-emerald-800 uppercase tracking-wider">
                  <div className="h-px flex-1 bg-emerald-300" />
                  <span>Bộ 1 (Phần A): Tập Phiếu OMR chuẩn 1:1 ({activeCodes.length} phiếu)</span>
                  <div className="h-px flex-1 bg-emerald-300" />
                </div>
              )}
              {omrStack}
              {!isForPrint && (
                <div className="flex items-center gap-3 text-xs font-bold text-indigo-800 uppercase tracking-wider pt-2">
                  <div className="h-px flex-1 bg-indigo-300" />
                  <span>Bộ 2 (Phần B): Tập Đề thi ({activeCodes.length} mã đề)</span>
                  <div className="h-px flex-1 bg-indigo-300" />
                </div>
              )}
              {examStack}
            </>
          ) : (
            <>
              {!isForPrint && (
                <div className="flex items-center gap-3 text-xs font-bold text-indigo-800 uppercase tracking-wider">
                  <div className="h-px flex-1 bg-indigo-300" />
                  <span>Bộ 1: Tập Đề thi ({activeCodes.length} mã đề)</span>
                  <div className="h-px flex-1 bg-indigo-300" />
                </div>
              )}
              {examStack}
              {!isForPrint && (
                <div className="flex items-center gap-3 text-xs font-bold text-emerald-800 uppercase tracking-wider pt-2">
                  <div className="h-px flex-1 bg-emerald-300" />
                  <span>Bộ 2: Tập Phiếu OMR chuẩn 1:1 ({activeCodes.length} phiếu)</span>
                  <div className="h-px flex-1 bg-emerald-300" />
                </div>
              )}
              {omrStack}
            </>
          )}

          {includeAnswerKeyAtEnd &&
            activeCodes.map((code) => (
              <div key={`bundle-key-${code}`} className={isForPrint ? 'print-section-break' : ''}>
                {renderAnswersPaper(code, isForPrint)}
              </div>
            ))}
        </div>
      );
    }

    return (
      <div className={isForPrint ? '' : 'space-y-8'}>
        {activeCodes.map((code, idx) => (
          <React.Fragment key={`bundle-${code}`}>
            {!isForPrint && (
              <div className="flex items-center gap-3 text-xs font-bold text-slate-700 uppercase tracking-wider">
                <div className="h-px flex-1 bg-slate-300" />
                <span>
                  Bộ tài liệu {idx + 1}/{activeCodes.length}: Đề thi Mã {code}
                  {sheetMode === 'regular'
                    ? sheetPosition === 'top'
                      ? ' (Phiếu thường đầu đề)'
                      : ' + Phiếu thường cuối đề'
                    : sheetMode === 'omr_attached'
                    ? sheetPosition === 'top'
                      ? ' (OMR 1:1 đầu đề → Nội dung)'
                      : ' + Phiếu OMR 1:1'
                    : ''}
                </span>
                <div className="h-px flex-1 bg-slate-300" />
              </div>
            )}
            {sheetMode === 'omr_attached' && sheetPosition === 'top' && (
              <div className={isForPrint ? 'print-section-break' : ''}>
                {renderOmrSheetBlock(code, isForPrint)}
              </div>
            )}
            <div className={isForPrint ? 'print-section-break' : ''}>
              {renderExamPaper(code, isForPrint, sheetMode === 'regular')}
            </div>
            {sheetMode === 'omr_attached' && sheetPosition === 'bottom' && (
              <div className={isForPrint ? 'print-section-break' : 'mt-6'}>
                {renderOmrSheetBlock(code, isForPrint)}
              </div>
            )}
          </React.Fragment>
        ))}
        {includeAnswerKeyAtEnd &&
          activeCodes.map((code) => (
            <div key={`bundle-key-${code}`} className={isForPrint ? 'print-section-break' : ''}>
              {renderAnswersPaper(code, isForPrint)}
            </div>
          ))}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto animate-in fade-in">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-6xl w-full max-h-[95vh] flex flex-col overflow-hidden animate-in zoom-in-95">
        {/* Top Control Bar */}
        <div className="p-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-sm sm:text-base">
                Trung tâm In Đề thi & Phiếu Trả Lời OMR
              </h3>
              <p className="text-[11px] text-slate-300">
                Đề: {exam.title} ({questions.length} câu)
              </p>
            </div>
          </div>

          {/* Unified Print Mode Tabs */}
          <div className="flex flex-wrap items-center gap-1 bg-slate-800 p-1 rounded-xl text-xs font-bold">
            {(
              [
                { id: 'exam', label: 'Đề thi & Phiếu trả lời', icon: FileText },
                { id: 'bundle_codes', label: 'Bộ nhiều Mã đề', icon: Shuffle },
                { id: 'omr_only', label: 'Chỉ in phiếu OMR (1:1)', icon: ClipboardCheck },
                { id: 'answers', label: 'Đáp án & Lời giải', icon: KeyRound },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active =
                printMode === tab.id || (tab.id === 'exam' && printMode === 'exam_with_omr');
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPrintMode(tab.id)}
                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                    active
                      ? tab.id === 'answers'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              <span>In trực tiếp</span>
            </button>
            <button
              type="button"
              disabled={exportBusy !== 'idle'}
              onClick={handleDownloadPdf}
              className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileDown className="w-4 h-4" />
              <span>Tải PDF</span>
            </button>
            <button
              type="button"
              disabled={exportBusy !== 'idle'}
              onClick={handleDownloadWord}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-4 h-4" />
              <span>Xuất Word (.docx)</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Customization Bar */}
        <div className="p-3 bg-slate-50 border-b border-slate-200 text-xs shrink-0 space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase">
                Tên trường / Đơn vị:
              </label>
              <input
                type="text"
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-medium"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase">
                Tiêu đề kỳ thi:
              </label>
              <input
                type="text"
                value={examHeaderTitle}
                onChange={(e) => setExamHeaderTitle(e.target.value)}
                className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-medium"
              />
            </div>
            {printMode !== 'bundle_codes' ? (
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase">
                  Mã đề thi (3 chữ số):
                </label>
                <input
                  type="text"
                  value={examCode}
                  onChange={(e) => setExamCode(e.target.value.replace(/\D/g, '').slice(0, 3))}
                  className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-bold font-mono"
                />
              </div>
            ) : (
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase">
                  Thêm mã đề bộ ghép:
                </label>
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={customCodeInput}
                    onChange={(e) => setCustomCodeInput(e.target.value.replace(/\D/g, '').slice(0, 3))}
                    placeholder="VD: 105"
                    className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomCode}
                    className="px-2.5 py-1 bg-slate-900 text-white rounded-lg font-semibold cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>
            )}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase">
                Giáo viên / Tổ chuyên môn:
              </label>
              <input
                type="text"
                value={teacherName}
                onChange={(e) => setTeacherName(e.target.value)}
                className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-medium"
              />
            </div>
          </div>

          {/* CHỌN HÌNH THỨC PHIẾU TRẢ LỜI (4 required options) */}
          {(printMode === 'exam' ||
            printMode === 'exam_with_omr' ||
            printMode === 'bundle_codes') && (
            <div className="pt-2 border-t border-slate-200/80 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800">
                  CHỌN HÌNH THỨC PHIẾU TRẢ LỜI
                </span>
                <span className="text-[11px] text-slate-500">
                  Đồng bộ 100% số câu, thứ tự và mã đề từ đề gốc
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {(
                  [
                    {
                      id: 'none' as const,
                      title: '1. Không kèm phiếu trả lời',
                      desc: 'Chỉ in nội dung đề thi chuẩn A4',
                    },
                    {
                      id: 'regular' as const,
                      title: '2. Kèm phiếu trả lời chấm AI (Đầu trang 1)',
                      desc: 'Khung 18.0 cm chuẩn Word/PDF với lưới A-D & Đúng/Sai gộp, chấm bằng AI & tiết kiệm giấy',
                    },
                    {
                      id: 'omr_attached' as const,
                      title: '3. Kèm phiếu OMR tự động',
                      desc: 'Đặt phiếu OMR chuẩn 1:1 cùng đề, quét Camera máy tính/điện thoại',
                    },
                    {
                      id: 'omr_separate' as const,
                      title: '4. In đề thi và phiếu OMR thành bộ riêng',
                      desc: 'Tách riêng xấp Đề thi và xấp Phiếu OMR chuẩn 1:1',
                    },
                  ] as const
                ).map((opt) => {
                  const selected = sheetMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSheetMode(opt.id)}
                      className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                        selected
                          ? opt.id === 'regular'
                            ? 'bg-amber-50 border-amber-500 text-amber-950 ring-1 ring-amber-500/30'
                            : opt.id === 'none'
                            ? 'bg-slate-900 border-slate-900 text-white'
                            : 'bg-emerald-50 border-emerald-600 text-emerald-950 ring-1 ring-emerald-500/30'
                          : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
                      }`}
                    >
                      <div className="font-bold text-xs leading-snug">{opt.title}</div>
                      <div
                        className={`text-[10px] mt-0.5 leading-snug ${
                          selected && opt.id === 'none' ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {opt.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-200/70">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500 font-medium">Font chữ Unicode:</span>
                {(['Arial', 'Times New Roman'] as const).map((fn) => (
                  <button
                    key={fn}
                    type="button"
                    onClick={() => setFontFamily(fn)}
                    className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                      fontFamily === fn
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-600'
                    }`}
                  >
                    {fn}
                  </button>
                ))}
              </div>

              {(printMode === 'exam' ||
                printMode === 'exam_with_omr' ||
                printMode === 'bundle_codes') &&
                sheetMode !== 'none' && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 font-medium">Vị trí phiếu:</span>
                    {(
                      [
                        { id: 'top' as const, label: 'Đầu đề (Phần A → B)' },
                        { id: 'bottom' as const, label: 'Cuối đề' },
                      ] as const
                    ).map((pos) => (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() => setSheetPosition(pos.id)}
                        className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                          sheetPosition === pos.id
                            ? 'bg-indigo-600 text-white'
                            : 'bg-white border border-slate-200 text-slate-600'
                        }`}
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>
                )}

              {(printMode === 'exam' ||
                printMode === 'exam_with_omr' ||
                printMode === 'bundle_codes') &&
                questions.some((q) => q.type === 'essay') && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 font-medium">Dòng tự luận:</span>
                    <button
                      type="button"
                      onClick={() =>
                        setEssaySpaceConfig((prev) => ({
                          ...prev,
                          mode: prev.mode === 'auto' ? 'fixed' : 'auto',
                        }))
                      }
                      className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                        essaySpaceConfig.mode === 'auto'
                          ? 'bg-slate-900 text-white'
                          : 'bg-amber-600 text-white'
                      }`}
                    >
                      {essaySpaceConfig.mode === 'auto' ? 'Tự động theo điểm' : `Cố định ${essaySpaceConfig.fixedLines} dòng`}
                    </button>
                    {essaySpaceConfig.mode === 'fixed' && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setEssaySpaceConfig((prev) => ({
                              ...prev,
                              fixedLines: Math.max(2, prev.fixedLines - 1),
                            }))
                          }
                          className="w-5 h-5 rounded bg-white border border-slate-200 font-bold cursor-pointer"
                        >
                          -
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEssaySpaceConfig((prev) => ({
                              ...prev,
                              fixedLines: Math.min(20, prev.fixedLines + 1),
                            }))
                          }
                          className="w-5 h-5 rounded bg-white border border-slate-200 font-bold cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>
                )}

              {(printMode === 'exam' ||
                printMode === 'exam_with_omr' ||
                printMode === 'bundle_codes') &&
                sheetMode === 'regular' && (
                  <>
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-500 font-medium">Số cột bảng P.I:</span>
                      {([2, 3] as RegularSheetColumns[]).map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => setRegularSheetCols(col)}
                          className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                            regularSheetCols === col
                              ? 'bg-amber-600 text-white'
                              : 'bg-white border border-slate-200 text-slate-600'
                          }`}
                        >
                          {col} cột
                        </button>
                      ))}
                    </div>

                    {questions.some((q) => q.type === 'essay') && sheetPosition === 'bottom' && (
                      <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={includeEssayOnRegular}
                          onChange={(e) => setIncludeEssayOnRegular(e.target.checked)}
                          className="accent-amber-600"
                        />
                        <span>Kèm vùng làm bài Tự luận</span>
                      </label>
                    )}

                    <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={includeAnswerKeyAtEnd}
                        onChange={(e) => setIncludeAnswerKeyAtEnd(e.target.checked)}
                        className="accent-indigo-600"
                      />
                      <span>Kèm Đáp án cuối bộ</span>
                    </label>

                    {sheetPosition === 'top' && (
                      <div className="w-full pt-1.5 border-t border-slate-200/70 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px]">
                        <span className="font-semibold text-slate-600">Tiêu đề trên cùng phiếu:</span>
                        <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-800">
                          <input
                            type="checkbox"
                            checked={aiSheetHeaderOpts.showExamTitle}
                            onChange={(e) =>
                              setAiSheetHeaderOpts((prev) => ({
                                ...prev,
                                showExamTitle: e.target.checked,
                              }))
                            }
                            className="accent-blue-600"
                          />
                          <span>Hiện tên đề thi</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-800">
                          <input
                            type="checkbox"
                            checked={aiSheetHeaderOpts.showSubject}
                            onChange={(e) =>
                              setAiSheetHeaderOpts((prev) => ({
                                ...prev,
                                showSubject: e.target.checked,
                              }))
                            }
                            className="accent-blue-600"
                          />
                          <span>Hiện môn</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-800">
                          <input
                            type="checkbox"
                            checked={aiSheetHeaderOpts.showGrade}
                            onChange={(e) =>
                              setAiSheetHeaderOpts((prev) => ({
                                ...prev,
                                showGrade: e.target.checked,
                              }))
                            }
                            className="accent-blue-600"
                          />
                          <span>Hiện khối</span>
                        </label>
                      </div>
                    )}
                  </>
                )}

              {(printMode === 'omr_only' ||
                ((printMode === 'exam' ||
                  printMode === 'exam_with_omr' ||
                  printMode === 'bundle_codes') &&
                  (sheetMode === 'omr_attached' || sheetMode === 'omr_separate'))) && (
                <>
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 font-medium">Mẫu phiếu OMR:</span>
                    <select
                      value={omrPresetChoice}
                      onChange={(e) =>
                        setOmrPresetChoice(
                          e.target.value as 'auto' | 'edutest_primary_thcs' | 'official_thpt_2026'
                        )
                      }
                      className="px-2 py-1 rounded-lg border border-slate-200 bg-white font-semibold text-slate-800"
                    >
                      <option value="auto">Tự động theo số câu của đề</option>
                      <option value="edutest_primary_thcs">EduTest Tiểu học &amp; THCS</option>
                      <option value="official_thpt_2026">Tham khảo THPT 2026 (BGD Đen-Đỏ)</option>
                    </select>
                  </div>

                  <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={preFillExamCodeBubbles}
                      onChange={(e) => setPreFillExamCodeBubbles(e.target.checked)}
                      className="accent-emerald-600"
                    />
                    <span>Tô sẵn Mã đề</span>
                  </label>

                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 font-medium">Khổ OMR (giữ nguyên 1:1):</span>
                    {(['A4', 'A5'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        disabled={omrPresetChoice === 'official_thpt_2026'}
                        onClick={() => setOmrPaperSize(sz)}
                        className={`px-2 py-0.5 rounded font-bold cursor-pointer disabled:opacity-50 ${
                          (omrPresetChoice === 'official_thpt_2026' ? 'A4' : omrPaperSize) === sz
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-600'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={omrSyncState === 'saving'}
                    onClick={handleSyncOmrTemplate}
                    className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer border transition-colors ${
                      omrSyncState === 'saved'
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-white border-emerald-300 text-emerald-800 hover:bg-emerald-50'
                    }`}
                    title="Lưu cấu hình và đáp án các mã đề để chấm tự động bằng camera máy tính/điện thoại"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>
                      {omrSyncState === 'saving'
                        ? 'Đang lưu...'
                        : omrSyncState === 'saved'
                        ? 'Đã đồng bộ OMR'
                        : 'Đồng bộ máy quét OMR'}
                    </span>
                  </button>

                  {printMode !== 'omr_only' && (
                    <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={includeAnswerKeyAtEnd}
                        onChange={(e) => setIncludeAnswerKeyAtEnd(e.target.checked)}
                        className="accent-indigo-600"
                      />
                      <span>Kèm Đáp án cuối bộ</span>
                    </label>
                  )}
                </>
              )}

              {(printMode === 'exam' && sheetMode === 'none') && (
                <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={includeAnswerKeyAtEnd}
                    onChange={(e) => setIncludeAnswerKeyAtEnd(e.target.checked)}
                    className="accent-indigo-600"
                  />
                  <span>Kèm Đáp án cuối bộ</span>
                </label>
              )}
            </div>

            {printMode === 'bundle_codes' && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500 font-medium">Mã đề đang chọn:</span>
                {bundleCodes.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => toggleBundleCode(c)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-600 text-white font-mono font-bold cursor-pointer hover:bg-indigo-700"
                    title="Bấm để bỏ mã đề này khỏi bộ in"
                  >
                    <Check className="w-3 h-3" />
                    <span>{c}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {exportBusy !== 'idle' && (
            <div className="px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 font-semibold flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-600" />
              <span>{exportStatus}</span>
            </div>
          )}
          {exportError && (
            <div className="px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
              {exportError}
            </div>
          )}
        </div>

        {/* Live Scrollable A4 Preview */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-slate-200/70">
          <div className="max-w-[210mm] mx-auto space-y-6">{renderPrintSequence(false)}</div>
        </div>
      </div>

      {/* Dedicated Portal for Crisp Multi-Page Exam + OMR Sheet Printing */}
      {isPrintPortalMounted &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <style>{`
              @media screen {
                #edutest-exam-print-portal { display: none !important; }
              }
              @media print {
                @page {
                  size: A4 portrait;
                  margin: 0;
                }
                html, body {
                  width: 210mm !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  background: #ffffff !important;
                  color: #000000 !important;
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
                body > *:not(#edutest-exam-print-portal) {
                  display: none !important;
                }
                #edutest-exam-print-portal {
                  display: block !important;
                  position: static !important;
                  width: 210mm !important;
                  margin: 0 !important;
                  padding: 0 !important;
                }
                .exam-print-doc-page {
                  padding: 15mm !important;
                  font-family: ${
                    fontFamily === 'Times New Roman'
                      ? "'Times New Roman', Times, serif"
                      : 'Arial, Helvetica, sans-serif'
                  } !important;
                  background: #ffffff !important;
                }
                .omr-print-sheet-page {
                  width: ${baseOmrTemplate.sheetLayout?.paperSize === 'A5' ? '148mm' : '210mm'} !important;
                  height: ${baseOmrTemplate.sheetLayout?.paperSize === 'A5' ? '210mm' : '297mm'} !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  overflow: hidden !important;
                  page-break-inside: avoid !important;
                  break-inside: avoid !important;
                }
                .print-section-break {
                  page-break-after: always !important;
                  break-after: page !important;
                }
                .print-section-break-before {
                  page-break-before: always !important;
                  break-before: page !important;
                }
                .exam-section-header {
                  break-after: avoid !important;
                  page-break-after: avoid !important;
                }
                .break-inside-avoid {
                  break-inside: avoid !important;
                  page-break-inside: avoid !important;
                }
              }
            `}</style>
            <div id="edutest-exam-print-portal">{renderPrintSequence(true)}</div>
          </>,
          document.body
        )}
    </div>
  );
};
