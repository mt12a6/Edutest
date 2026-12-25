import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Printer,
  KeyRound,
  FileSpreadsheet,
  Plus,
  Trash2,
  Eye,
  CheckCircle2,
  AlertTriangle,
  Download,
  RefreshCw,
  Save,
  X,
  Edit3,
  Layers,
  FileDown,
  Library,
  Building2,
  Copy,
  GitBranch,
  ClipboardEdit,
  QrCode,
  Cloud,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { useFullscreen } from '../../hooks/useFullscreen';
import { Exam, Question, SchoolClass } from '../../types';
import {
  OMRGradedRecord,
  OMRKeyVariant,
  OMROptionLetter,
  OMRShortAnswerDataType,
  OMRShortAnswerKey,
  OMRShortAnswerScoringMode,
  OMRSubKey,
  OMRTemplateConfig,
  OMRTrueFalseValue
} from '../../types/omr';
import {
  buildVariantKeyFromExam,
  computeOMRScoreBreakdown,
  createDefaultOMRTemplate,
  ensureVariantKeysCoverCounts,
  findMatchingExamCodeVariant,
  resolveCanonicalOptionLetter
} from '../../utils/omrSheetSpec';
import {
  cloneTemplateAsCustom,
  createNewTemplateVersion
} from '../../utils/omrTemplateLibrary';
import {
  deleteOMRGradedResult,
  getOMRResults,
  getOMRSheetImage,
  getOMRTemplates,
  saveOMRGradedResult,
  saveOMRTemplate,
  syncAllOMRDataFromCloud
} from '../../services/omrService';
import { getExamQuestions } from '../../services/db';
import { useAuth } from '../../context/AuthContext';
import { OMRLiveScanner } from './OMRLiveScanner';
import { OMRSheetPrintStudio } from './OMRSheetPrintStudio';
import { OMRBatchGrader } from './OMRBatchGrader';
import { OMRManualSheetGrader } from './OMRManualSheetGrader';
import { MauDeTrangOMRStudio } from './MauDeTrangOMRStudio';
import { OMRTemplateLibraryModal } from './OMRTemplateLibraryModal';
import { SchoolSettingsModal } from '../common/SchoolSettingsModal';
import { mapGradeStatusToSemantic, OMR_COLOR_TOKENS } from '../../utils/omrGradingUIUtils';
import { getPart1ColumnLayout } from '../../utils/omrSheetSpec';
import { OMRColorLegendBar } from './OMRVerificationPanel';
import {
  exportOMRMultiClassWorkbook,
  exportOMRSingleClassExcel,
  exportOMRStudentDetailsExcel
} from '../../utils/omrExportUtils';
import { exportBatchResultsReportPdf } from '../../utils/omrSheetExportUtils';

interface OMRModuleManagerProps {
  exams: Exam[];
  classes: SchoolClass[];
  initialExam?: Exam | null;
  initialSubTab?: 'scan' | 'batch' | 'manual' | 'maudetrang' | 'print' | 'keys' | 'results';
  onGradedSuccess?: () => void;
}

export const OMRModuleManager: React.FC<OMRModuleManagerProps> = ({
  exams,
  classes,
  initialExam = null,
  initialSubTab = 'scan',
  onGradedSuccess,
}) => {
  const { profile, user } = useAuth();
  const graderName = profile?.displayName || user?.displayName || 'Giáo viên';
  const { isFullscreen, isPseudoFullscreen, toggleFullscreen } = useFullscreen();

  const [activeSubTab, setActiveSubTab] = useState<'scan' | 'batch' | 'manual' | 'maudetrang' | 'print' | 'keys' | 'results'>(initialSubTab);
  const [templates, setTemplates] = useState<OMRTemplateConfig[]>([]);
  const [activeTemplate, setActiveTemplate] = useState<OMRTemplateConfig | null>(null);
  const [linkedQuestions, setLinkedQuestions] = useState<Question[]>([]);
  const [results, setResults] = useState<OMRGradedRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Answer Key Editor State
  const [editingCode, setEditingCode] = useState<string>('101');
  const [newCodeInput, setNewCodeInput] = useState<string>('');
  const [quickPasteString, setQuickPasteString] = useState<string>('');

  // Results Filter & Image Inspection Modal
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [reviewOnlyFilter, setReviewOnlyFilter] = useState<boolean>(false);
  const [inspectingRecord, setInspectingRecord] = useState<OMRGradedRecord | null>(null);
  const [inspectingImageUrl, setInspectingImageUrl] = useState<string | null>(null);
  const [inspectingLoading, setInspectingLoading] = useState<boolean>(false);
  const [editEssayScore, setEditEssayScore] = useState<number>(0);
  const [editShortEdits, setEditShortEdits] = useState<Record<number, string>>({});
  const [showLibraryModal, setShowLibraryModal] = useState<boolean>(false);
  const [showSchoolSettingsModal, setShowSchoolSettingsModal] = useState<boolean>(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [cloudSyncOk, setCloudSyncOk] = useState<boolean | null>(null);

  // Initial Load
  useEffect(() => {
    let mounted = true;
    const init = async () => {
      setLoading(true);
      try {
        const storedTemplates = await getOMRTemplates();
        let targetTpl: OMRTemplateConfig | null = null;

        if (initialExam) {
          const foundForExam = storedTemplates.find(
            (t) => t.linkedExamId === initialExam.id || t.id === `omr_tpl_${initialExam.id}`
          );
          const qList = await getExamQuestions(initialExam.id).catch(() => []);
          if (mounted) setLinkedQuestions(qList);
          if (foundForExam) {
            targetTpl = foundForExam;
          } else {
            targetTpl = createDefaultOMRTemplate(initialExam, qList);
            await saveOMRTemplate(targetTpl);
            storedTemplates.unshift(targetTpl);
          }
        } else if (storedTemplates.length > 0) {
          targetTpl = storedTemplates[0];
          if (targetTpl.linkedExamId) {
            const qList = await getExamQuestions(targetTpl.linkedExamId).catch(() => []);
            if (mounted) setLinkedQuestions(qList);
          }
        } else {
          const firstVisibleExam = exams.find((e) => !e.isHidden) || null;
          targetTpl = createDefaultOMRTemplate(firstVisibleExam, []);
          await saveOMRTemplate(targetTpl);
          storedTemplates.push(targetTpl);
        }

        const loadedResults = await getOMRResults(targetTpl.id);

        if (mounted) {
          setTemplates(storedTemplates);
          setActiveTemplate(targetTpl);
          setEditingCode(targetTpl.examCodes[0]?.code || '101');
          setResults(loadedResults);
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };
    init();
    return () => {
      mounted = false;
    };
  }, [initialExam?.id]);

  useEffect(() => {
    setActiveSubTab(initialSubTab);
  }, [initialSubTab]);

  const handleSyncCloud = async (silent = false) => {
    if (isSyncingCloud) return;
    setIsSyncingCloud(true);
    try {
      const targetId = activeTemplate?.id;
      const res = await syncAllOMRDataFromCloud(targetId);
      setTemplates(res.templates);
      if (targetId) {
        const refreshedTpl = res.templates.find((t) => t.id === targetId);
        if (refreshedTpl) setActiveTemplate(refreshedTpl);
      }
      setResults(res.results);
      setCloudSyncOk(res.synced);
      setLastSyncedAt(
        new Date(res.syncedAt).toLocaleTimeString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
        })
      );
      if (!silent) {
        setStatusMessage(
          res.synced
            ? `Đã đồng bộ thành công ${res.templates.length} mẫu phiếu và ${res.results.length} bài đã chấm giữa điện thoại & máy tính.`
            : 'Chưa kết nối được máy chủ đám mây — dữ liệu đang lưu an toàn trên thiết bị.'
        );
      }
    } finally {
      setIsSyncingCloud(false);
    }
  };

  useEffect(() => {
    if (!activeTemplate?.id) return;
    const onOnline = () => {
      handleSyncCloud(true);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        handleSyncCloud(true);
      }
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [activeTemplate?.id]);

  const handleSelectTemplate = async (tplId: string) => {
    const found = templates.find((t) => t.id === tplId);
    if (!found) return;
    setActiveTemplate(found);
    setEditingCode(found.examCodes[0]?.code || '101');
    if (found.linkedExamId) {
      const qList = await getExamQuestions(found.linkedExamId).catch(() => []);
      setLinkedQuestions(qList);
    } else {
      setLinkedQuestions([]);
    }
    const rList = await getOMRResults(found.id);
    setResults(rList);
  };

  const handleLinkExam = async (examId: string) => {
    if (!examId) {
      if (!activeTemplate) return;
      const unlinked: OMRTemplateConfig = { ...activeTemplate, linkedExamId: undefined };
      await handlePersistTemplate(unlinked);
      setLinkedQuestions([]);
      return;
    }
    const exam = exams.find((e) => e.id === examId);
    if (!exam) return;
    const qList = await getExamQuestions(exam.id).catch(() => []);
    setLinkedQuestions(qList);
    const created = createDefaultOMRTemplate(exam, qList);
    await handlePersistTemplate(created);
    setTemplates((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
    setEditingCode(created.examCodes[0]?.code || '101');
    const rList = await getOMRResults(created.id);
    setResults(rList);
    setStatusMessage(`Đã đồng bộ cấu trúc & đáp án mã đề từ "${exam.title}".`);
  };

  const handleResyncLinkedExam = async () => {
    const linkedId = activeTemplate?.linkedExamId || initialExam?.id;
    if (!linkedId) return;
    await handleLinkExam(linkedId);
  };

  const handleCreateStandaloneTemplate = async () => {
    const fresh = createDefaultOMRTemplate(null, []);
    await saveOMRTemplate(fresh);
    setTemplates((prev) => [fresh, ...prev]);
    setActiveTemplate(fresh);
    setLinkedQuestions([]);
    setEditingCode(fresh.examCodes[0]?.code || '101');
    setResults([]);
    setActiveSubTab('print');
  };

  const handlePersistTemplate = async (next: OMRTemplateConfig) => {
    const normalized = ensureVariantKeysCoverCounts(next);
    setActiveTemplate(normalized);
    const saved = await saveOMRTemplate(normalized);
    setTemplates((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)]);
  };

  const handleSaveConfigExplicit = async (next: OMRTemplateConfig) => {
    const normalized = ensureVariantKeysCoverCounts({
      ...next,
      updatedAt: new Date().toISOString(),
    });
    setActiveTemplate(normalized);
    const saved = await saveOMRTemplate(normalized);
    setTemplates((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)]);
    setStatusMessage(
      `Đã lưu cấu hình chấm thi "${saved.title}" lên EduTest (Phần I: ${saved.part1Count} câu, P.II: ${saved.part2Count} câu, TL ngắn: ${saved.part3ShortCount || 0} câu${saved.includePart3Essay ? `, Tự luận: ${saved.part3MaxScore}đ - nhập sau` : ''}).`
    );
  };

  const handleSaveAsNewTemplate = async (
    tpl: OMRTemplateConfig,
    targetTab: 'print' | 'scan' | 'keys' = 'print'
  ) => {
    const normalized = ensureVariantKeysCoverCounts(tpl);
    const saved = await saveOMRTemplate(normalized);
    setTemplates((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)]);
    setActiveTemplate(saved);
    setLinkedQuestions([]);
    setEditingCode(saved.examCodes[0]?.code || '101');
    setResults([]);
    setActiveSubTab(targetTab);
    setStatusMessage(`Đã tạo và chọn mẫu phiếu "${saved.title}".`);
  };

  const handleDuplicateActiveTemplate = async () => {
    if (!activeTemplate) return;
    const cloned = cloneTemplateAsCustom(activeTemplate);
    await handleSaveAsNewTemplate(cloned, 'print');
  };

  const handleCreateNewVersionOfActive = async () => {
    if (!activeTemplate) return;
    const nextVer = createNewTemplateVersion(activeTemplate);
    await handleSaveAsNewTemplate(nextVer, 'print');
  };

  const handleSaveScanResult = async (
    record: OMRGradedRecord,
    sheetImage: { dataUrl: string; width: number; height: number } | null
  ) => {
    const targetExam =
      exams.find((e) => e.id === (record.examId || activeTemplate?.linkedExamId)) ||
      initialExam ||
      null;
    const { result } = await saveOMRGradedResult(record, sheetImage, linkedQuestions, targetExam);
    setResults((prev) => [result, ...prev.filter((r) => r.id !== result.id)]);
    if (onGradedSuccess) onGradedSuccess();
  };

  const handleInspectRecord = async (record: OMRGradedRecord) => {
    setInspectingRecord(record);
    setEditEssayScore(record.part3EssayScore);
    const shortMap: Record<number, string> = {};
    (record.part3ShortResults || []).forEach((sr) => {
      shortMap[sr.questionNumber] = sr.enteredAnswer || '';
    });
    setEditShortEdits(shortMap);
    setInspectingImageUrl(null);
    if (record.hasImage) {
      setInspectingLoading(true);
      const img = await getOMRSheetImage(record.id);
      setInspectingImageUrl(img?.imageDataUrl || null);
      setInspectingLoading(false);
    }
  };

  const handleUpdateInspectedRecord = async () => {
    if (!inspectingRecord || !activeTemplate) return;
    const p1Ans: Record<number, OMROptionLetter | null> = {};
    inspectingRecord.part1Results.forEach((r) => {
      p1Ans[r.questionNumber] = r.selectedOption;
    });
    const p2Ans: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>> = {};
    inspectingRecord.part2Results.forEach((b) => {
      p2Ans[b.questionNumber] = {
        a: b.items.a.selectedValue,
        b: b.items.b.selectedValue,
        c: b.items.c.selectedValue,
        d: b.items.d.selectedValue,
      };
    });

    const recalc = computeOMRScoreBreakdown({
      template: activeTemplate,
      examCode: inspectingRecord.examCode,
      part1Answers: p1Ans,
      part2Answers: p2Ans,
      part3ShortAnswers: editShortEdits,
      part3EssayScore: editEssayScore,
    });

    const updated: OMRGradedRecord = {
      ...inspectingRecord,
      part1Results: recalc.part1Results,
      part2Results: recalc.part2Results,
      part3ShortResults: recalc.part3ShortResults,
      part1Score: recalc.part1Score,
      part2Score: recalc.part2Score,
      part3ShortScore: recalc.part3ShortScore,
      part3ShortMax: recalc.part3ShortMax,
      part3EssayScore: recalc.part3EssayScore,
      totalScore: recalc.totalScore,
      correctCount: recalc.correctCount,
      wrongCount: recalc.wrongCount,
      blankCount: recalc.blankCount,
      multipleCount: recalc.multipleCount,
      ambiguousCount: recalc.ambiguousCount,
      needsReview: false,
    };

    const targetExam =
      exams.find((e) => e.id === (updated.examId || activeTemplate?.linkedExamId)) ||
      initialExam ||
      null;
    await saveOMRGradedResult(updated, null, linkedQuestions, targetExam);
    setResults((prev) => [updated, ...prev.filter((r) => r.id !== updated.id)]);
    setInspectingRecord(null);
    if (onGradedSuccess) onGradedSuccess();
  };

  const handleDeleteRecord = async (id: string) => {
    await deleteOMRGradedResult(id);
    setResults((prev) => prev.filter((r) => r.id !== id));
  };

  // Multi-code Key Helpers
  const activeVariant: OMRKeyVariant | undefined = useMemo(
    () => activeTemplate?.examCodes.find((v) => v.code === editingCode) || activeTemplate?.examCodes[0],
    [activeTemplate, editingCode]
  );

  const code101MismatchInfo = useMemo(() => {
    if (!activeTemplate?.linkedExamId || linkedQuestions.length === 0) return null;
    const linkedEx = exams.find((e) => e.id === activeTemplate.linkedExamId);
    if (!linkedEx) return null;
    const saved101 = findMatchingExamCodeVariant(activeTemplate.examCodes, '101');
    if (!saved101) return null;
    const expected101 = buildVariantKeyFromExam(linkedEx, linkedQuestions, '101');
    const maxQ = Math.min(activeTemplate.part1Count, Object.keys(expected101.part1Keys).length);
    if (maxQ === 0) return null;
    const diffQuestions: number[] = [];
    for (let q = 1; q <= maxQ; q++) {
      const savedOpt = resolveCanonicalOptionLetter(saved101.part1Keys?.[q]);
      const expectedOpt = resolveCanonicalOptionLetter(expected101.part1Keys?.[q]);
      if (savedOpt !== expectedOpt) {
        diffQuestions.push(q);
      }
    }
    if (diffQuestions.length === 0) return null;
    return {
      code: saved101.code,
      diffCount: diffQuestions.length,
      totalChecked: maxQ,
      previewDiffs: diffQuestions.slice(0, 6),
    };
  }, [activeTemplate, linkedQuestions, exams]);

  const handleAddExamCode = async () => {
    if (!activeTemplate) return;
    const clean = newCodeInput.trim().replace(/\D/g, '').slice(0, 3);
    const codeToAdd =
      clean.length === 3
        ? clean
        : String(101 + activeTemplate.examCodes.length).padStart(3, '0');
    if (activeTemplate.examCodes.some((v) => v.code === codeToAdd)) {
      setEditingCode(codeToAdd);
      setNewCodeInput('');
      return;
    }

    let newVariant: OMRKeyVariant;
    if (activeTemplate.linkedExamId && linkedQuestions.length > 0) {
      const ex = exams.find((e) => e.id === activeTemplate.linkedExamId);
      newVariant = ex
        ? buildVariantKeyFromExam(ex, linkedQuestions, codeToAdd)
        : { code: codeToAdd, part1Keys: { ...(activeVariant?.part1Keys || {}) }, part2Keys: { ...(activeVariant?.part2Keys || {}) } };
    } else {
      newVariant = {
        code: codeToAdd,
        part1Keys: { ...(activeVariant?.part1Keys || {}) },
        part2Keys: { ...(activeVariant?.part2Keys || {}) },
      };
    }

    const updated: OMRTemplateConfig = {
      ...activeTemplate,
      examCodes: [...activeTemplate.examCodes, newVariant],
    };
    await handlePersistTemplate(updated);
    setEditingCode(codeToAdd);
    setNewCodeInput('');
  };

  const handleApplyQuickPaste = async () => {
    if (!activeTemplate || !activeVariant) return;
    const chars = quickPasteString.toUpperCase().replace(/[^ABCD]/g, '');
    if (!chars) return;
    const nextP1 = { ...activeVariant.part1Keys };
    for (let i = 0; i < Math.min(activeTemplate.part1Count, chars.length); i++) {
      nextP1[i + 1] = chars[i] as OMROptionLetter;
    }
    const updated: OMRTemplateConfig = {
      ...activeTemplate,
      examCodes: activeTemplate.examCodes.map((v) =>
        v.code === activeVariant.code ? { ...v, part1Keys: nextP1 } : v
      ),
    };
    await handlePersistTemplate(updated);
    setQuickPasteString('');
    setStatusMessage(`Đã cập nhật ${Math.min(activeTemplate.part1Count, chars.length)} đáp án Phần I cho Mã đề ${activeVariant.code}.`);
  };

  const uniqueClassesInResults = useMemo(
    () => Array.from(new Set(results.map((r) => r.className || 'Khác'))).sort((a, b) => a.localeCompare(b, 'vi')),
    [results]
  );

  const filteredResults = useMemo(
    () =>
      results.filter((r) => {
        if (classFilter !== 'ALL' && (r.className || 'Khác') !== classFilter) return false;
        if (reviewOnlyFilter && !r.needsReview) return false;
        return true;
      }),
    [results, classFilter, reviewOnlyFilter]
  );

  if (loading || !activeTemplate) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
        <RefreshCw className="w-7 h-7 text-emerald-600 animate-spin mx-auto" />
        <p className="text-sm font-semibold text-slate-600">Đang khởi tạo phân hệ Chấm Thi OMR...</p>
      </div>
    );
  }

  return (
    <div className={`space-y-5 ${isPseudoFullscreen ? 'fixed inset-0 z-[100] bg-slate-50 p-3 sm:p-5 overflow-y-auto' : isFullscreen ? 'bg-slate-50 p-3 sm:p-5 min-h-screen overflow-y-auto' : ''}`}>
      {/* Top Workspace Selector & Sub-Navigation */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4 shadow-2xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
              Tạo Phiếu &amp; Chấm Thi OMR Camera Trực Tiếp
            </h2>
            <p className="text-xs text-slate-500">
              Phiếu chuẩn A4 có dấu định vị · Quét trực tiếp trên iPhone Safari &amp; máy tính · Lưu ảnh gốc &amp; xuất Excel
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={activeTemplate.id}
              onChange={(e) => handleSelectTemplate(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 font-semibold text-slate-800 bg-white max-w-[230px]"
              aria-label="Chọn mẫu phiếu OMR"
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({t.part1Count} TN + {t.part2Count} Đ/S)
                </option>
              ))}
            </select>

            <select
              value={activeTemplate.linkedExamId || ''}
              onChange={(e) => handleLinkExam(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 font-medium text-slate-700 bg-slate-50 max-w-[220px]"
              aria-label="Liên kết đề thi EduTest"
            >
              <option value="">-- Tạo từ đề có sẵn --</option>
              {exams
                .filter((ex) => !ex.isHidden || ex.id === activeTemplate.linkedExamId)
                .map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    Đề: {ex.title}
                  </option>
                ))}
            </select>

            {(activeTemplate.linkedExamId || initialExam) && (
              <button
                type="button"
                onClick={handleResyncLinkedExam}
                className="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold flex items-center gap-1.5 cursor-pointer"
                title="Đồng bộ lại số câu hỏi và đáp án mới nhất từ đề thi gốc"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Đồng bộ từ đề</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowLibraryModal(true)}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
              title="Mở Thư viện 6 mẫu phiếu OMR chuẩn năm 2026 (gồm mẫu tham khảo BGD CV 1257)"
            >
              <Library className="w-3.5 h-3.5" />
              <span>Thư viện phiếu 2026</span>
            </button>

            <button
              type="button"
              onClick={handleDuplicateActiveTemplate}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold flex items-center gap-1.5 cursor-pointer"
              title="Nhân bản mẫu phiếu đang chọn thành bản tùy chỉnh mới"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Nhân bản</span>
            </button>

            <button
              type="button"
              onClick={handleCreateNewVersionOfActive}
              className="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold flex items-center gap-1.5 cursor-pointer"
              title="Tạo phiên bản mới để nâng cấp cấu trúc mà không mất kết quả chấm cũ"
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>Phiên bản mới</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSchoolSettingsModal(true)}
              className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-bold flex items-center gap-1.5 cursor-pointer"
              title="Cấu hình Tên trường mặc định & điểm mặc định theo loại câu hỏi"
            >
              <Building2 className="w-3.5 h-3.5 text-teal-600" />
              <span>Trường &amp; Điểm</span>
            </button>

            <button
              type="button"
              onClick={handleCreateStandaloneTemplate}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Mẫu mới</span>
            </button>

            <button
              type="button"
              disabled={isSyncingCloud}
              onClick={() => handleSyncCloud(false)}
              className={`px-3 py-2 rounded-xl border font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                cloudSyncOk === false
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-sky-50 hover:bg-sky-100 border-sky-200 text-sky-800'
              }`}
              title="Đồng bộ mẫu phiếu và điểm đã chấm giữa điện thoại và máy tính"
            >
              <Cloud className={`w-3.5 h-3.5 ${isSyncingCloud ? 'animate-pulse' : ''}`} />
              <span>
                {isSyncingCloud
                  ? 'Đang đồng bộ...'
                  : lastSyncedAt
                  ? `Đã đồng bộ (${lastSyncedAt})`
                  : 'Đồng bộ đám mây'}
              </span>
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              className={`px-3 py-2 rounded-xl border font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                isFullscreen
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'
              }`}
              title={isFullscreen ? 'Thoát chế độ toàn màn hình (Esc)' : 'Mở rộng khu vực chấm thi toàn màn hình'}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span>{isFullscreen ? 'Thu gọn' : 'Toàn màn hình'}</span>
            </button>
          </div>
        </div>

        {/* Clean Segmented Sub-Tab Controls — Horizontal scroll on mobile */}
        <div className="flex flex-nowrap sm:flex-wrap gap-1.5 p-1 bg-slate-100 rounded-xl overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveSubTab('scan')}
            className={`min-h-[40px] shrink-0 whitespace-nowrap sm:flex-none px-3.5 sm:px-4 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer transition-colors ${
              activeSubTab === 'scan'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Camera className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Chấm trực tiếp (Camera)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('batch')}
            className={`min-h-[40px] shrink-0 whitespace-nowrap sm:flex-none px-3.5 sm:px-4 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer transition-colors ${
              activeSubTab === 'batch'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-4 h-4 text-violet-400 shrink-0" />
            <span>Chấm thi hàng loạt</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('manual')}
            className={`min-h-[40px] shrink-0 whitespace-nowrap sm:flex-none px-3.5 sm:px-4 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer transition-colors ${
              activeSubTab === 'manual'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardEdit className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Chấm phiếu thường</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('maudetrang')}
            className={`min-h-[40px] shrink-0 whitespace-nowrap sm:flex-none px-3.5 sm:px-4 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer transition-colors ${
              activeSubTab === 'maudetrang'
                ? 'bg-teal-700 text-white shadow-2xs'
                : 'text-teal-800 bg-teal-50/70 hover:bg-teal-100'
            }`}
          >
            <QrCode className="w-4 h-4 text-teal-300 shrink-0" />
            <span>Mẫu gốc (mau de-trang)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('print')}
            className={`min-h-[40px] shrink-0 whitespace-nowrap sm:flex-none px-3.5 sm:px-4 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer transition-colors ${
              activeSubTab === 'print'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Printer className="w-4 h-4 text-sky-400 shrink-0" />
            <span>Tạo &amp; In phiếu A4</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('keys')}
            className={`min-h-[40px] shrink-0 whitespace-nowrap sm:flex-none px-3.5 sm:px-4 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer transition-colors ${
              activeSubTab === 'keys'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Đáp án &amp; Mã đề ({activeTemplate.examCodes.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('results')}
            className={`min-h-[40px] shrink-0 whitespace-nowrap sm:flex-none px-3.5 sm:px-4 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer transition-colors ${
              activeSubTab === 'results'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="tabular-nums">Kết quả &amp; Xuất Excel ({results.length})</span>
          </button>
        </div>

        {statusMessage && (
          <div className="p-2.5 px-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between">
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-emerald-700 font-bold cursor-pointer"
            >
              Đóng
            </button>
          </div>
        )}

        {code101MismatchInfo && (
          <div className="p-3 px-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Đáp án <strong>Mã {code101MismatchInfo.code}</strong> đang lưu trong mẫu OMR khác với đề gốc ở{' '}
                <strong>
                  {code101MismatchInfo.diffCount}/{code101MismatchInfo.totalChecked} câu Phần I
                </strong>{' '}
                (VD: câu {code101MismatchInfo.previewDiffs.join(', ')}). Hãy bấm{' '}
                <strong>Đồng bộ từ đề</strong> để cập nhật đúng đáp án trước khi chấm.
              </span>
            </div>
            <button
              type="button"
              onClick={handleResyncLinkedExam}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Đồng bộ từ đề</span>
            </button>
          </div>
        )}
      </div>

      {/* Tab 1: Live Camera OMR Scanner */}
      {activeSubTab === 'scan' && (
        <OMRLiveScanner
          template={activeTemplate}
          classes={classes}
          graderName={graderName}
          onSaveResult={handleSaveScanResult}
        />
      )}

      {/* Tab 2: Batch OMR Grading (Folder, Images, Multi-page PDF, Google Drive) */}
      {activeSubTab === 'batch' && (
        <OMRBatchGrader
          template={activeTemplate}
          classes={classes}
          graderName={graderName}
          existingResults={results}
          onSaveResult={handleSaveScanResult}
        />
      )}

      {/* Tab 2b: Manual Grading / Regular Sheet Entry */}
      {activeSubTab === 'manual' && (
        <OMRManualSheetGrader
          template={activeTemplate}
          classes={classes}
          graderName={graderName}
          onSaveResult={handleSaveScanResult}
        />
      )}

      {/* Tab 2c: Original PDF Template (mau de-trang.pdf) OMR & QR Studio */}
      {activeSubTab === 'maudetrang' && (
        <MauDeTrangOMRStudio
          template={activeTemplate}
          exams={exams}
          linkedQuestions={linkedQuestions}
          classes={classes}
          graderName={graderName}
          existingResults={results}
          onUpdateTemplate={handlePersistTemplate}
          onSaveResult={handleSaveScanResult}
        />
      )}

      {/* Tab 3: Printable A4 Sheet Studio */}
      {activeSubTab === 'print' && (
        <OMRSheetPrintStudio
          template={activeTemplate}
          onUpdateTemplate={handlePersistTemplate}
          onSaveConfig={handleSaveConfigExplicit}
          onCloneAsCustom={handleDuplicateActiveTemplate}
          onOpenLibrary={() => setShowLibraryModal(true)}
          classes={classes}
        />
      )}

      {/* Tab 3: Multi-Code Answer Key Editor */}
      {activeSubTab === 'keys' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Quản lý Đáp án theo Mã đề (3 chữ số)
              </h3>
              <p className="text-xs text-slate-500">
                Mỗi mã đề được chấm độc lập dựa trên đúng mã đề nhận diện từ phiếu học sinh.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={3}
                value={newCodeInput}
                onChange={(e) => setNewCodeInput(e.target.value.replace(/\D/g, ''))}
                placeholder="VD: 105"
                className="w-24 px-3 py-2 text-xs font-mono font-bold rounded-xl border border-slate-200"
              />
              <button
                type="button"
                onClick={handleAddExamCode}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm mã đề</span>
              </button>
            </div>
          </div>

          {/* Code Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            {activeTemplate.examCodes.map((v) => (
              <div key={v.code} className="flex items-center">
                <button
                  type="button"
                  onClick={() => setEditingCode(v.code)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-mono font-bold cursor-pointer transition-colors ${
                    editingCode === v.code
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Mã {v.code}
                </button>
              </div>
            ))}
          </div>

          {activeVariant && (
            <div className="space-y-5">
              {/* Quick Paste for Part I */}
              {activeTemplate.part1Count > 0 && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row gap-2 sm:items-center">
                  <span className="text-xs font-semibold text-slate-700 shrink-0">
                    Nhập nhanh chuỗi đáp án P.I:
                  </span>
                  <input
                    type="text"
                    value={quickPasteString}
                    onChange={(e) => setQuickPasteString(e.target.value)}
                    placeholder="Ví dụ: ABCDABCDABCD..."
                    className="flex-1 px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleApplyQuickPaste}
                    className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    Áp dụng nhanh
                  </button>
                </div>
              )}

              {/* Part I Key Grid */}
              {activeTemplate.part1Count > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                    Phần I: Trắc nghiệm ({activeTemplate.part1Count} câu) — Mã {activeVariant.code}
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2">
                    {Array.from({ length: activeTemplate.part1Count }, (_, idx) => {
                      const qNum = idx + 1;
                      const current = activeVariant.part1Keys[qNum];
                      return (
                        <div
                          key={`key-p1-${qNum}`}
                          className={`p-2 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                            current ? 'border-slate-200' : 'border-amber-300 bg-amber-50/60'
                          }`}
                        >
                          <span className="font-bold text-slate-700 tabular-nums" title={current ? undefined : 'Chưa có đáp án chuẩn'}>
                            C.{qNum}
                          </span>
                          <div className="flex gap-1">
                            {(['A', 'B', 'C', 'D'] as OMROptionLetter[]).map((opt) => (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => {
                                  const updated: OMRTemplateConfig = {
                                    ...activeTemplate,
                                    examCodes: activeTemplate.examCodes.map((v) =>
                                      v.code === activeVariant.code
                                        ? {
                                            ...v,
                                            part1Keys: { ...v.part1Keys, [qNum]: opt },
                                          }
                                        : v
                                    ),
                                  };
                                  handlePersistTemplate(updated);
                                }}
                                className={`w-6 h-6 rounded-md font-bold cursor-pointer ${
                                  current === opt
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                              >
                                {opt}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Part II Key Grid */}
              {activeTemplate.part2Count > 0 && (
                <div className="space-y-2 pt-3 border-t border-slate-100">
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                    Phần II: Đúng / Sai ({activeTemplate.part2Count} câu) — Mã {activeVariant.code}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {Array.from({ length: activeTemplate.part2Count }, (_, idx) => {
                      const qNum = idx + 1;
                      const qKey = activeVariant.part2Keys[qNum] || {
                        a: 'Đ',
                        b: 'Đ',
                        c: 'S',
                        d: 'S',
                      };
                      return (
                        <div
                          key={`key-p2-${qNum}`}
                          className="p-3 rounded-xl border border-slate-200 space-y-2 text-xs"
                        >
                          <div className="font-bold text-slate-900">Câu {qNum}</div>
                          <div className="grid grid-cols-4 gap-1.5">
                            {(['a', 'b', 'c', 'd'] as OMRSubKey[]).map((sk) => {
                              const val = qKey[sk] || 'Đ';
                              return (
                                <button
                                  key={sk}
                                  type="button"
                                  onClick={() => {
                                    const nextVal: OMRTrueFalseValue = val === 'Đ' ? 'S' : 'Đ';
                                    const updated: OMRTemplateConfig = {
                                      ...activeTemplate,
                                      examCodes: activeTemplate.examCodes.map((v) =>
                                        v.code === activeVariant.code
                                          ? {
                                              ...v,
                                              part2Keys: {
                                                ...v.part2Keys,
                                                [qNum]: { ...qKey, [sk]: nextVal },
                                              },
                                            }
                                          : v
                                      ),
                                    };
                                    handlePersistTemplate(updated);
                                  }}
                                  className={`py-1.5 rounded-lg font-bold cursor-pointer border ${
                                    val === 'Đ'
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                      : 'bg-rose-50 border-rose-300 text-rose-800'
                                  }`}
                                >
                                  {sk}: {val}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {/* Part III Short Answer Key Grid */}
              {(activeTemplate.part3ShortCount || 0) > 0 && (
                <div className="space-y-2 pt-3 border-t border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                      Phần III: Trả lời ngắn ({activeTemplate.part3ShortCount} câu) — Mã {activeVariant.code}
                    </h4>
                    <span className="text-[11px] text-slate-500">
                      Ngăn cách nhiều đáp án đúng bằng dấu chấm phẩy (;)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {Array.from({ length: activeTemplate.part3ShortCount || 0 }, (_, idx) => {
                      const qNum = idx + 1;
                      const shortKey: OMRShortAnswerKey = activeVariant.part3ShortKeys?.[qNum] || {
                        acceptableAnswers: [],
                        dataType: 'decimal',
                        scoringMode: 'acceptable_list',
                        maxChars: activeTemplate.sheetLayout?.shortBoxChars || 4,
                      };
                      const updateShortKey = (patch: Partial<OMRShortAnswerKey>) => {
                        const updated: OMRTemplateConfig = {
                          ...activeTemplate,
                          examCodes: activeTemplate.examCodes.map((v) =>
                            v.code === activeVariant.code
                              ? {
                                  ...v,
                                  part3ShortKeys: {
                                    ...(v.part3ShortKeys || {}),
                                    [qNum]: { ...shortKey, ...patch },
                                  },
                                }
                              : v
                          ),
                        };
                        handlePersistTemplate(updated);
                      };
                      return (
                        <div
                          key={`key-p3s-${qNum}`}
                          className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-900">Câu {qNum}</span>
                            <select
                              value={shortKey.scoringMode || 'acceptable_list'}
                              onChange={(e) =>
                                updateShortKey({
                                  scoringMode: e.target.value as OMRShortAnswerScoringMode,
                                })
                              }
                              className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold"
                            >
                              <option value="exact_key">Khớp chính xác</option>
                              <option value="acceptable_list">Nhiều đáp án tương đương</option>
                              <option value="numeric_tolerance">Sai số số học</option>
                              <option value="manual">GV chấm thủ công</option>
                            </select>
                          </div>

                          <input
                            type="text"
                            value={(shortKey.acceptableAnswers || []).join('; ')}
                            onChange={(e) =>
                              updateShortKey({
                                acceptableAnswers: e.target.value
                                  .split(/[;\n]/)
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              })
                            }
                            placeholder="VD: -2.5; -2,5; -5/2"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-mono font-bold text-slate-800"
                          />

                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <select
                              value={shortKey.dataType || 'decimal'}
                              onChange={(e) =>
                                updateShortKey({
                                  dataType: e.target.value as OMRShortAnswerDataType,
                                })
                              }
                              className="px-2 py-1 rounded-lg border border-slate-200 bg-white font-medium"
                            >
                              <option value="integer">Số nguyên</option>
                              <option value="negative">Số âm</option>
                              <option value="decimal">Số thập phân</option>
                              <option value="short_text">Từ / Ký hiệu</option>
                              <option value="pattern">Mẫu chuỗi</option>
                            </select>
                            {shortKey.scoringMode === 'numeric_tolerance' && (
                              <label className="flex items-center gap-1 font-medium text-slate-600">
                                <span>Sai số:</span>
                                <input
                                  type="number"
                                  step={0.01}
                                  min={0}
                                  value={shortKey.tolerance ?? 0.01}
                                  onChange={(e) =>
                                    updateShortKey({ tolerance: Math.max(0, Number(e.target.value) || 0) })
                                  }
                                  className="w-16 px-1.5 py-1 rounded border border-slate-200 bg-white text-right font-mono"
                                />
                              </label>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Graded Results Ledger + Image Inspection + Multi-Mode Excel Export */}
      {activeSubTab === 'results' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-2xs">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 font-semibold bg-white"
              >
                <option value="ALL">Tất cả các lớp ({results.length} bài)</option>
                {uniqueClassesInResults.map((cls) => (
                  <option key={cls} value={cls}>
                    Lớp {cls} ({results.filter((r) => (r.className || 'Khác') === cls).length})
                  </option>
                ))}
              </select>

              <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={reviewOnlyFilter}
                  onChange={(e) => setReviewOnlyFilter(e.target.checked)}
                  className="accent-amber-600"
                />
                <span>Chỉ xem phiếu cần rà soát</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={results.length === 0}
                onClick={() => exportOMRMultiClassWorkbook(results, activeTemplate)}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Xuất Excel Tổng hợp nhiều lớp</span>
              </button>

              {classFilter !== 'ALL' && (
                <button
                  type="button"
                  disabled={filteredResults.length === 0}
                  onClick={() => exportOMRSingleClassExcel(results, classFilter, activeTemplate)}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Xuất riêng Lớp {classFilter}</span>
                </button>
              )}

              <button
                type="button"
                disabled={filteredResults.length === 0}
                onClick={() => exportOMRStudentDetailsExcel(filteredResults, activeTemplate)}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Xuất chi tiết từng học sinh</span>
              </button>

              <button
                type="button"
                disabled={filteredResults.length === 0}
                onClick={() => exportBatchResultsReportPdf(filteredResults, activeTemplate)}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <FileDown className="w-4 h-4" />
                <span>Xuất báo cáo PDF</span>
              </button>
            </div>
          </div>

          {filteredResults.length === 0 ? (
            <div className="py-12 text-center text-slate-500 text-sm">
              Chưa có bài thi OMR nào phù hợp bộ lọc. Hãy chuyển sang tab Camera để quét phiếu!
            </div>
          ) : (
            <>
              {/* Mobile Card View (easy reading on phone without horizontal scrolling) */}
              <div className="md:hidden space-y-2.5">
                {filteredResults.map((r) => {
                  const tnScore = Number(
                    (r.part1Score + r.part2Score + (r.part3ShortScore || 0)).toFixed(2)
                  );
                  return (
                    <div
                      key={`mob-${r.id}`}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 text-sm leading-snug">
                            {r.studentName}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-slate-600">
                            <span className="font-mono font-bold text-slate-800">
                              SBD: {r.sbd || '---'}
                            </span>
                            <span>·</span>
                            <span>Lớp {r.className}</span>
                            <span>·</span>
                            <span className="font-mono font-bold text-indigo-700">
                              Mã {r.examCode}
                            </span>
                          </div>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <div className="text-base font-black text-emerald-700 leading-none">
                            {r.totalScore}
                            <span className="text-[11px] font-semibold text-slate-400">
                              /{r.maxScore}
                            </span>
                          </div>
                          <div className="text-[10px] font-semibold text-slate-500 mt-0.5">
                            TN: {tnScore}đ · TL: {r.part3EssayScore}đ
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70">
                        {r.needsReview ? (
                          <span className="inline-flex items-center gap-1 text-amber-800 font-bold text-[11px]">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                            <span>Cần kiểm tra</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold text-[11px]">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Đã xác nhận</span>
                          </span>
                        )}

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleInspectRecord(r)}
                            className="min-h-[34px] px-3 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Xem / Sửa</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRecord(r.id)}
                            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 cursor-pointer"
                            title="Xóa kết quả"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px]">
                    <th className="py-2.5 px-3">SBD</th>
                    <th className="py-2.5 px-3">Họ và tên</th>
                    <th className="py-2.5 px-3">Lớp</th>
                    <th className="py-2.5 px-3">Mã đề</th>
                    <th className="py-2.5 px-3 text-right">P.I</th>
                    <th className="py-2.5 px-3 text-right">P.II</th>
                    <th className="py-2.5 px-3 text-right">TL Ngắn</th>
                    <th className="py-2.5 px-3 text-right">Tự luận</th>
                    <th className="py-2.5 px-3 text-right">Tổng điểm</th>
                    <th className="py-2.5 px-3">Trạng thái</th>
                    <th className="py-2.5 px-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredResults.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-800 tabular-nums">
                        {r.sbd || '---'}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {r.studentName}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">{r.className}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-indigo-700">
                        {r.examCode}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{r.part1Score}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{r.part2Score}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{r.part3ShortScore || 0}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{r.part3EssayScore}</td>
                      <td className="py-2.5 px-3 text-right font-extrabold text-emerald-700 tabular-nums">
                        {r.totalScore} / {r.maxScore}
                      </td>
                      <td className="py-2.5 px-3">
                        {r.needsReview ? (
                          <span className="inline-flex items-center gap-1 text-amber-800 font-bold">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                            <span>Cần kiểm tra</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>
                              {r.gradingMode === 'manual_sheet'
                                ? 'Đã xác nhận · Phiếu thường'
                                : 'Đã xác nhận'}
                            </span>
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleInspectRecord(r)}
                            className="p-1.5 rounded-lg text-indigo-700 hover:bg-indigo-50 cursor-pointer"
                            title="Xem phiếu gốc & sửa điểm"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRecord(r.id)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Xóa kết quả"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Inspection & Essay Update Modal */}
      {inspectingRecord && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h4 className="font-bold text-sm">
                  Chi tiết bài thi OMR — {inspectingRecord.studentName} (Lớp {inspectingRecord.className})
                </h4>
                <p className="text-xs text-slate-300 tabular-nums">
                  SBD: {inspectingRecord.sbd || '---'} · Mã đề: {inspectingRecord.examCode} · Trắc nghiệm:{' '}
                  <strong className="text-emerald-300">
                    {(
                      inspectingRecord.part1Score +
                      inspectingRecord.part2Score +
                      (inspectingRecord.part3ShortScore || 0)
                    ).toFixed(2)}
                    đ
                  </strong>
                  {activeTemplate.includePart3Essay && (
                    <>
                      {' '}· Tự luận (nhập sau):{' '}
                      <strong className="text-amber-300">{editEssayScore.toFixed(2)}đ</strong>
                    </>
                  )}{' '}
                  · Tổng:{' '}
                  <strong className="text-white">
                    {(
                      inspectingRecord.part1Score +
                      inspectingRecord.part2Score +
                      (inspectingRecord.part3ShortScore || 0) +
                      (activeTemplate.includePart3Essay ? editEssayScore : 0)
                    ).toFixed(2)}
                    /{inspectingRecord.maxScore}đ
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectingRecord(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Saved Original Image */}
              <div className="space-y-2">
                <span className="text-xs font-bold text-slate-700 block">Ảnh phiếu gốc đã lưu</span>
                <div className="rounded-xl border border-slate-200 bg-slate-950 min-h-[320px] flex items-center justify-center overflow-hidden">
                  {inspectingLoading ? (
                    <RefreshCw className="w-6 h-6 text-white animate-spin" />
                  ) : inspectingImageUrl ? (
                    <img
                      src={inspectingImageUrl}
                      alt="Ảnh phiếu OMR gốc"
                      className="w-full h-auto max-h-[480px] object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-400 px-4 text-center">
                      Không có ảnh đính kèm cho lượt chấm này.
                    </span>
                  )}
                </div>
              </div>

              {/* Answers Breakdown + Essay Score Adjustment */}
              <div className="space-y-4 text-xs">
                <OMRColorLegendBar />

                {activeTemplate.includePart3Essay && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <span className="font-bold text-slate-800">
                      Cập nhật điểm Tự luận (Tối đa {activeTemplate.part3MaxScore}đ):
                    </span>
                    <input
                      type="number"
                      step={0.25}
                      min={0}
                      max={activeTemplate.part3MaxScore}
                      value={editEssayScore}
                      onChange={(e) => setEditEssayScore(Number(e.target.value) || 0)}
                      className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 font-bold text-right tabular-nums bg-white"
                    />
                  </div>
                )}

                <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
                  {inspectingRecord.part1Results.length > 0 && (() => {
                    const colLayout = getPart1ColumnLayout(activeTemplate);
                    const byQ = new Map(inspectingRecord.part1Results.map((r) => [r.questionNumber, r]));
                    return (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-800">
                            Chi tiết Phần I (chia đúng {colLayout.activeCols} cột như phiếu chấm):
                          </span>
                          <span className="text-[11px] font-bold text-emerald-700 tabular-nums">
                            {inspectingRecord.part1Score}đ
                          </span>
                        </div>
                        <div
                          className={`grid gap-2 ${
                            colLayout.activeCols >= 5
                              ? 'grid-cols-2 sm:grid-cols-5'
                              : colLayout.activeCols === 4
                              ? 'grid-cols-2 sm:grid-cols-4'
                              : 'grid-cols-2'
                          }`}
                        >
                          {colLayout.columns.map((col) => (
                            <div
                              key={`insp-col-${col.colIndex}`}
                              className="space-y-1.5 bg-slate-50/70 border border-slate-200 rounded-xl p-1.5"
                            >
                              <div className="text-[10px] font-bold text-slate-600 text-center pb-1 border-b border-slate-200">
                                Cột {col.colIndex + 1} (C{col.startQ}–{col.endQ})
                              </div>
                              {col.questionNumbers.map((qNum) => {
                                const item = byQ.get(qNum);
                                if (!item) return null;
                                const sem = mapGradeStatusToSemantic(item.status);
                                return (
                                  <div
                                    key={`insp-p1-${item.questionNumber}`}
                                    className={`p-1.5 rounded-lg border ${OMR_COLOR_TOKENS[sem].cardClass}`}
                                  >
                                    <div className="flex items-center justify-between font-bold text-[11px] tabular-nums">
                                      <span>C.{item.questionNumber}</span>
                                      <span className="text-[10px]">{OMR_COLOR_TOKENS[sem].shortLabel}</span>
                                    </div>
                                    <div className="text-[10px] font-semibold mt-0.5 flex items-center justify-between gap-1">
                                      <span>
                                        Quét: <strong>{item.selectedOption || (sem === 'needs_review' ? '?' : '—')}</strong>
                                      </span>
                                      {item.correctOption && (
                                        <span className="text-blue-700 font-bold">
                                          ĐA: {item.correctOption}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {inspectingRecord.part2Results.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                      <div className="font-bold text-slate-800">Chi tiết Phần II (Đúng / Sai — từng ý độc lập):</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {inspectingRecord.part2Results.map((blk) => (
                          <div
                            key={`insp-p2-${blk.questionNumber}`}
                            className="p-2 rounded-lg border border-slate-200 bg-slate-50 space-y-1"
                          >
                            <div className="flex justify-between font-bold text-[11px]">
                              <span>Câu {blk.questionNumber}</span>
                              <span className="text-emerald-700">{blk.earnedPoints}đ</span>
                            </div>
                            <div className="grid grid-cols-4 gap-1">
                              {(['a', 'b', 'c', 'd'] as const).map((sk) => {
                                const it = blk.items[sk];
                                const sem = mapGradeStatusToSemantic(it.status);
                                return (
                                  <div
                                    key={sk}
                                    className={`p-1 rounded border text-center text-[10px] font-bold ${OMR_COLOR_TOKENS[sem].cardClass}`}
                                  >
                                    <div>
                                      {sk}: {it.selectedValue || '-'}
                                    </div>
                                    {it.correctValue && sem !== 'correct' && (
                                      <div className="text-[9px] text-blue-700">ĐA:{it.correctValue}</div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {(inspectingRecord.part3ShortResults || []).length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                      <div className="font-bold text-slate-800">Chi tiết Trả lời ngắn (sửa nếu cần):</div>
                      <div className="grid grid-cols-2 gap-2">
                        {(inspectingRecord.part3ShortResults || []).map((sr) => {
                          const sem = mapGradeStatusToSemantic(sr.status);
                          return (
                            <div
                              key={`insp-p3s-${sr.questionNumber}`}
                              className={`p-2 rounded-lg border space-y-1 ${OMR_COLOR_TOKENS[sem].cardClass}`}
                            >
                              <div className="flex justify-between font-bold text-[11px]">
                                <span>Câu {sr.questionNumber}</span>
                                <span className="text-blue-700">
                                  ĐA: {sr.acceptableAnswers[0] || '--'}
                                </span>
                              </div>
                              <input
                                type="text"
                                value={editShortEdits[sr.questionNumber] ?? sr.enteredAnswer}
                                onChange={(e) =>
                                  setEditShortEdits((prev) => ({
                                    ...prev,
                                    [sr.questionNumber]: e.target.value,
                                  }))
                                }
                                className="w-full px-2 py-1 rounded border border-slate-200 bg-white font-mono font-bold text-xs"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleUpdateInspectedRecord}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>Cập nhật điểm &amp; Xác nhận đã kiểm tra</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* 2026 OMR Template Library Modal */}
      <OMRTemplateLibraryModal
        isOpen={showLibraryModal}
        onClose={() => setShowLibraryModal(false)}
        savedTemplates={templates}
        activeTemplateId={activeTemplate.id}
        onSelectTemplate={(tpl, targetTab) => {
          handleSelectTemplate(tpl.id);
          if (targetTab) setActiveSubTab(targetTab);
        }}
        onSaveAsNewTemplate={handleSaveAsNewTemplate}
      />

      {/* Centralized School & Default Scoring Settings Modal */}
      <SchoolSettingsModal
        isOpen={showSchoolSettingsModal}
        onClose={() => setShowSchoolSettingsModal(false)}
        onSaved={(cfg) => {
          setStatusMessage(`Đã lưu tên trường mặc định "${cfg.schoolName}" và biểu điểm mặc định.`);
        }}
      />
    </div>
  );
};
