import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, 
  Pin, 
  Settings2, 
  Check, 
  Search, 
  Filter, 
  ArrowUp, 
  ArrowDown, 
  Sparkles, 
  AlertCircle,
  Clock,
  Layers,
  BookOpen,
  Calendar,
  Eye,
  EyeOff,
  CheckCircle2,
  Edit3
} from 'lucide-react';
import { Exam, Subject, HomepageSettings, DEFAULT_HOMEPAGE_SETTINGS } from '../../types';
import { saveHomepageSettings } from '../../services/db';
import { useAuth } from '../../context/AuthContext';

interface PinnedExamsConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  exams: Exam[];
  subjects: Subject[];
  currentSettings: HomepageSettings;
  onSaved: (newSettings: HomepageSettings) => void;
  onEditExam?: (exam: Exam) => void;
}

export const PinnedExamsConfigModal: React.FC<PinnedExamsConfigModalProps> = ({
  isOpen,
  onClose,
  exams,
  subjects,
  currentSettings,
  onSaved,
  onEditExam
}) => {
  const { user, profile } = useAuth();
  const [settings, setSettings] = useState<HomepageSettings>({
    ...DEFAULT_HOMEPAGE_SETTINGS,
    ...currentSettings
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'rules' | 'select' | 'order'>('rules');

  useEffect(() => {
    if (isOpen) {
      setSettings({
        ...DEFAULT_HOMEPAGE_SETTINGS,
        ...currentSettings
      });
      setErrorMsg(null);
    }
  }, [isOpen, currentSettings]);

  const visibleExams = useMemo(() => exams.filter(e => !e.isHidden), [exams]);

  // Available subject options (deduplicated from both subject list and existing exams)
  const availableSubjects = useMemo(() => {
    const map = new Map<string, string>();
    subjects.forEach(s => map.set(s.name, s.name));
    visibleExams.forEach(e => {
      if (e.subjectName) map.set(e.subjectName, e.subjectName);
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [subjects, visibleExams]);

  // Filtered exams for manual selection
  const filteredExams = useMemo(() => {
    return visibleExams.filter(e => {
      if (settings.publishedOnly && !e.isPublished) return false;
      if (settings.hideExpired && e.closeTime) {
        const isExpired = new Date(e.closeTime).getTime() < Date.now();
        if (isExpired) return false;
      }
      if (gradeFilter !== 'all' && e.grade !== gradeFilter) return false;
      if (subjectFilter !== 'all' && (e.subjectName || '') !== subjectFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchTitle = e.title.toLowerCase().includes(q);
        const matchCode = (e.trialCode || e.examCode || '').toLowerCase().includes(q);
        if (!matchTitle && !matchCode) return false;
      }
      return true;
    });
  }, [visibleExams, settings.publishedOnly, settings.hideExpired, gradeFilter, subjectFilter, searchQuery]);

  // Selected exams list in order
  const orderedSelectedExams = useMemo(() => {
    const idSet = new Set(settings.pinnedExamIds);
    const examMap = new Map<string, Exam>();
    visibleExams.forEach(e => examMap.set(e.id, e));

    const result: Exam[] = [];
    // First push in order specified by pinnedOrder
    (settings.pinnedOrder || []).forEach(id => {
      if (idSet.has(id) && examMap.has(id)) {
        result.push(examMap.get(id)!);
        idSet.delete(id);
      }
    });
    // Then any remaining selected IDs
    idSet.forEach(id => {
      if (examMap.has(id)) {
        result.push(examMap.get(id)!);
      }
    });
    return result;
  }, [settings.pinnedExamIds, settings.pinnedOrder, visibleExams]);

  if (!isOpen) return null;

  // Distribute a new global maxPinnedExams cleanly across selected subject columns
  const applyMaxPinnedExams = (nextMax: number) => {
    const safeMax = Math.max(1, Math.min(30, nextMax));
    setSettings(prev => {
      const selected = prev.pinnedSubjectIds || [];
      if (selected.length === 0) {
        return { ...prev, maxPinnedExams: safeMax };
      }
      const nextLimits: Record<string, number> = {};
      const base = Math.floor(safeMax / selected.length);
      const rem = safeMax % selected.length;
      selected.forEach((subj, idx) => {
        nextLimits[subj] = Math.max(1, base + (idx < rem ? 1 : 0));
      });
      const total = Object.values(nextLimits).reduce((a, b) => a + b, 0);
      return {
        ...prev,
        pinnedSubjectLimits: nextLimits,
        maxPinnedExams: total
      };
    });
  };

  // Toggle subject selection
  const handleToggleSubject = (subjName: string) => {
    const current = settings.pinnedSubjectIds || [];
    const exists = current.includes(subjName);
    let next: string[];
    if (exists) {
      next = current.filter(s => s !== subjName);
    } else {
      if (current.length >= settings.maxPinnedSubjects) {
        setErrorMsg(`Đã đạt giới hạn tối đa ${settings.maxPinnedSubjects} môn học được ghim.`);
        return;
      }
      next = [...current, subjName];
    }
    setErrorMsg(null);
    setSettings(prev => {
      // Remove orphaned keys from pinnedSubjectLimits so deselected subjects never cap counts later
      const nextLimits: Record<string, number> = {};
      next.forEach(k => {
        const existingVal = prev.pinnedSubjectLimits?.[k];
        nextLimits[k] = typeof existingVal === 'number' && existingVal > 0 ? existingVal : 2;
      });
      const totalFromLimits = next.reduce((sum, k) => sum + (nextLimits[k] || 0), 0);
      return {
        ...prev,
        pinnedSubjectIds: next,
        pinnedSubjectLimits: nextLimits,
        maxPinnedExams: next.length > 0 ? totalFromLimits : prev.maxPinnedExams,
      };
    });
  };

  // Toggle individual exam selection
  const handleToggleExam = (exam: Exam) => {
    const currentIds = settings.pinnedExamIds || [];
    const isSelected = currentIds.includes(exam.id);
    const activeSubjects = settings.pinnedSubjectIds || [];
    const totalFromLimits = activeSubjects.reduce((sum, k) => {
      const v = settings.pinnedSubjectLimits?.[k];
      return sum + (typeof v === 'number' && v > 0 ? v : 0);
    }, 0);
    const effectiveMax = activeSubjects.length > 0 && totalFromLimits > 0
      ? totalFromLimits
      : Math.max(1, settings.maxPinnedExams || 4);

    if (isSelected) {
      const nextIds = currentIds.filter(id => id !== exam.id);
      const nextOrder = (settings.pinnedOrder || []).filter(id => id !== exam.id);
      setSettings(prev => ({ ...prev, pinnedExamIds: nextIds, pinnedOrder: nextOrder }));
      setErrorMsg(null);
    } else {
      if (currentIds.length >= effectiveMax) {
        setErrorMsg(`Đã đạt giới hạn tối đa ${effectiveMax} đề thi được ghim. Hãy tăng số lượng tối đa hoặc bỏ chọn bớt đề khác.`);
        return;
      }
      // If subject restriction is enabled, check subject
      if (activeSubjects.length > 0 && exam.subjectName) {
        if (!activeSubjects.includes(exam.subjectName)) {
          setErrorMsg(`Đề thi môn "${exam.subjectName}" không nằm trong danh sách các môn được ghim.`);
          return;
        }
      }
      const nextIds = [...currentIds, exam.id];
      const nextOrder = [...(settings.pinnedOrder || []), exam.id];
      setSettings(prev => ({
        ...prev,
        pinnedExamIds: nextIds,
        pinnedOrder: nextOrder,
        maxPinnedExams: effectiveMax,
      }));
      setErrorMsg(null);
    }
  };

  // Move item up in order
  const handleMoveUp = (index: number) => {
    if (index <= 0) return;
    const currentOrder = orderedSelectedExams.map(e => e.id);
    const temp = currentOrder[index - 1];
    currentOrder[index - 1] = currentOrder[index];
    currentOrder[index] = temp;
    setSettings(prev => ({ ...prev, pinnedOrder: currentOrder }));
  };

  // Move item down in order
  const handleMoveDown = (index: number) => {
    if (index >= orderedSelectedExams.length - 1) return;
    const currentOrder = orderedSelectedExams.map(e => e.id);
    const temp = currentOrder[index + 1];
    currentOrder[index + 1] = currentOrder[index];
    currentOrder[index] = temp;
    setSettings(prev => ({ ...prev, pinnedOrder: currentOrder }));
  };

  // Save settings
  const handleSave = async () => {
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const activeSubjects = settings.pinnedSubjectIds || [];
      const cleanedLimits: Record<string, number> = {};
      activeSubjects.forEach(k => {
        const v = settings.pinnedSubjectLimits?.[k];
        if (typeof v === 'number' && v > 0) cleanedLimits[k] = v;
      });
      const totalFromLimits = Object.values(cleanedLimits).reduce((sum, v) => sum + v, 0);
      const syncedMax = activeSubjects.length > 0 && totalFromLimits > 0
        ? totalFromLimits
        : Math.max(1, settings.maxPinnedExams || 4);
      const saved = await saveHomepageSettings(
        {
          ...settings,
          pinnedSubjectLimits: cleanedLimits,
          maxPinnedExams: syncedMax,
          pinnedOrder: orderedSelectedExams.map(e => e.id)
        },
        {
          id: user?.uid,
          displayName: profile?.displayName || user?.displayName || 'Giáo viên'
        }
      );
      onSaved(saved);
      onClose();
    } catch (err: any) {
      console.error('Lỗi khi lưu cấu hình ghim:', err);
      setErrorMsg('Không thể lưu cấu hình. Vui lòng kiểm tra kết nối mạng và thử lại.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/65 backdrop-blur-xs animate-in fade-in duration-150">
      <div 
        className="w-full max-w-3xl max-h-[92vh] bg-white dark:bg-[#151e30] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden text-slate-800 dark:text-slate-100"
        role="dialog"
        aria-modal="true"
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-amber-50/40 dark:bg-slate-900/60">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-200 dark:border-amber-500/35 flex items-center justify-center">
              <Pin className="w-4 h-4 fill-current" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
                <span>Cấu hình Đề thi Ghim nổi bật</span>
                <span className="text-[10px] font-semibold text-teal-800 dark:text-teal-200 bg-teal-100/80 dark:bg-teal-500/20 px-2 py-0.5 rounded-full">
                  Trang chủ
                </span>
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Điều chỉnh số lượng đề ghim, môn học hiển thị và thứ tự ưu tiên cho học sinh
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center gap-1 px-5 pt-3 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-[#151e30] overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('rules')}
            className={`px-3 py-2 text-xs font-semibold rounded-t-lg transition-colors border-b-2 flex items-center gap-1.5 shrink-0 cursor-pointer ${
              activeTab === 'rules'
                ? 'border-teal-600 text-teal-700 dark:text-teal-300 bg-teal-50/50 dark:bg-teal-500/15'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Quy tắc & Số lượng</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('select')}
            className={`px-3 py-2 text-xs font-semibold rounded-t-lg transition-colors border-b-2 flex items-center gap-1.5 shrink-0 cursor-pointer ${
              activeTab === 'select'
                ? 'border-teal-600 text-teal-700 dark:text-teal-300 bg-teal-50/50 dark:bg-teal-500/15'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Chọn đề ghim</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold">
              {settings.pinnedExamIds?.length || 0}/{settings.maxPinnedExams}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('order')}
            className={`px-3 py-2 text-xs font-semibold rounded-t-lg transition-colors border-b-2 flex items-center gap-1.5 shrink-0 cursor-pointer ${
              activeTab === 'order'
                ? 'border-teal-600 text-teal-700 dark:text-teal-300 bg-teal-50/50 dark:bg-teal-500/15'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Sắp xếp thứ tự</span>
            {orderedSelectedExams.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-teal-100 dark:bg-teal-500/25 text-teal-800 dark:text-teal-200 font-bold">
                {orderedSelectedExams.length}
              </span>
            )}
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/40 rounded-xl text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* TAB 1: RULES & LIMITS */}
          {activeTab === 'rules' && (
            <div className="space-y-5 animate-in fade-in duration-100">
              {/* Toggle Enable Pinned Section */}
              <div className="flex items-center justify-between p-3.5 bg-slate-50 dark:bg-slate-900/60 rounded-xl border border-slate-200 dark:border-slate-700 gap-3">
                <div className="space-y-0.5">
                  <span className="text-sm font-bold text-slate-900 dark:text-slate-100 block">
                    Bật khu vực &quot;Đề thi nổi bật&quot; trên trang chủ
                  </span>
                  <span className="text-xs text-slate-600 dark:text-slate-400">
                    Khi tắt, hệ thống sẽ ẩn hoàn toàn khu vực ghim đề và chỉ hiển thị danh mục bên dưới.
                  </span>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={settings.pinnedEnabled}
                    onChange={(e) => setSettings(prev => ({ ...prev, pinnedEnabled: e.target.checked }))}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-300 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-teal-600"></div>
                </label>
              </div>

              {/* A. Max Pinned Exams */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between">
                  <span>A. Số lượng đề thi ghim tối đa</span>
                  <span className="text-teal-700 dark:text-teal-300 font-semibold">{settings.maxPinnedExams} đề</span>
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {[3, 4, 6, 8, 10].map(num => (
                    <button
                      key={`max-exam-${num}`}
                      type="button"
                      onClick={() => applyMaxPinnedExams(num)}
                      className={`py-2 px-3 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                        settings.maxPinnedExams === num
                          ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {num} đề
                    </button>
                  ))}
                  <div className="relative">
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={settings.maxPinnedExams}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        if (!isNaN(val) && val > 0) {
                          applyMaxPinnedExams(val);
                        }
                      }}
                      className="w-full py-1.5 px-2 text-center text-xs font-bold bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl focus:border-teal-500 focus:outline-none"
                      placeholder="Khác..."
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Số lượng đề thi hiển thị ở khu vực nổi bật sẽ không vượt quá con số này.
                </p>
              </div>

              {/* B. Max Pinned Subjects */}
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between">
                  <span>B. Số lượng môn học được ghim tối đa</span>
                  <span className="text-teal-700 dark:text-teal-300 font-semibold">{settings.maxPinnedSubjects} môn</span>
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {[1, 2, 3, 4].map(num => (
                    <button
                      key={`max-subj-${num}`}
                      type="button"
                      onClick={() => setSettings(prev => ({ ...prev, maxPinnedSubjects: num }))}
                      className={`py-2 px-3 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                        settings.maxPinnedSubjects === num
                          ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {num} môn
                    </button>
                  ))}
                </div>
              </div>

              {/* Layout Mode Toggle: 2 Columns by Subject vs Catalog */}
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                  Bố cục hiển thị khu vực &quot;Đề thi nổi bật&quot;
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSettings(prev => ({ ...prev, pinnedLayoutMode: 'two_columns' }))}
                    className={`p-3 rounded-xl text-left border-2 transition-all cursor-pointer ${
                      settings.pinnedLayoutMode !== 'catalog'
                        ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-500/15'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <p className="text-xs font-black text-slate-900 dark:text-slate-50">
                      Chia 2 cột — mỗi bên 1 môn
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      Giao diện thẻ nổi bật giống khu vực Tài liệu mới (CK1 Tin học).
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettings(prev => ({ ...prev, pinnedLayoutMode: 'catalog' }))}
                    className={`p-3 rounded-xl text-left border-2 transition-all cursor-pointer ${
                      settings.pinnedLayoutMode === 'catalog'
                        ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-500/15'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <p className="text-xs font-black text-slate-900 dark:text-slate-50">
                      Theo chế độ Danh mục đề thi
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      Đồng bộ Danh sách / Bảng / Lưới với danh mục bên dưới.
                    </p>
                  </button>
                </div>
              </div>

              {/* C. Select Pinned Subjects & Per-Subject Count Limits */}
              <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                  C. Chọn môn học &amp; số lượng đề từng môn (Đang chọn: {settings.pinnedSubjectIds.length}/{settings.maxPinnedSubjects} môn)
                </label>
                <div className="flex flex-wrap gap-2">
                  {availableSubjects.map(subjName => {
                    const isChecked = settings.pinnedSubjectIds.includes(subjName);
                    return (
                      <button
                        key={`subj-filter-${subjName}`}
                        type="button"
                        onClick={() => handleToggleSubject(subjName)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border flex items-center gap-1.5 cursor-pointer ${
                          isChecked
                            ? 'bg-teal-50 dark:bg-teal-500/20 text-teal-800 dark:text-teal-200 border-teal-300 dark:border-teal-400/50 font-bold'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <div className={`w-3.5 h-3.5 rounded flex items-center justify-center border text-[9px] ${
                          isChecked ? 'bg-teal-600 text-white border-teal-600' : 'border-slate-300 dark:border-slate-600'
                        }`}>
                          {isChecked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </div>
                        <span>{subjName}</span>
                      </button>
                    );
                  })}
                  {availableSubjects.length === 0 && (
                    <span className="text-xs text-slate-500 dark:text-slate-400">Chưa có môn học nào trong hệ thống.</span>
                  )}
                </div>

                {/* Per-subject column & quantity editor */}
                {settings.pinnedSubjectIds.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      Tùy chỉnh số lượng đề cho từng cột môn học:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {settings.pinnedSubjectIds.map((subjName, idx) => {
                        const currentLimit = settings.pinnedSubjectLimits?.[subjName] ?? 2;
                        return (
                          <div
                            key={`subj-limit-${subjName}`}
                            className="p-2.5 rounded-xl bg-amber-50/60 dark:bg-slate-900/70 border border-amber-200/90 dark:border-slate-700 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <span className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300 block">
                                {idx === 0 ? 'Cột trái' : idx === 1 ? 'Cột phải' : `Cột ${idx + 1}`}
                              </span>
                              <span className="text-xs font-black text-slate-900 dark:text-slate-100 truncate block">
                                {subjName}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <input
                                type="number"
                                min={1}
                                max={20}
                                value={currentLimit}
                                onChange={(e) => {
                                  const val = parseInt(e.target.value, 10);
                                  if (!isNaN(val) && val > 0) {
                                    setSettings(prev => {
                                      const nextLimits = { ...(prev.pinnedSubjectLimits || {}), [subjName]: val };
                                      const totalFromLimits = prev.pinnedSubjectIds.reduce((sum, k) => {
                                        const v = nextLimits[k];
                                        return sum + (typeof v === 'number' && v > 0 ? v : 0);
                                      }, 0);
                                      return {
                                        ...prev,
                                        pinnedSubjectLimits: nextLimits,
                                        maxPinnedExams: Math.max(1, totalFromLimits)
                                      };
                                    });
                                  }
                                }}
                                className="w-14 py-1 px-2 text-center text-xs font-bold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100"
                              />
                              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">đề</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Nếu để trống không chọn môn nào, hệ thống sẽ cho phép ghim đề thuộc mọi môn học. Thứ tự chọn môn cũng là thứ tự Cột trái → Cột phải.
                </p>
              </div>

              {/* E. Advanced Visibility & Integrity Rules */}
              <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                  D. Các quy tắc hiển thị và bảo mật dữ liệu
                </label>
                
                <div className="space-y-2.5 text-xs">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.excludePinnedFromList}
                      onChange={(e) => setSettings(prev => ({ ...prev, excludePinnedFromList: e.target.checked }))}
                      className="rounded text-teal-600 focus:ring-teal-500 w-4 h-4"
                    />
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      <strong>Tự động loại đề ghim khỏi danh mục bên dưới</strong> (Không hiển thị trùng lặp đề)
                    </span>
                  </label>

                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.publishedOnly}
                      onChange={(e) => setSettings(prev => ({ ...prev, publishedOnly: e.target.checked }))}
                      className="rounded text-teal-600 focus:ring-teal-500 w-4 h-4"
                    />
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      Chỉ hiển thị các đề đã xuất bản (Ẩn đề bản nháp khỏi học sinh)
                    </span>
                  </label>

                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.hideExpired}
                      onChange={(e) => setSettings(prev => ({ ...prev, hideExpired: e.target.checked }))}
                      className="rounded text-teal-600 focus:ring-teal-500 w-4 h-4"
                    />
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      Tự động ẩn đề đã hết hạn nộp bài khỏi khu vực nổi bật
                    </span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: EXAM SELECTION */}
          {activeTab === 'select' && (
            <div className="space-y-4 animate-in fade-in duration-100">
              {/* Search & Filter bar */}
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm tên đề hoặc mã đề..."
                    className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-teal-500 focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={gradeFilter}
                    onChange={(e) => setGradeFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none"
                  >
                    <option value="all">Tất cả khối</option>
                    <option value="6">Khối 6</option>
                    <option value="7">Khối 7</option>
                    <option value="8">Khối 8</option>
                    <option value="9">Khối 9</option>
                    <option value="10">Khối 10</option>
                    <option value="11">Khối 11</option>
                    <option value="12">Khối 12</option>
                  </select>

                  <select
                    value={subjectFilter}
                    onChange={(e) => setSubjectFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none"
                  >
                    <option value="all">Tất cả môn</option>
                    {availableSubjects.map(s => (
                      <option key={`opt-${s}`} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Status indicator */}
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-400 px-1">
                <span>Đã chọn: <strong className="text-teal-700 dark:text-teal-300">{settings.pinnedExamIds?.length || 0}</strong> / {settings.maxPinnedExams} đề</span>
                <span>Tìm thấy: {filteredExams.length} đề thi phù hợp</span>
              </div>

              {/* Exam items list */}
              <div className="border border-slate-200 dark:border-slate-700 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 max-h-[380px] overflow-y-auto bg-slate-50/40 dark:bg-slate-900/40">
                {filteredExams.map(exam => {
                  const isSelected = (settings.pinnedExamIds || []).includes(exam.id);
                  return (
                    <div
                      key={`exam-row-${exam.id}`}
                      onClick={() => handleToggleExam(exam)}
                      className={`p-3 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-teal-50/70 dark:bg-teal-500/15 hover:bg-teal-50 dark:hover:bg-teal-500/20'
                          : 'bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-4 h-4 rounded flex items-center justify-center border text-[10px] shrink-0 ${
                          isSelected ? 'bg-teal-600 text-white border-teal-600' : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                        }`}>
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                            {exam.title}
                          </p>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex-wrap">
                            <span>Khối {exam.grade || '?'}</span>
                            <span>•</span>
                            <span>{exam.subjectName || 'Chung'}</span>
                            <span>•</span>
                            <span>{exam.durationMinutes} phút</span>
                            <span>•</span>
                            <span>{exam.questionCount || 0} câu</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {exam.isSecure && (
                          <span className="text-[10px] font-semibold text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-500/20 border border-rose-200 dark:border-rose-400/35 px-1.5 py-0.5 rounded">
                            Bảo mật
                          </span>
                        )}
                        {!exam.isPublished && (
                          <span className="text-[10px] font-semibold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/20 border border-amber-200 dark:border-amber-400/35 px-1.5 py-0.5 rounded">
                            Nháp
                          </span>
                        )}
                        {onEditExam && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onClose();
                              onEditExam(exam);
                            }}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 transition-colors cursor-pointer"
                            title="Chỉnh sửa thông tin hiển thị đề thi"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {filteredExams.length === 0 && (
                  <div className="p-8 text-center text-slate-500 dark:text-slate-400 text-xs">
                    Không tìm thấy đề thi nào phù hợp với bộ lọc hiện tại.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: ORDER PRIORITY */}
          {activeTab === 'order' && (
            <div className="space-y-3 animate-in fade-in duration-100">
              <div className="p-3 bg-amber-50/70 dark:bg-amber-500/15 border border-amber-200/80 dark:border-amber-500/35 rounded-xl text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
                <Layers className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  Sử dụng các nút <strong>Lên</strong> và <strong>Xuống</strong> để sắp xếp thứ tự ưu tiên hiển thị đề thi từ trên xuống dưới trên trang chủ.
                </span>
              </div>

              {orderedSelectedExams.length > 0 ? (
                <div className="border border-slate-200 dark:border-slate-700 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
                  {orderedSelectedExams.map((exam, idx) => (
                    <div
                      key={`order-${exam.id}`}
                      className="p-3 flex items-center justify-between gap-3 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-teal-50 dark:bg-teal-500/20 text-teal-800 dark:text-teal-200 border border-teal-200 dark:border-teal-500/35 font-bold text-xs flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                            {exam.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Khối {exam.grade} • {exam.subjectName} • {exam.durationMinutes} phút
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {onEditExam && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onEditExam(exam);
                            }}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                            title="Chỉnh sửa thông tin đề thi"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveUp(idx)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                          title="Di chuyển lên"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === orderedSelectedExams.length - 1}
                          onClick={() => handleMoveDown(idx)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                          title="Di chuyển xuống"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-8 text-center text-slate-500 dark:text-slate-400 text-xs border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
                  Chưa có đề thi nào được chọn để ghim. Hãy chuyển sang tab &quot;Chọn đề ghim&quot; để chọn đề trước.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-900/60">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-xl hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Hủy bỏ
          </button>
          
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="px-5 py-2 text-xs font-bold bg-teal-600 hover:bg-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500 text-white rounded-xl shadow-xs transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? (
                <span>Đang lưu...</span>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Áp dụng cấu hình ghim</span>
                </>
              )}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
