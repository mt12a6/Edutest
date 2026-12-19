import React, { useState, useEffect, useRef } from 'react';
import { 
  FileText, 
  Plus, 
  FileUp, 
  Clock, 
  BookOpen, 
  Users, 
  BarChart3, 
  Trash2, 
  Eye, 
  EyeOff,
  CheckCircle, 
  XCircle, 
  Search,
  Filter,
  Share2,
  Sparkles,
  Shuffle,
  Settings2,
  CheckCircle2,
  AlertCircle,
  Edit3,
  Star,
  Printer,
  Pin,
  QrCode,
  Camera,
  Key,
  ExternalLink,
  Copy,
  X,
  Save,
  RefreshCw,
  FileDown,
  List,
  Table as TableIcon,
  LayoutGrid,
  MoreVertical,
  Calculator,
  Laptop,
  Atom,
  FlaskConical,
  Languages,
  ShieldCheck,
  ShieldAlert,
  ArrowUpDown,
  Presentation,
  FileCode,
  Layers,
  Building2,
  MonitorPlay,
  ChevronDown,
  Lock
} from 'lucide-react';
import { Exam, Question, SchoolClass, Subject, ExamDisplayMode, HomepageSettings, DEFAULT_HOMEPAGE_SETTINGS } from '../../types';
import { 
  toggleExamPublish, 
  toggleExamHide,
  toggleExamShuffle,
  toggleExamTrial,
  toggleExamTabWarning,
  deleteExam, 
  getExamQuestions,
  updateExamWithQuestions,
  logSystemAction,
  getTeacherScope,
  isExamInTeacherScope,
  TeacherScopeConfig,
  togglePinExam,
  recalculateExamResults,
  getHomepageSettings,
  saveHomepageSettings,
  toggleExamShowScore
} from '../../services/db';
import { useAuth } from '../../context/AuthContext';
import { createBackupGoogleForm } from '../../services/googleFormsService';
import { exportExamToWord } from '../../utils/docxExportUtils';
import { exportExamToPptx } from '../../utils/pptxExportUtils';
import { getDynamicRouteUrl, copyToClipboard } from '../../utils/slugUtils';
import { ConfirmModal } from '../common/ConfirmModal';
import { TeacherScopeModal } from '../common/TeacherScopeModal';
import { ExamPreviewModal } from './ExamPreviewModal';
import { ShuffledExamExportModal } from './ShuffledExamExportModal';
import { ShareExamModal } from '../common/ShareExamModal';
import { ExamPrintModal, ExamPrintMode } from '../common/ExamPrintModal';
import { SchoolSettingsModal } from '../common/SchoolSettingsModal';
import { OMRScannerModal } from './OMRScannerModal';
import { GoogleFormModal } from './GoogleFormModal';
import { PinnedExamsConfigModal } from '../home/PinnedExamsConfigModal';
import { QRCardPrintModal } from '../qr-exam/QRCardPrintModal';
import { QRExamScannerModal } from '../qr-exam/QRExamScannerModal';
import { PlickersScannerView } from '../qr-exam/PlickersScannerView';
import { PlickersPresentationView } from '../qr-exam/PlickersPresentationView';
import { PlickersOnlineSetupModal } from '../plickers-online/PlickersOnlineSetupModal';
import { PlickersOnlineTeacherControl } from '../plickers-online/PlickersOnlineTeacherControl';
import { TexExamUploadModal } from './TexExamUploadModal';
import { WordExportModal } from './WordExportModal';
import { PowerPointExportModal } from './PowerPointExportModal';
import {
  getGradingUtilityConfig,
  getLocalGradingUtilityConfig,
  setGradingUtilityEnabled,
  subscribeGradingUtility,
} from '../../services/gradingUtilityService';

interface ExamManagerProps {
  exams: Exam[];
  classes: SchoolClass[];
  subjects: Subject[];
  recentlyCreatedExamId?: string | null;
  onDismissRecentlyCreatedExam?: () => void;
  onOpenWordUpload: () => void;
  onEditExam?: (exam: Exam) => void;
  onViewResults: (exam: Exam, targetTab?: 'by_class' | 'students' | 'questions' | 'essay_grading' | 'omr_print' | 'omr_scan') => void;
  onRefreshExams: () => void;
}

// Helper to choose appropriate subject metadata & distinctive styling
export const getSubjectMeta = (subjectName?: string) => {
  const s = (subjectName || '').toLowerCase();
  if (s.includes('toán')) {
    return {
      icon: <Calculator className="w-4 h-4 text-teal-600 dark:text-teal-300" />,
      boxClass: 'bg-teal-50 border-teal-200/90 text-teal-700 dark:bg-teal-500/10 dark:border-teal-500/25 dark:text-teal-300',
      badgeClass: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-500/10 dark:text-teal-300 dark:border-teal-500/25',
      hoverBorder: 'hover:border-teal-300 dark:hover:border-teal-500/40',
      name: 'Toán học'
    };
  }
  if (s.includes('tin')) {
    return {
      icon: <Laptop className="w-4 h-4 text-blue-600 dark:text-blue-300" />,
      boxClass: 'bg-blue-50 border-blue-200/90 text-blue-700 dark:bg-blue-500/10 dark:border-blue-500/25 dark:text-blue-300',
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/25',
      hoverBorder: 'hover:border-blue-300 dark:hover:border-blue-500/40',
      name: 'Tin học'
    };
  }
  if (s.includes('lí') || s.includes('vật lý') || s.includes('vật lí')) {
    return {
      icon: <Atom className="w-4 h-4 text-indigo-600 dark:text-indigo-300" />,
      boxClass: 'bg-indigo-50 border-indigo-200/90 text-indigo-700 dark:bg-indigo-500/10 dark:border-indigo-500/25 dark:text-indigo-300',
      badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:border-indigo-500/25',
      hoverBorder: 'hover:border-indigo-300 dark:hover:border-indigo-500/40',
      name: 'Vật lý'
    };
  }
  if (s.includes('hóa')) {
    return {
      icon: <FlaskConical className="w-4 h-4 text-purple-600 dark:text-purple-300" />,
      boxClass: 'bg-purple-50 border-purple-200/90 text-purple-700 dark:bg-purple-500/10 dark:border-purple-500/25 dark:text-purple-300',
      badgeClass: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/10 dark:text-purple-300 dark:border-purple-500/25',
      hoverBorder: 'hover:border-purple-300 dark:hover:border-purple-500/40',
      name: 'Hóa học'
    };
  }
  if (s.includes('anh') || s.includes('ngoại ngữ')) {
    return {
      icon: <Languages className="w-4 h-4 text-emerald-600 dark:text-emerald-300" />,
      boxClass: 'bg-emerald-50 border-emerald-200/90 text-emerald-700 dark:bg-emerald-500/10 dark:border-emerald-500/25 dark:text-emerald-300',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/25',
      hoverBorder: 'hover:border-emerald-300 dark:hover:border-emerald-500/40',
      name: 'Tiếng Anh'
    };
  }
  return {
    icon: <BookOpen className="w-4 h-4 text-slate-600 dark:text-slate-300" />,
    boxClass: 'bg-slate-50 border-slate-200 text-slate-700 dark:bg-slate-800/80 dark:border-slate-700 dark:text-slate-300',
    badgeClass: 'bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    hoverBorder: 'hover:border-slate-300 dark:hover:border-slate-600',
    name: subjectName || 'Chung'
  };
};

export const getSubjectIcon = (subjectName?: string) => {
  return getSubjectMeta(subjectName).icon;
};

export const ExamManager: React.FC<ExamManagerProps> = ({
  exams,
  classes,
  subjects,
  recentlyCreatedExamId,
  onDismissRecentlyCreatedExam,
  onOpenWordUpload,
  onEditExam,
  onViewResults,
  onRefreshExams
}) => {
  const { user, profile, getGoogleAccessToken, requestGoogleScopes } = useAuth();
  const [generatingGfExamId, setGeneratingGfExamId] = useState<string | null>(null);

  // Display Mode ('list' | 'table' | 'grid') with localStorage persistence (Default: single line list)
  const [displayMode, setDisplayMode] = useState<ExamDisplayMode>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('edutest_exam_manager_mode');
      if (saved === 'table' || saved === 'grid' || saved === 'list') {
        return saved;
      }
    }
    return 'list'; // Default: mỗi đề 1 dòng
  });

  const handleSetDisplayMode = (mode: ExamDisplayMode) => {
    setDisplayMode(mode);
    if (typeof window !== 'undefined') {
      localStorage.setItem('edutest_exam_manager_mode', mode);
    }
  };

  // Teacher teaching scope
  const [teacherScope, setTeacherScope] = useState<TeacherScopeConfig>(getTeacherScope());
  const [showScopeModal, setShowScopeModal] = useState<boolean>(false);
  const [onlyTeachingScope, setOnlyTeachingScope] = useState<boolean>(false);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('all');
  const [selectedGrade, setSelectedGrade] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft' | 'trial' | 'hidden'>('all');
  const [showHiddenExams, setShowHiddenExams] = useState(false);

  // Modals & Action Targets
  const [shuffledModalExam, setShuffledModalExam] = useState<Exam | null>(null);
  const [shuffledModalQuestions, setShuffledModalQuestions] = useState<Question[]>([]);
  const [previewExam, setPreviewExam] = useState<Exam | null>(null);
  const [shareExamTarget, setShareExamTarget] = useState<Exam | null>(null);
  const [printTarget, setPrintTarget] = useState<{ exam: Exam; mode: ExamPrintMode | 'answer_key' } | null>(null);
  const [showSchoolSettingsModal, setShowSchoolSettingsModal] = useState<boolean>(false);
  const [omrScannerSession, setOmrScannerSession] = useState<{ exam: Exam; tab: 'scan' | 'batch' | 'manual' | 'print' } | null>(null);
  const [recentlyCreatedTexExam, setRecentlyCreatedTexExam] = useState<Exam | null>(null);
  const [examToDelete, setExamToDelete] = useState<Exam | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Security Code Modal State
  const [securityModalExam, setSecurityModalExam] = useState<Exam | null>(null);
  const [securityExamCode, setSecurityExamCode] = useState<string>('');
  const [isSecurityEnabled, setIsSecurityEnabled] = useState<boolean>(false);
  const [isSavingSecurity, setIsSavingSecurity] = useState<boolean>(false);

  // Google Form Modal State
  const [googleFormModalExam, setGoogleFormModalExam] = useState<Exam | null>(null);

  // Homepage Pinned Exams Configuration Modal State
  const [showPinConfigModal, setShowPinConfigModal] = useState<boolean>(false);
  const [homepageSettings, setHomepageSettings] = useState<HomepageSettings>(DEFAULT_HOMEPAGE_SETTINGS);

  // LaTeX .tex Upload Modal
  const [showTexUploadModal, setShowTexUploadModal] = useState<boolean>(false);

  // QR Plickers Print & Live Scanner Modals
  const [qrPrintModalExam, setQrPrintModalExam] = useState<Exam | null>(null);
  const [qrScannerModalSession, setQrScannerModalSession] = useState<{ exam: Exam; questions: Question[] } | null>(null);
  const [plickersScannerSession, setPlickersScannerSession] = useState<{ exam: Exam; questions: Question[] } | null>(null);
  const [plickersPresentationSession, setPlickersPresentationSession] = useState<{ exam: Exam; questions: Question[] } | null>(null);
  const [plickersOnlineSetupExam, setPlickersOnlineSetupExam] = useState<Exam | null>(null);
  const [plickersOnlineActiveRoomCode, setPlickersOnlineActiveRoomCode] = useState<string | null>(null);
  const [exportingPptxExamId, setExportingPptxExamId] = useState<string | null>(null);

  // Word & PowerPoint Custom Export Modals
  const [wordExportModalExam, setWordExportModalExam] = useState<Exam | null>(null);
  const [pptxExportModalExam, setPptxExportModalExam] = useState<Exam | null>(null);

  // Menu Dropdown ID state (to ensure only 1 menu is open at a time)
  const [activeMenuExamId, setActiveMenuExamId] = useState<string | null>(null);
  const [activeGradingMenuExamId, setActiveGradingMenuExamId] = useState<string | null>(null);
  const [gradingEnabled, setGradingEnabled] = useState<boolean>(
    () => getLocalGradingUtilityConfig().enabled
  );
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getHomepageSettings().then(setHomepageSettings).catch(() => {});
    getGradingUtilityConfig()
      .then((cfg) => setGradingEnabled(cfg.enabled))
      .catch(() => {});
    return subscribeGradingUtility((cfg) => setGradingEnabled(cfg.enabled));
  }, []);

  const handleToggleGradingUtility = async () => {
    const next = !gradingEnabled;
    setGradingEnabled(next);
    await setGradingUtilityEnabled(
      next,
      profile?.displayName || profile?.email || user?.email || 'teacher'
    );
    showSuccess(
      next
        ? 'Đã BẬT tiện ích Chấm thi (hiển thị bình thường trên trang học sinh).'
        : 'Đã TẮT tiện ích Chấm thi (đã khóa/ẩn trên trang học sinh).'
    );
  };

  // Close active dropdown menu when clicking outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setActiveMenuExamId(null);
        setActiveGradingMenuExamId(null);
      }
    };
    if (activeMenuExamId || activeGradingMenuExamId) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [activeMenuExamId, activeGradingMenuExamId]);

  const handleOpenSecurityModal = (exam: Exam) => {
    setActiveMenuExamId(null);
    setSecurityModalExam(exam);
    setSecurityExamCode(exam.examCode?.trim() || '');
    setIsSecurityEnabled(Boolean(exam.examCode && exam.examCode.trim().length > 0));
  };

  const handleSaveSecurityCode = async () => {
    if (!securityModalExam) return;
    setIsSavingSecurity(true);
    try {
      const codeToSave = isSecurityEnabled ? securityExamCode.trim().toUpperCase() : '';
      await updateExamWithQuestions(securityModalExam.id, {
        examCode: codeToSave || '',
        isSecure: Boolean(codeToSave)
      });
      showSuccess(codeToSave 
        ? `Đã lưu mã bảo mật "${codeToSave}" cho đề thi "${securityModalExam.title}"!`
        : `Đã xóa mã bảo mật. Đề thi "${securityModalExam.title}" vào thi tự do không cần kiểm tra mã!`
      );
      setSecurityModalExam(null);
      onRefreshExams();
    } catch (e: any) {
      showError('Lỗi cập nhật mã bảo mật: ' + (e?.message || 'Thất bại'));
    } finally {
      setIsSavingSecurity(false);
    }
  };

  const [recalculatingExamId, setRecalculatingExamId] = useState<string | null>(null);
  const [exportingWordExamId, setExportingWordExamId] = useState<string | null>(null);

  const handleRecalculateExam = async (exam: Exam) => {
    setActiveMenuExamId(null);
    const confirmed = window.confirm(
      `Bạn có muốn chấm lại và cập nhật điểm cho tất cả học sinh đã nộp bài thi "${exam.title}" theo đúng đáp án và thang điểm mới của đề thi không?`
    );
    if (!confirmed) return;

    setRecalculatingExamId(exam.id);
    try {
      const res = await recalculateExamResults(
        exam.id,
        user?.displayName || 'Giáo viên phụ trách',
        user?.uid || 'teacher'
      );
      showSuccess(`Đã cập nhật lại điểm thành công cho ${res.count} bài thi của đề "${exam.title}"!`);
      onRefreshExams();
    } catch (e) {
      console.error('Lỗi cập nhật lại điểm:', e);
      showError('Không thể cập nhật lại điểm thi. Vui lòng thử lại.');
    } finally {
      setRecalculatingExamId(null);
    }
  };

  const handleExportWordDirect = async (exam: Exam, mode: 'exam' | 'answers') => {
    setActiveMenuExamId(null);
    setExportingWordExamId(exam.id);
    try {
      const questions = await getExamQuestions(exam.id);
      await exportExamToWord(exam, questions, mode);
      showSuccess(`Đã tải file Word (${mode === 'exam' ? 'Đề thi' : 'Đáp án'}) thành công!`);
    } catch (e) {
      console.error('Lỗi xuất file Word:', e);
      showError('Không thể xuất file Word. Vui lòng thử lại.');
    } finally {
      setExportingWordExamId(null);
    }
  };

  const handleGenerateGoogleForm = async (exam: Exam) => {
    setActiveMenuExamId(null);
    setGeneratingGfExamId(exam.id);
    try {
      showSuccess(`Đang kết nối Google Forms API để tạo bản dự phòng cho "${exam.title}"...`);
      let token = await getGoogleAccessToken();
      if (!token) {
        token = await requestGoogleScopes([
          'https://www.googleapis.com/auth/forms.body',
          'https://www.googleapis.com/auth/drive.file'
        ]);
      }
      if (!token) {
        showError('Chưa được cấp quyền Google Forms. Vui lòng thử lại và cấp quyền truy cập.');
        setGeneratingGfExamId(null);
        return;
      }

      const qList = await getExamQuestions(exam.id);
      const res = await createBackupGoogleForm(exam, qList, token);
      if (res.success && res.formId) {
        await updateExamWithQuestions(exam.id, {
          googleFormId: res.formId,
          googleFormUrl: res.formUrl,
          googleFormStatus: 'created'
        }, qList);
        exam.googleFormId = res.formId;
        exam.googleFormUrl = res.formUrl;
        exam.googleFormStatus = 'created';
        showSuccess(`Đã tạo thành công Google Form dự phòng cho "${exam.title}"!`);
        onRefreshExams();
      } else {
        showError(res.error || 'Không thể tạo Google Form.');
      }
    } catch (err: any) {
      showError(`Lỗi khi tạo Google Form: ${err?.message || 'Lỗi không xác định'}`);
    } finally {
      setGeneratingGfExamId(null);
    }
  };

  const showSuccess = (msg: string) => {
    setActionSuccess(msg);
    setTimeout(() => setActionSuccess(null), 3500);
  };

  const showError = (msg: string) => {
    setActionError(msg);
    setTimeout(() => setActionError(null), 5000);
  };

  const allGrades = ['6', '7', '8', '9', '10', '11', '12'];
  const visibleExamsList = exams.filter(e => !e.isHidden);
  const hiddenExamsCount = exams.length - visibleExamsList.length;
  const availableSubjectNames = Array.from(new Set([
    ...subjects.map(s => s.name),
    ...(statusFilter === 'hidden' ? exams : visibleExamsList).map(e => e.subjectName).filter(Boolean)
  ]));

  const filteredExams = exams.filter(e => {
    // Hidden filter
    if (statusFilter === 'hidden') {
      if (!e.isHidden) return false;
    } else if (!showHiddenExams && e.isHidden) {
      return false;
    }

    // Scope filter (Toán 6, Tin 6-9)
    if (onlyTeachingScope && !isExamInTeacherScope(e, teacherScope)) {
      return false;
    }

    // Status filter
    if (statusFilter === 'published' && !e.isPublished) return false;
    if (statusFilter === 'draft' && e.isPublished) return false;
    if (statusFilter === 'trial' && !e.isTrial) return false;

    const matchesSearch = e.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          e.subjectName.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          (e.trialCode || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
                          (e.examCode || '').toLowerCase().includes(searchQuery.toLowerCase());
    const matchesSub = selectedSubject === 'all' || e.subjectId === selectedSubject || e.subjectName === selectedSubject;
    const matchesGrade = selectedGrade === 'all' || e.grade === selectedGrade;
    return matchesSearch && matchesSub && matchesGrade;
  });

  const handleOpenShuffledModal = async (targetExam: Exam) => {
    setActiveMenuExamId(null);
    try {
      const qList = await getExamQuestions(targetExam.id);
      setShuffledModalQuestions(qList);
      setShuffledModalExam(targetExam);
    } catch (err) {
      console.error('Lỗi tải câu hỏi để xuất mã đề:', err);
      showError('Không thể tải danh sách câu hỏi của đề thi.');
    }
  };

  const handleToggleTrial = async (targetExam: Exam) => {
    setActiveMenuExamId(null);
    const nextTrial = !targetExam.isTrial;
    const defaultCode = targetExam.trialCode || `EDUTEST-${targetExam.grade}`;
    try {
      await toggleExamTrial(targetExam.id, nextTrial, defaultCode);
      showSuccess(nextTrial ? `Đã chuyển "${targetExam.title}" thành Đề thi thử tự do (Mã: ${defaultCode}).` : `Đã tắt chế độ thi thử của "${targetExam.title}".`);
      onRefreshExams();
    } catch (err) {
      console.error('Lỗi khi bật/tắt thi thử:', err);
      showError('Lỗi cập nhật trạng thái thi thử tự do.');
    }
  };

  const handleTogglePublish = async (exam: Exam) => {
    const nextStatus = !exam.isPublished;
    try {
      await toggleExamPublish(exam.id, nextStatus);
      await logSystemAction(
        nextStatus ? 'PUBLISH_EXAM' : 'UNPUBLISH_EXAM',
        user?.uid || 'unknown',
        user?.email || 'unknown',
        exam.id,
        'exam',
        nextStatus ? `Mở kỳ thi "${exam.title}"` : `Đóng kỳ thi "${exam.title}"`
      );
      showSuccess(nextStatus ? `Đã mở kỳ thi "${exam.title}" cho học sinh.` : `Đã tạm đóng kỳ thi "${exam.title}".`);
      onRefreshExams();
    } catch (err) {
      console.error('Không thể cập nhật trạng thái đề thi:', err);
      showError('Lỗi cập nhật trạng thái đề thi.');
    }
  };

  const handleToggleHide = async (exam: Exam) => {
    setActiveMenuExamId(null);
    const nextHidden = !exam.isHidden;
    try {
      await toggleExamHide(exam.id, nextHidden);
      showSuccess(nextHidden ? `Đã ẩn kỳ thi "${exam.title}".` : `Đã bỏ ẩn kỳ thi "${exam.title}".`);
      onRefreshExams();
    } catch (err) {
      console.error('Lỗi khi ẩn/hiện đề thi:', err);
      showError('Lỗi khi thay đổi trạng thái ẩn/hiện.');
    }
  };

  const handleTogglePin = async (exam: Exam) => {
    setActiveMenuExamId(null);
    const nextPin = !exam.isPinned;
    try {
      await togglePinExam(exam.id, nextPin);
      showSuccess(nextPin ? `Đã ghim đề thi lên đầu: "${exam.title}".` : `Đã bỏ ghim đề thi: "${exam.title}".`);
      onRefreshExams();
    } catch (err: any) {
      showError('Lỗi khi thay đổi trạng thái ghim đề: ' + (err?.message || 'Thất bại'));
    }
  };

  const handleToggleShuffle = async (exam: Exam) => {
    setActiveMenuExamId(null);
    const nextShuffle = !(exam.shuffleQuestions || exam.shuffleOptions);
    try {
      await toggleExamShuffle(exam.id, nextShuffle, nextShuffle);
      showSuccess(nextShuffle ? `Đã bật tính năng trộn đề & hoán vị đáp án cho "${exam.title}"!` : `Đã tắt trộn đề cho "${exam.title}".`);
      onRefreshExams();
    } catch (err) {
      console.error('Lỗi cập nhật trộn đề:', err);
    }
  };

  const handleToggleTabWarning = async (exam: Exam) => {
    setActiveMenuExamId(null);
    const nextWarning = !(exam.enableTabWarning || exam.warnOnTabSwitch);
    try {
      await toggleExamTabWarning(exam.id, nextWarning);
      showSuccess(nextWarning ? `Đã bật cảnh báo chuyển tab cho "${exam.title}".` : `Đã tắt cảnh báo chuyển tab cho "${exam.title}".`);
      onRefreshExams();
    } catch (err) {
      console.error('Lỗi cập nhật cảnh báo chuyển tab:', err);
      showError('Không thể cập nhật cấu hình cảnh báo tab.');
    }
  };

  const confirmDelete = async () => {
    if (!examToDelete) return;
    const target = examToDelete;
    setExamToDelete(null);

    try {
      await deleteExam(target.id);
      await logSystemAction(
        'DELETE_EXAM',
        user?.uid || 'unknown',
        user?.email || 'unknown',
        target.id,
        'exam',
        `Xóa đề thi "${target.title}"`
      );
      showSuccess(`Đã xóa vĩnh viễn đề thi "${target.title}".`);
      onRefreshExams();
    } catch (err) {
      console.error('Lỗi khi xóa đề thi:', err);
      showError('Không thể xóa đề thi. Vui lòng thử lại.');
    }
  };

  const handleExportPptx = async (exam: Exam) => {
    try {
      setActiveMenuExamId(null);
      setExportingPptxExamId(exam.id);
      const qList = await getExamQuestions(exam.id);
      if (!qList || qList.length === 0) {
        showError('Đề thi chưa có câu hỏi nào để xuất PowerPoint.');
        return;
      }
      await exportExamToPptx(exam, qList, { presentationMode: 'click_reveal' });
      showSuccess(`Đã xuất bài trình chiếu PowerPoint (.pptx) cho đề "${exam.title}"!`);
    } catch (err: any) {
      showError('Lỗi xuất PowerPoint: ' + (err.message || ''));
    } finally {
      setExportingPptxExamId(null);
    }
  };

  const handleOpenQRScanner = async (exam: Exam) => {
    try {
      setActiveMenuExamId(null);
      const qList = await getExamQuestions(exam.id);
      if (!qList || qList.length === 0) {
        showError('Đề thi chưa có câu hỏi nào để quét phiếu.');
        return;
      }
      setPlickersScannerSession({ exam, questions: qList });
    } catch (err: any) {
      showError('Không thể tải câu hỏi: ' + (err.message || ''));
    }
  };

  const handleOpenPlickersPresentation = async (exam: Exam) => {
    try {
      setActiveMenuExamId(null);
      const qList = await getExamQuestions(exam.id);
      if (!qList || qList.length === 0) {
        showError('Đề thi chưa có câu hỏi nào để trình chiếu.');
        return;
      }
      setPlickersPresentationSession({ exam, questions: qList });
    } catch (err: any) {
      showError('Không thể tải câu hỏi: ' + (err.message || ''));
    }
  };

  const handleToggleShowScore = async (exam: Exam) => {
    setActiveMenuExamId(null);
    const nextShow = exam.showScoreAfterExam === false;
    try {
      await toggleExamShowScore(exam.id, nextShow);
      showSuccess(nextShow ? `Đã BẬT xem điểm thi trực tiếp cho "${exam.title}". Học sinh sẽ xem được điểm ngay sau khi nộp bài.` : `Đã TẮT xem điểm thi trực tiếp cho "${exam.title}" (chế độ bảo mật điểm).`);
      onRefreshExams();
    } catch (err) {
      console.error('Lỗi cập nhật xem điểm:', err);
      showError('Không thể cập nhật cấu hình xem điểm thi.');
    }
  };

  // Render 3-dot dropdown menu for a specific exam
  const renderRowDropdownMenu = (exam: Exam) => {
    const isMenuOpen = activeMenuExamId === exam.id;
    const isShuffled = exam.shuffleQuestions || exam.shuffleOptions;

    return (
      <div className="relative">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setActiveGradingMenuExamId(null);
            setActiveMenuExamId(isMenuOpen ? null : exam.id);
          }}
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          title="Tùy chọn khác (In đề, Xuất Word, PPTX, QR Plickers, OMR, Bảo mật...)"
          aria-label="Tùy chọn khác"
        >
          <MoreVertical className="w-4 h-4" />
        </button>

        {isMenuOpen && (
          <div className="absolute right-0 top-full mt-1 w-64 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 py-2 z-40 animate-in fade-in zoom-in-95 duration-100 text-xs divide-y divide-slate-100 dark:divide-slate-800">
            {/* Nhóm 0: Chấm tự luận, Xem bài làm & Xem điểm thi trực tiếp (Ưu tiên cao nhất) */}
            <div className="py-1 bg-slate-50/70 dark:bg-slate-800/40 rounded-t-xl">
              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); onViewResults(exam, 'students'); }}
                className="w-full px-3.5 py-2 text-left font-bold text-indigo-700 hover:bg-indigo-100/70 flex items-center gap-2 cursor-pointer transition-colors"
                title="Xem bài làm của học sinh gồm cả câu trắc nghiệm lẫn tự luận"
              >
                <FileText className="w-3.5 h-3.5 text-indigo-600" />
                <span>📄 Xem bài làm học sinh (cả TN &amp; TL)</span>
              </button>

              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); onViewResults(exam, 'essay_grading'); }}
                className="w-full px-3.5 py-2 text-left font-bold text-purple-700 hover:bg-purple-100/70 flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                <span>✍️ Chấm đề tự luận (AI &amp; Giáo viên)</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleShowScore(exam)}
                className={`w-full px-3.5 py-2 text-left font-bold flex items-center gap-2 cursor-pointer transition-colors ${
                  exam.showScoreAfterExam !== false
                    ? 'text-emerald-700 hover:bg-emerald-100/70'
                    : 'text-amber-700 hover:bg-amber-100/70'
                }`}
              >
                {exam.showScoreAfterExam !== false ? <Eye className="w-3.5 h-3.5 text-emerald-600" /> : <EyeOff className="w-3.5 h-3.5 text-amber-600" />}
                <span>
                  {exam.showScoreAfterExam !== false
                    ? '👁️ Xem điểm trực tiếp: Đang BẬT'
                    : '🔒 Xem điểm trực tiếp: Đang TẮT'}
                </span>
              </button>
            </div>

            {/* Nhóm 1: Xem & Chia sẻ */}
            <div className="py-1">
              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); setPreviewExam(exam); }}
                className="w-full px-3.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-slate-500" />
                <span>Xem trước đề thi</span>
              </button>

              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); setShareExamTarget(exam); }}
                className="w-full px-3.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5 text-teal-600" />
                <span>Chia sẻ link &amp; Mã QR</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenShuffledModal(exam)}
                className="w-full px-3.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5 text-indigo-600" />
                <span>Mã đề đảo &amp; Hoán vị</span>
              </button>
            </div>

            {/* Nhóm 2: PowerPoint & Phiếu trả lời QR Plickers */}
            <div className="py-1">
              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); setPptxExportModalExam(exam); }}
                className="w-full px-3.5 py-1.5 text-left font-medium text-amber-700 hover:bg-amber-50 flex items-center gap-2 cursor-pointer"
              >
                <Presentation className="w-3.5 h-3.5 text-amber-600" />
                <span>Xuất trình chiếu PowerPoint (.pptx)</span>
              </button>

              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); setQrPrintModalExam(exam); }}
                className="w-full px-3.5 py-1.5 text-left font-medium text-teal-700 hover:bg-teal-50 flex items-center gap-2 cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5 text-teal-600" />
                <span>In phiếu trả lời QR (Plickers A4)</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenQRScanner(exam)}
                className="w-full px-3.5 py-1.5 text-left font-medium text-emerald-700 hover:bg-emerald-50 flex items-center gap-2 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-emerald-600" />
                <span>Quét thẻ trực tiếp (Camera Plickers)</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenPlickersPresentation(exam)}
                className="w-full px-3.5 py-1.5 text-left font-medium text-indigo-700 hover:bg-indigo-50 flex items-center gap-2 cursor-pointer"
              >
                <Presentation className="w-3.5 h-3.5 text-indigo-600" />
                <span>Trình chiếu câu hỏi Plickers (Màn hình lớn)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveMenuExamId(null);
                  setPlickersOnlineSetupExam(exam);
                }}
                className="w-full px-3.5 py-1.5 text-left font-bold text-blue-700 hover:bg-blue-50 flex items-center gap-2 cursor-pointer"
              >
                <MonitorPlay className="w-3.5 h-3.5 text-blue-600" />
                <span>Plickers Online (Học sinh làm trên máy tính)</span>
              </button>
            </div>

            {/* Nhóm 3: In ấn & Xuất Word & Chấm OMR */}
            <div className="py-1">
              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); setWordExportModalExam(exam); }}
                className="w-full px-3.5 py-1.5 text-left font-medium text-blue-700 hover:bg-blue-50 flex items-center gap-2 cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5 text-blue-600" />
                <span>Xuất Đề thi &amp; Đáp án (Word .docx)</span>
              </button>

              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); setPrintTarget({ exam, mode: 'exam' }); }}
                className="w-full px-3.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-slate-500" />
                <span>In đề thi chuẩn A4</span>
              </button>

              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); setPrintTarget({ exam, mode: 'exam_with_omr' }); }}
                className="w-full px-3.5 py-1.5 text-left font-medium text-emerald-700 hover:bg-emerald-50 flex items-center gap-2 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-emerald-600" />
                <span>In đề kèm phiếu OMR (1:1)</span>
              </button>

              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); setPrintTarget({ exam, mode: 'bundle_codes' }); }}
                className="w-full px-3.5 py-1.5 text-left font-medium text-indigo-700 hover:bg-indigo-50 flex items-center gap-2 cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5 text-indigo-600" />
                <span>In bộ mã đề + OMR + Đáp án</span>
              </button>

              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); setPrintTarget({ exam, mode: 'answer_key' }); }}
                className="w-full px-3.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-slate-500" />
                <span>In đáp án chuẩn A4</span>
              </button>

              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); setOmrScannerSession({ exam, tab: 'print' }); }}
                className="w-full px-3.5 py-1.5 text-left font-medium text-sky-700 hover:bg-sky-50 flex items-center gap-2 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-sky-600" />
                <span>Tạo &amp; In phiếu chấm OMR (A4)</span>
              </button>

              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); setOmrScannerSession({ exam, tab: 'scan' }); }}
                className="w-full px-3.5 py-1.5 text-left font-medium text-emerald-700 hover:bg-emerald-50 flex items-center gap-2 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-emerald-600" />
                <span>Chấm thi OMR bằng Camera</span>
              </button>

              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); setOmrScannerSession({ exam, tab: 'manual' }); }}
                className="w-full px-3.5 py-1.5 text-left font-medium text-amber-700 hover:bg-amber-50 flex items-center gap-2 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-amber-600" />
                <span>Chấm thủ công phiếu thường</span>
              </button>

              <button
                type="button"
                onClick={() => handleRecalculateExam(exam)}
                disabled={recalculatingExamId === exam.id}
                className="w-full px-3.5 py-1.5 text-left font-medium text-indigo-700 hover:bg-indigo-50 flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-indigo-600 ${recalculatingExamId === exam.id ? 'animate-spin' : ''}`} />
                <span>Cập nhật lại điểm thi</span>
              </button>
            </div>

            {/* Nhóm 4: Cài đặt đề thi & Trạng thái */}
            <div className="py-1">
              <button
                type="button"
                onClick={() => handleOpenSecurityModal(exam)}
                className="w-full px-3.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
              >
                <Key className="w-3.5 h-3.5 text-amber-600" />
                <span>{exam.examCode ? `Đổi mã bảo mật (${exam.examCode})` : 'Đặt mã bảo mật đề thi'}</span>
              </button>

              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); setGoogleFormModalExam(exam); }}
                className="w-full px-3.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5 text-emerald-600" />
                <span>{exam.googleFormUrl ? 'Cài đặt Google Form' : '+ Tạo Google Form dự phòng'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleShuffle(exam)}
                className="w-full px-3.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
              >
                <Shuffle className={`w-3.5 h-3.5 ${isShuffled ? 'text-indigo-600' : 'text-slate-400'}`} />
                <span>{isShuffled ? 'Tắt chế độ trộn đề' : 'Bật chế độ trộn đề'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleTabWarning(exam)}
                className="w-full px-3.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
              >
                <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
                <span>{exam.enableTabWarning ? 'Tắt cảnh báo rời tab' : 'Bật cảnh báo rời tab'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleTrial(exam)}
                className="w-full px-3.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
              >
                <Star className="w-3.5 h-3.5 text-amber-500" />
                <span>{exam.isTrial ? 'Tắt chế độ thi thử tự do' : 'Bật thi thử tự do'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleTogglePin(exam)}
                className="w-full px-3.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
              >
                <Pin className={`w-3.5 h-3.5 ${exam.isPinned ? 'text-amber-500 fill-amber-500' : 'text-slate-400'}`} />
                <span>{exam.isPinned ? 'Bỏ ghim khỏi trang chủ' : 'Ghim đề lên trang chủ'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleHide(exam)}
                className="w-full px-3.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
              >
                {exam.isHidden ? <Eye className="w-3.5 h-3.5 text-slate-500" /> : <EyeOff className="w-3.5 h-3.5 text-slate-400" />}
                <span>{exam.isHidden ? 'Hiện lại đề thi' : 'Tạm ẩn đề thi'}</span>
              </button>

              <button
                type="button"
                onClick={() => { setActiveMenuExamId(null); setExamToDelete(exam); }}
                className="w-full px-3.5 py-1.5 text-left font-medium text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                <span>Xóa đề thi vĩnh viễn</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200" ref={menuContainerRef}>
      
      {/* Toast Alert (Soft Dark Mode friendly) */}
      {actionSuccess && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-emerald-950/70 dark:border-emerald-500/30 dark:text-emerald-200 rounded-xl text-xs flex items-center gap-2.5 shadow-xs animate-in slide-in-from-top-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-medium leading-relaxed">{actionSuccess}</span>
        </div>
      )}

      {actionError && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-950/70 dark:border-rose-500/30 dark:text-rose-200 rounded-xl text-xs flex items-center gap-2.5 shadow-xs animate-in slide-in-from-top-2">
          <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          <span className="font-medium leading-relaxed">{actionError}</span>
        </div>
      )}

      {/* Post-creation 3-in-1 Quick Workflow Banner (Soft Dark Mode) */}
      {(() => {
        const recentExam =
          recentlyCreatedTexExam ||
          (recentlyCreatedExamId ? exams.find((e) => e.id === recentlyCreatedExamId) || null : null);
        if (!recentExam) return null;
        return (
          <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-50 via-sky-50 to-indigo-50 dark:from-emerald-950/70 dark:via-slate-900/90 dark:to-slate-900/90 border border-emerald-200 dark:border-emerald-500/30 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-600/90 dark:bg-emerald-500/15 dark:border dark:border-emerald-500/30 text-white dark:text-emerald-300 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div className="space-y-0.5 min-w-0">
                <h4 className="text-sm font-bold text-slate-900 dark:text-emerald-200 break-words leading-snug">
                  Đã tạo đề thi &ldquo;{recentExam.title}&rdquo; ({recentExam.questionCount || 0} câu)
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Bạn có thể tạo phiếu chấm trắc nghiệm A4 và mở camera chấm thi OMR ngay cho đề này:
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setOmrScannerSession({ exam: recentExam, tab: 'print' })}
                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 dark:bg-sky-500/15 dark:hover:bg-sky-500/25 dark:text-sky-200 dark:border dark:border-sky-500/30 text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs cursor-pointer transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Tạo phiếu OMR (A4)</span>
              </button>
              <button
                type="button"
                onClick={() => setOmrScannerSession({ exam: recentExam, tab: 'scan' })}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 dark:text-emerald-200 dark:border dark:border-emerald-500/30 text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs cursor-pointer transition-colors"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Chấm thi OMR ngay</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecentlyCreatedTexExam(null);
                  if (onDismissRecentlyCreatedExam) onDismissRecentlyCreatedExam();
                }}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/80 cursor-pointer transition-colors"
                title="Đóng thông báo"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        );
      })()}

      {/* 1. Header Toolbar (Gọn gàng, chuẩn SaaS) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-black text-slate-900 leading-tight">
            Quản lý Ngân hàng Đề thi &amp; Kỳ thi
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Soạn đề, phân công lớp thi, theo dõi kết quả và xuất đề thi chuẩn Bộ GD&amp;ĐT
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Dedicated Chấm thi Utility Toggle Switch */}
          <div
            className={`inline-flex items-center gap-2.5 px-3 py-1.5 rounded-xl border text-xs transition-colors ${
              gradingEnabled
                ? 'bg-emerald-50/80 border-emerald-200 text-emerald-800 dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-200'
                : 'bg-slate-100 border-slate-200 text-slate-600 dark:bg-slate-800/80 dark:border-slate-700 dark:text-slate-300'
            }`}
            title="Bật/tắt tiện ích Chấm thi (OMR & Tự luận) đồng bộ với giao diện Học sinh"
          >
            <span className="font-semibold inline-flex items-center gap-1 whitespace-nowrap">
              {gradingEnabled ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              )}
              <span>Chấm thi</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={gradingEnabled}
              aria-label="Bật hoặc tắt tiện ích Chấm thi"
              onClick={handleToggleGradingUtility}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                gradingEnabled
                  ? 'bg-emerald-600/90 border-emerald-500/50 dark:bg-emerald-500/45 dark:border-emerald-400/50'
                  : 'bg-slate-300 border-slate-300 dark:bg-slate-700 dark:border-slate-600'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white dark:bg-slate-100 shadow-xs transition-transform ${
                  gradingEnabled ? 'translate-x-4' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowPinConfigModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:border-teal-500 hover:text-teal-700 bg-white text-slate-700 text-xs font-bold shadow-2xs transition-colors cursor-pointer"
            title="Cấu hình số lượng đề ghim, môn ghim và thứ tự ưu tiên trên trang chủ"
          >
            <Pin className="w-3.5 h-3.5 text-teal-600 fill-teal-600" />
            <span>Cấu hình ghim</span>
          </button>

          <button
            type="button"
            onClick={() => setShowScopeModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:border-slate-300 bg-white text-slate-700 text-xs font-bold shadow-2xs transition-colors cursor-pointer"
            title="Tùy chỉnh môn & khối đang giảng dạy"
          >
            <Settings2 className="w-3.5 h-3.5 text-indigo-600" />
            <span>Môn phụ trách</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSchoolSettingsModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:border-amber-400 hover:text-amber-800 bg-white text-slate-700 text-xs font-bold shadow-2xs transition-colors cursor-pointer"
            title="Cài đặt tên trường, Sở/Phòng GD và thang điểm mặc định"
          >
            <Building2 className="w-3.5 h-3.5 text-amber-600" />
            <span>Trường &amp; Điểm</span>
          </button>

          <button
            type="button"
            onClick={() => setShowTexUploadModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer active:scale-95"
            title="Nhập đề thi từ mã nguồn hoặc file .tex có công thức Toán KaTeX"
          >
            <FileCode className="w-4 h-4" />
            <span>+ Nhập đề LaTeX (.tex)</span>
          </button>

          <button
            type="button"
            onClick={onOpenWordUpload}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer active:scale-95"
          >
            <FileUp className="w-4 h-4" />
            <span>+ Nhập đề (Link / Word / PDF)</span>
          </button>
        </div>
      </div>

      {/* 2. Sleek Filter Bar (Tối giản, hỗ trợ lọc theo khối, môn kèm icon, tìm kiếm và chọn chế độ xem) */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs space-y-3">
        
        {/* Top filter row: Grade pills + Display Mode switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Grade filter pills with horizontal scroll */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider shrink-0 mr-1 flex items-center gap-1">
              <Filter className="w-3 h-3 text-slate-400" />
              Khối:
            </span>
            <button
              type="button"
              onClick={() => setSelectedGrade('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
                selectedGrade === 'all'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Tất cả
            </button>
            {allGrades.map(g => (
              <button
                key={`mgr-grade-${g}`}
                type="button"
                onClick={() => setSelectedGrade(g)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
                  selectedGrade === g
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Khối {g}
              </button>
            ))}
          </div>

          {/* 3 Display Mode Buttons */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start sm:self-auto border border-slate-200/60 shrink-0">
            <button
              type="button"
              onClick={() => handleSetDisplayMode('list')}
              className={`p-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                displayMode === 'list'
                  ? 'bg-white text-teal-700 shadow-2xs font-bold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Chế độ 1: Danh sách mỗi đề một dòng (Mặc định)"
            >
              <List className="w-4 h-4" />
              <span className="hidden sm:inline">1 dòng</span>
            </button>

            <button
              type="button"
              onClick={() => handleSetDisplayMode('table')}
              className={`p-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                displayMode === 'table'
                  ? 'bg-white text-teal-700 shadow-2xs font-bold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Chế độ 2: Dạng bảng"
            >
              <TableIcon className="w-4 h-4" />
              <span className="hidden sm:inline">Bảng</span>
            </button>

            <button
              type="button"
              onClick={() => handleSetDisplayMode('grid')}
              className={`p-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                displayMode === 'grid'
                  ? 'bg-white text-teal-700 shadow-2xs font-bold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Chế độ 3: Dạng thẻ lưới"
            >
              <LayoutGrid className="w-4 h-4" />
              <span className="hidden sm:inline">Lưới</span>
            </button>
          </div>
        </div>

        {/* Subject quick filter pills with distinctive icons */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none pt-2 border-t border-slate-100">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider shrink-0 mr-1 flex items-center gap-1">
            <Layers className="w-3 h-3 text-slate-400" />
            Môn học:
          </span>
          <button
            type="button"
            onClick={() => setSelectedSubject('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer flex items-center gap-1.5 ${
              selectedSubject === 'all'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-slate-400" />
            <span>Tất cả môn</span>
          </button>
          {availableSubjectNames.map(subName => {
            const meta = getSubjectMeta(subName);
            const isSelected = selectedSubject === subName;
            return (
              <button
                key={`mgr-sub-pill-${subName}`}
                type="button"
                onClick={() => setSelectedSubject(isSelected ? 'all' : subName)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                <span className={isSelected ? 'text-white' : ''}>{meta.icon}</span>
                <span>{subName}</span>
              </button>
            );
          })}
        </div>

        {/* Second filter row: Search, Status selector, Filter reset, Exam count */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-2 border-t border-slate-100">
          {/* Search box with quick clear button */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Tìm kiếm đề thi theo tên, mã đề hoặc môn học..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-8 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-teal-500 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600"
                title="Xóa tìm kiếm"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Status selector */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:outline-none text-slate-700 cursor-pointer"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="published">● Đang mở thi</option>
            <option value="draft">○ Bản nháp / Đang đóng</option>
            <option value="trial">⭐ Đề thi thử tự do</option>
            <option value="hidden">Đề đã bị ẩn ({hiddenExamsCount})</option>
          </select>

          {/* Reset Filters button if any filter is active */}
          {(selectedGrade !== 'all' || selectedSubject !== 'all' || statusFilter !== 'all' || searchQuery.trim() !== '') && (
            <button
              type="button"
              onClick={() => {
                setSelectedGrade('all');
                setSelectedSubject('all');
                setStatusFilter('all');
                setSearchQuery('');
              }}
              className="px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 border border-rose-200 rounded-xl transition-colors cursor-pointer shrink-0"
              title="Đặt lại tất cả bộ lọc về mặc định"
            >
              Đặt lại lọc
            </button>
          )}

          {/* Count tag */}
          <span className="text-xs font-bold text-slate-500 shrink-0 self-center hidden sm:inline bg-slate-100 px-2.5 py-1 rounded-lg">
            {filteredExams.length} / {statusFilter === 'hidden' ? hiddenExamsCount : visibleExamsList.length} đề thi
          </span>
        </div>

      </div>

      {/* 3. EXAMS LISTING (Tùy chọn chế độ xem: 1 dòng, Bảng, Lưới) */}

      {/* =================================================================== */}
      {/* CHẾ ĐỘ 1: MỖI ĐỀ 1 DÒNG (List mode - Mặc định)                     */}
      {/* =================================================================== */}
      {displayMode === 'list' && (
        <div className="space-y-2.5">
          {filteredExams.map((exam) => {
            const isShuffled = exam.shuffleQuestions || exam.shuffleOptions;
            const meta = getSubjectMeta(exam.subjectName);
            const routePath = `/bai-thi/${exam.slug || exam.id}`;

            const isGradingMenuOpen = activeGradingMenuExamId === exam.id;

            return (
              <div
                key={exam.id}
                className={`group bg-white hover:bg-slate-50/70 dark:hover:bg-slate-800/40 rounded-2xl border transition-all px-4 py-3.5 shadow-2xs hover:shadow-xs space-y-2.5 ${
                  exam.isHidden
                    ? 'opacity-60 border-dashed border-slate-300 dark:border-slate-700'
                    : `border-slate-200/90 dark:border-slate-800 ${meta.hoverBorder}`
                }`}
              >
                {/* Row 1: Compact Icon + Full Exam Title + Status Badges */}
                <div className="flex items-start gap-3">
                  <div
                    className={`w-9 h-9 rounded-lg ${meta.boxClass} flex items-center justify-center shrink-0 border mt-0.5`}
                  >
                    {meta.icon}
                  </div>

                  <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <h3
                      onClick={() => setPreviewExam(exam)}
                      className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-slate-100 hover:text-teal-700 dark:hover:text-emerald-300 cursor-pointer transition-colors break-words leading-snug flex-1 min-w-0"
                      title={exam.title}
                    >
                      {exam.title}
                    </h3>

                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTogglePublish(exam)}
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border cursor-pointer transition-colors whitespace-nowrap ${
                          exam.isPublished
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 dark:hover:bg-emerald-500/25'
                            : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                        }`}
                        title={
                          exam.isPublished
                            ? 'Đang mở thi. Bấm để đóng.'
                            : 'Đang đóng/nháp. Bấm để mở.'
                        }
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            exam.isPublished ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-slate-400'
                          }`}
                        />
                        <span>{exam.isPublished ? 'Đang mở' : 'Bản nháp'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleShowScore(exam)}
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border cursor-pointer transition-colors whitespace-nowrap ${
                          exam.showScoreAfterExam !== false
                            ? 'bg-emerald-50/70 text-emerald-700 border-emerald-200/80 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/25'
                            : 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/25'
                        }`}
                        title={
                          exam.showScoreAfterExam !== false
                            ? 'Xem điểm trực tiếp đang BẬT. Học sinh xem điểm ngay sau khi nộp bài. Bấm để tắt.'
                            : 'Xem điểm trực tiếp đang TẮT (bảo mật điểm). Bấm để bật.'
                        }
                      >
                        {exam.showScoreAfterExam !== false ? (
                          <Eye className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <EyeOff className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                        )}
                        <span>
                          {exam.showScoreAfterExam !== false ? 'Xem điểm' : 'Bảo mật'}
                        </span>
                      </button>

                      {exam.examCode && (
                        <span className="text-[11px] font-mono font-semibold text-rose-700 bg-rose-50 border border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/25 px-1.5 py-0.5 rounded-md whitespace-nowrap">
                          Mã {exam.examCode}
                        </span>
                      )}

                      {isShuffled && (
                        <span
                          className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:border-indigo-500/25 px-1.5 py-0.5 rounded-md inline-flex items-center gap-1 whitespace-nowrap"
                          title="Đề thi có bật trộn câu hỏi / đáp án"
                        >
                          <Shuffle className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                          <span>Trộn đề</span>
                        </span>
                      )}

                      {exam.isPinned && (
                        <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/25 px-1.5 py-0.5 rounded-md inline-flex items-center gap-1 whitespace-nowrap">
                          <Pin className="w-3 h-3 text-amber-500 fill-amber-500" />
                          <span>Ghim</span>
                        </span>
                      )}

                      {exam.isTrial && (
                        <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/25 px-1.5 py-0.5 rounded-md inline-flex items-center gap-1 whitespace-nowrap">
                          <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                          <span>Thi thử</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Row 2: Left Metadata + Right Compact Action Buttons with Dropdown */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-col md:flex-row md:items-center justify-between gap-2.5 pl-0 sm:pl-12">
                  {/* Left: Concise Metadata */}
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 flex-wrap tabular-nums min-w-0">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">{meta.name}</span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="font-medium text-slate-600 dark:text-slate-300">Khối {exam.grade || '?'}</span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3 text-slate-400" />
                      <span>{exam.durationMinutes} phút</span>
                    </span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="inline-flex items-center gap-1">
                      <BookOpen className="w-3 h-3 text-slate-400" />
                      <span>{exam.questionCount || 0} câu</span>
                    </span>
                    {exam.classIds && exam.classIds.length > 0 && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                        <span className="text-slate-500 dark:text-slate-400 truncate max-w-[160px]">
                          Lớp {exam.classIds.join(', ')}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPreviewExam(exam)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-emerald-300 hover:underline cursor-pointer whitespace-nowrap"
                        title={`Xem đề thi (${routePath})`}
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Mở bài thi</span>
                      </button>
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const url = getDynamicRouteUrl('bai-thi', exam.slug || exam.id);
                          const ok = await copyToClipboard(url);
                          if (ok) {
                            showSuccess(`Đã sao chép liên kết: ${routePath}`);
                          }
                        }}
                        className="p-1 rounded-md text-slate-400 hover:text-teal-700 dark:hover:text-emerald-300 hover:bg-teal-50 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                        title={`Sao chép liên kết bài thi (${routePath})`}
                        aria-label="Sao chép liên kết bài thi"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    </span>
                  </div>

                  {/* Right: Compact Action Controls */}
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    {/* Grouped Secondary Dropdown: Thao tác / Chấm & OMR */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMenuExamId(null);
                          setActiveGradingMenuExamId(isGradingMenuOpen ? null : exam.id);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                          gradingEnabled
                            ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 dark:text-emerald-300 dark:border-emerald-500/30'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-400 dark:border-slate-700'
                        }`}
                        title="Mở nhóm tiện ích Chấm & OMR"
                      >
                        {gradingEnabled ? (
                          <Camera className="w-3.5 h-3.5" />
                        ) : (
                          <Lock className="w-3 h-3" />
                        )}
                        <span>Chấm &amp; OMR</span>
                        <ChevronDown className="w-3 h-3" />
                      </button>

                      {isGradingMenuOpen && (
                        <div className="absolute right-0 top-full mt-1 w-56 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 py-1.5 z-40 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveGradingMenuExamId(null);
                              setOmrScannerSession({ exam, tab: 'print' });
                            }}
                            className="w-full px-3 py-2 text-left font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-500/10 flex items-center gap-2 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Tạo &amp; In phiếu OMR (A4)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveGradingMenuExamId(null);
                              setOmrScannerSession({ exam, tab: 'scan' });
                            }}
                            className="w-full px-3 py-2 text-left font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 flex items-center gap-2 cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>Chấm OMR bằng Camera</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveGradingMenuExamId(null);
                              onViewResults(exam, 'essay_grading');
                            }}
                            className="w-full px-3 py-2 text-left font-medium text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-500/10 flex items-center gap-2 cursor-pointer"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Chấm tự luận (AI &amp; GV)</span>
                          </button>
                          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                          <button
                            type="button"
                            onClick={() => {
                              setActiveGradingMenuExamId(null);
                              setPlickersOnlineSetupExam(exam);
                            }}
                            className="w-full px-3 py-2 text-left font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-500/10 flex items-center gap-2 cursor-pointer"
                          >
                            <MonitorPlay className="w-3.5 h-3.5" />
                            <span>Plickers Online (Phòng máy)</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onViewResults(exam, 'students')}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 dark:text-indigo-300 dark:border-indigo-500/30 transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      title="Xem chi tiết toàn bộ bài làm của học sinh"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Bài làm</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onViewResults(exam, 'by_class')}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-teal-600 hover:bg-teal-700 dark:bg-teal-500/20 dark:hover:bg-teal-500/30 dark:text-teal-200 dark:border dark:border-teal-500/30 text-white transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      title="Xem chi tiết điểm số, xếp hạng và thống kê"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>Thống kê</span>
                    </button>

                    {onEditExam && (
                      <button
                        type="button"
                        onClick={() => onEditExam(exam)}
                        className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer flex items-center justify-center shrink-0"
                        title="Chỉnh sửa nội dung đề thi & câu hỏi"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShareExamTarget(exam)}
                      className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-teal-600 dark:hover:text-teal-300 hover:bg-teal-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer flex items-center justify-center shrink-0"
                      title="Chia sẻ đường dẫn & mã QR làm bài thi"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>

                    {renderRowDropdownMenu(exam)}
                  </div>
                </div>
              </div>
            );
          })}

          {filteredExams.length === 0 && (
            <div className="p-10 text-center bg-white rounded-2xl border border-dashed border-slate-200 text-slate-400 space-y-2">
              <BookOpen className="w-8 h-8 mx-auto text-slate-300" />
              <p className="text-xs font-semibold text-slate-600">
                Không tìm thấy đề thi nào phù hợp với bộ lọc hiện tại.
              </p>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* CHẾ ĐỘ 2: DẠNG BẢNG (Table mode)                                   */}
      {/* =================================================================== */}
      {displayMode === 'table' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-3.5">Tên đề thi</th>
                  <th className="py-3 px-3">Môn học</th>
                  <th className="py-3 px-3">Khối</th>
                  <th className="py-3 px-3">Thời gian</th>
                  <th className="py-3 px-3">Số câu</th>
                  <th className="py-3 px-3">Trạng thái</th>
                  <th className="py-3 px-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredExams.map((exam) => {
                  const meta = getSubjectMeta(exam.subjectName);
                  const routePath = `/bai-thi/${exam.slug || exam.id}`;
                  return (
                    <tr
                      key={`mgr-table-${exam.id}`}
                      className="hover:bg-slate-50/70 border-b border-slate-200/80 transition-colors"
                    >
                      <td className="py-3 px-3.5">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-8 h-8 rounded-lg ${meta.boxClass} flex items-center justify-center shrink-0 border`}
                          >
                            {meta.icon}
                          </div>
                          <div className="min-w-0 max-w-md lg:max-w-lg">
                            <span
                              onClick={() => setPreviewExam(exam)}
                              className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 hover:text-teal-700 dark:hover:text-emerald-300 cursor-pointer line-clamp-2 leading-snug"
                              title={exam.title}
                            >
                              {exam.title}
                            </span>
                            <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500">
                              <button
                                type="button"
                                onClick={() => setPreviewExam(exam)}
                                className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline cursor-pointer whitespace-nowrap"
                                title={`Mở bài thi (${routePath})`}
                              >
                                <ExternalLink className="w-2.5 h-2.5" />
                                <span>Mở bài thi</span>
                              </button>
                              <button
                                type="button"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  const url = getDynamicRouteUrl('bai-thi', exam.slug || exam.id);
                                  const ok = await copyToClipboard(url);
                                  if (ok) showSuccess(`Đã sao chép liên kết: ${routePath}`);
                                }}
                                className="inline-flex items-center gap-1 text-slate-500 hover:text-teal-700 cursor-pointer whitespace-nowrap"
                                title={`Sao chép đường dẫn bài thi (${routePath})`}
                              >
                                <Copy className="w-2.5 h-2.5" />
                                <span>Sao chép</span>
                              </button>
                              {exam.classIds && exam.classIds.length > 0 && (
                                <span className="text-slate-400 truncate">
                                  · Lớp {exam.classIds.join(', ')}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-xs font-semibold text-slate-700 whitespace-nowrap">
                        {exam.subjectName || 'Chung'}
                      </td>

                      <td className="py-3 px-3 text-xs font-medium text-slate-600 whitespace-nowrap tabular-nums">
                        Khối {exam.grade || '?'}
                      </td>

                      <td className="py-3 px-3 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                        {exam.durationMinutes} phút
                      </td>

                      <td className="py-3 px-3 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                        {exam.questionCount || 0} câu
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleTogglePublish(exam)}
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md cursor-pointer whitespace-nowrap ${
                              exam.isPublished
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {exam.isPublished ? 'Đang mở' : 'Bản nháp'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleShowScore(exam)}
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md cursor-pointer flex items-center gap-0.5 whitespace-nowrap ${
                              exam.showScoreAfterExam !== false
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-amber-50 text-amber-700 border border-amber-200'
                            }`}
                            title={
                              exam.showScoreAfterExam !== false
                                ? 'Xem điểm trực tiếp: BẬT'
                                : 'Xem điểm trực tiếp: TẮT'
                            }
                          >
                            {exam.showScoreAfterExam !== false ? (
                              <Eye className="w-2.5 h-2.5 text-emerald-600" />
                            ) : (
                              <EyeOff className="w-2.5 h-2.5 text-amber-600" />
                            )}
                            <span>
                              {exam.showScoreAfterExam !== false ? 'Điểm: Bật' : 'Điểm: Tắt'}
                            </span>
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setOmrScannerSession({ exam, tab: 'print' })}
                            className="px-2 py-1.5 rounded-lg text-xs font-semibold bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 dark:bg-sky-500/15 dark:hover:bg-sky-500/25 dark:text-sky-300 dark:border-sky-500/30 transition-all inline-flex items-center gap-1 shadow-2xs cursor-pointer whitespace-nowrap"
                            title="Tạo & In phiếu trả lời OMR A4 cho đề này"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span className="hidden lg:inline">Phiếu OMR</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setOmrScannerSession({ exam, tab: 'scan' })}
                            className="px-2 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 dark:text-emerald-300 dark:border-emerald-500/30 transition-all inline-flex items-center gap-1 shadow-2xs cursor-pointer whitespace-nowrap"
                            title="Chấm phiếu OMR bằng Camera"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span className="hidden lg:inline">Chấm OMR</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onViewResults(exam, 'students')}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 dark:text-indigo-300 dark:border-indigo-500/30 transition-all inline-flex items-center gap-1 shadow-2xs whitespace-nowrap"
                            title="Xem bài làm đầy đủ của học sinh (gồm cả trắc nghiệm và tự luận)"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span className="hidden md:inline">Bài làm</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onViewResults(exam, 'essay_grading')}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 dark:bg-purple-500/15 dark:hover:bg-purple-500/25 dark:text-purple-300 dark:border-purple-500/30 transition-all inline-flex items-center gap-1 shadow-2xs whitespace-nowrap"
                            title="Chấm bài tự luận học sinh & AI chấm tự động"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span className="hidden md:inline">Chấm tự luận</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onViewResults(exam, 'by_class')}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-teal-600 hover:bg-teal-700 dark:bg-emerald-600/85 dark:hover:bg-emerald-600 text-white transition-all inline-flex items-center gap-1 shadow-2xs whitespace-nowrap"
                            title="Xem chi tiết thống kê và phổ điểm"
                          >
                            <BarChart3 className="w-3.5 h-3.5" />
                            <span>Thống kê</span>
                          </button>
                          {onEditExam && (
                            <button
                              type="button"
                              onClick={() => onEditExam(exam)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 border border-slate-200 transition-colors"
                              title="Sửa đề"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {renderRowDropdownMenu(exam)}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {filteredExams.length === 0 && (
            <div className="p-10 text-center text-slate-400 text-xs">
              Không tìm thấy đề thi phù hợp.
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* CHẾ ĐỘ 3: DẠNG THẺ LƯỚI GỌN (Grid card mode)                       */}
      {/* =================================================================== */}
      {displayMode === 'grid' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredExams.map((exam) => {
            const meta = getSubjectMeta(exam.subjectName);
            const routePath = `/bai-thi/${exam.slug || exam.id}`;
            return (
              <div
                key={`mgr-grid-${exam.id}`}
                className={`group bg-white hover:bg-slate-50/60 rounded-2xl border p-4 shadow-2xs hover:shadow-xs transition-all flex flex-col justify-between gap-3.5 ${
                  exam.isHidden
                    ? 'opacity-60 border-dashed border-slate-300'
                    : `border-slate-200/90 ${meta.hoverBorder}`
                }`}
              >
                <div className="space-y-3">
                  {/* Top Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl ${meta.boxClass} flex items-center justify-center shrink-0 border`}
                      >
                        {meta.icon}
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-slate-900 block leading-tight truncate">
                          {meta.name}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          Khối {exam.grade || '?'} · {exam.durationMinutes}p ·{' '}
                          {exam.questionCount || 0} câu
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTogglePublish(exam)}
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border cursor-pointer transition-colors whitespace-nowrap ${
                          exam.isPublished
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                            : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                        }`}
                      >
                        {exam.isPublished ? 'Đang mở' : 'Nháp'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleShowScore(exam)}
                        className={`p-1 rounded-md border cursor-pointer transition-colors ${
                          exam.showScoreAfterExam !== false
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                            : 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                        }`}
                        title={
                          exam.showScoreAfterExam !== false
                            ? 'Xem điểm trực tiếp: BẬT (bấm để tắt)'
                            : 'Bảo mật điểm: TẮT xem điểm (bấm để bật)'
                        }
                      >
                        {exam.showScoreAfterExam !== false ? (
                          <Eye className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-amber-600" />
                        )}
                      </button>

                      {renderRowDropdownMenu(exam)}
                    </div>
                  </div>

                  {/* Title */}
                  <h3
                    onClick={() => setPreviewExam(exam)}
                    className="font-bold text-sm text-slate-900 group-hover:text-teal-700 cursor-pointer line-clamp-2 leading-snug transition-colors"
                    title={exam.title}
                  >
                    {exam.title}
                  </h3>

                  {/* Compact Link Bar (Replaces raw /bai-thi URL string) */}
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 pt-0.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => setPreviewExam(exam)}
                        className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:text-teal-900 hover:underline cursor-pointer whitespace-nowrap"
                        title={`Xem trước & mở bài thi (${routePath})`}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Mở bài thi</span>
                      </button>
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const url = getDynamicRouteUrl('bai-thi', exam.slug || exam.id);
                          const ok = await copyToClipboard(url);
                          if (ok) showSuccess(`Đã sao chép: ${routePath}`);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-teal-50 text-slate-600 hover:text-teal-700 border border-slate-200 hover:border-teal-200 cursor-pointer transition-colors whitespace-nowrap"
                        title={`Sao chép đường dẫn bài thi (${routePath})`}
                      >
                        <Copy className="w-3 h-3" />
                        <span>Sao chép link</span>
                      </button>
                    </div>
                    {exam.examCode && (
                      <span className="text-[11px] font-mono font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded-md shrink-0">
                        Mã {exam.examCode}
                      </span>
                    )}
                  </div>
                </div>

                {/* Balanced Footer Actions */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setOmrScannerSession({ exam, tab: 'print' })}
                      className="h-8 px-2 rounded-lg text-sky-800 bg-sky-50 hover:bg-sky-100 border border-sky-200 dark:bg-sky-500/15 dark:hover:bg-sky-500/25 dark:text-sky-300 dark:border-sky-500/30 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      title="Tạo & In phiếu trả lời OMR A4"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>OMR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOmrScannerSession({ exam, tab: 'scan' })}
                      className="h-8 px-2 rounded-lg text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 dark:text-emerald-300 dark:border-emerald-500/30 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      title="Chấm thi OMR bằng Camera"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Chấm</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onViewResults(exam, 'essay_grading')}
                      className="h-8 px-2 rounded-lg text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 dark:bg-purple-500/15 dark:hover:bg-purple-500/25 dark:text-purple-300 dark:border-purple-500/30 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      title="Chấm bài tự luận học sinh & AI chấm tự động"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Tự luận</span>
                    </button>
                    {onEditExam && (
                      <button
                        type="button"
                        onClick={() => onEditExam(exam)}
                        className="h-8 w-8 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 border border-slate-200 dark:border-slate-700 dark:text-slate-400 dark:hover:text-indigo-300 dark:hover:bg-indigo-500/15 flex items-center justify-center shrink-0"
                        title="Sửa đề thi"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShareExamTarget(exam)}
                      className="h-8 w-8 rounded-lg text-slate-500 hover:text-teal-600 hover:bg-teal-50 border border-slate-200 dark:border-slate-700 dark:text-slate-400 dark:hover:text-emerald-300 dark:hover:bg-emerald-500/15 flex items-center justify-center shrink-0"
                      title="Chia sẻ link & mã QR"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onViewResults(exam, 'students')}
                    className="h-8 px-3 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500/85 dark:hover:bg-indigo-500 text-white transition-all inline-flex items-center gap-1.5 shadow-2xs shrink-0 whitespace-nowrap cursor-pointer"
                    title="Xem chi tiết bài làm & điểm thi"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Bài làm</span>
                  </button>
                </div>
              </div>
            );
          })}

          {filteredExams.length === 0 && (
            <div className="col-span-full p-10 text-center bg-white rounded-2xl border border-dashed border-slate-200 text-slate-400">
              Không tìm thấy đề thi phù hợp.
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* 4. MODALS & SUB-COMPONENTS                                         */}
      {/* =================================================================== */}

      {/* Teacher Teaching Scope Modal */}
      <TeacherScopeModal
        isOpen={showScopeModal}
        onClose={() => setShowScopeModal(false)}
        currentScope={teacherScope}
        onSaveScope={(newScope: TeacherScopeConfig) => {
          setTeacherScope(newScope);
          showSuccess('Đã cập nhật phạm vi môn & khối giảng dạy thành công!');
        }}
      />

      {/* Shuffled Exam Export Modal */}
      {shuffledModalExam && (
        <ShuffledExamExportModal
          isOpen={shuffledModalExam !== null}
          exam={shuffledModalExam}
          questions={shuffledModalQuestions}
          onClose={() => {
            setShuffledModalExam(null);
            setShuffledModalQuestions([]);
          }}
        />
      )}

      {/* Exam Preview Modal */}
      {previewExam && (
        <ExamPreviewModal
          isOpen={previewExam !== null}
          exam={previewExam}
          onClose={() => setPreviewExam(null)}
          onEditExam={(exam) => {
            setPreviewExam(null);
            if (onEditExam) onEditExam(exam);
          }}
          onOpenOMRSheet={(exam) => setOmrScannerSession({ exam, tab: 'print' })}
          onOpenOMRScanner={(exam) => setOmrScannerSession({ exam, tab: 'scan' })}
        />
      )}

      {/* Share Exam Modal */}
      {shareExamTarget && (
        <ShareExamModal
          isOpen={shareExamTarget !== null}
          exam={shareExamTarget}
          onClose={() => setShareExamTarget(null)}
        />
      )}

      {/* Exam Print (A4) Modal */}
      {printTarget && (
        <ExamPrintModal
          isOpen={printTarget !== null}
          exam={printTarget.exam}
          mode={printTarget.mode}
          onClose={() => setPrintTarget(null)}
        />
      )}

      {/* School & Default Scoring Modal */}
      <SchoolSettingsModal
        isOpen={showSchoolSettingsModal}
        onClose={() => setShowSchoolSettingsModal(false)}
        onSaved={() => showSuccess('Đã lưu cấu hình trường học và thang điểm mặc định!')}
      />

      {/* OMR Scanner & Sheet Generator Modal */}
      {omrScannerSession && (
        <OMRScannerModal
          isOpen={Boolean(omrScannerSession)}
          exam={omrScannerSession.exam}
          initialTab={omrScannerSession.tab}
          classes={classes}
          onClose={() => setOmrScannerSession(null)}
          onGradedSuccess={() => {
            onRefreshExams();
            showSuccess('Đã cập nhật kết quả chấm bài OMR vào cơ sở dữ liệu!');
          }}
        />
      )}

      {/* Exam Security Code Modal */}
      {securityModalExam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                    <Key className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Thiết lập mã bảo mật đề thi</h3>
                    <p className="text-[11px] text-slate-500 truncate max-w-[240px]">{securityModalExam.title}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSecurityModalExam(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <label className="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isSecurityEnabled}
                    onChange={(e) => setIsSecurityEnabled(e.target.checked)}
                    className="w-4 h-4 text-indigo-600 rounded"
                  />
                  <div className="text-xs">
                    <p className="font-bold text-slate-800">Yêu cầu mã bảo mật khi vào thi</p>
                    <p className="text-[11px] text-slate-500">
                      Học sinh phải nhập đúng mã bảo mật này để được phép mở đề thi.
                    </p>
                  </div>
                </label>

                {isSecurityEnabled && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 block">
                      Mã bảo mật (Security Code):
                    </label>
                    <input
                      type="text"
                      value={securityExamCode}
                      onChange={(e) => setSecurityExamCode(e.target.value.toUpperCase())}
                      placeholder="Ví dụ: TOAN6-GK1, MATH-2025"
                      className="w-full px-3.5 py-2 text-xs font-mono font-bold uppercase tracking-wider bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSecurityModalExam(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={isSavingSecurity || (isSecurityEnabled && !securityExamCode.trim())}
                  onClick={handleSaveSecurityCode}
                  className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs shadow-md transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingSecurity ? 'Đang lưu...' : 'Lưu thiết lập bảo mật'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Exam Confirmation Modal */}
      <ConfirmModal
        isOpen={examToDelete !== null}
        title={`Xóa đề thi "${examToDelete?.title}"?`}
        message="Hành động này sẽ xóa vĩnh viễn đề thi, toàn bộ câu hỏi và các kết quả liên quan. Thao tác không thể hoàn tác."
        confirmText="Xóa đề thi"
        onConfirm={confirmDelete}
        onCancel={() => setExamToDelete(null)}
      />

      {/* Google Form Integration Modal */}
      {googleFormModalExam && (
        <GoogleFormModal
          isOpen={Boolean(googleFormModalExam)}
          onClose={() => setGoogleFormModalExam(null)}
          exam={googleFormModalExam}
          onExamUpdated={onRefreshExams}
        />
      )}

      {/* Pinned Exams Homepage Configuration Modal */}
      <PinnedExamsConfigModal
        isOpen={showPinConfigModal}
        onClose={() => setShowPinConfigModal(false)}
        exams={visibleExamsList}
        subjects={subjects}
        currentSettings={homepageSettings}
        onSaved={(newSettings) => {
          setHomepageSettings(newSettings);
          showSuccess('Đã cập nhật cấu hình đề ghim trang chủ thành công!');
          onRefreshExams();
        }}
      />

      {/* LaTeX (.tex) Upload Modal */}
      <TexExamUploadModal
        isOpen={showTexUploadModal}
        onClose={() => setShowTexUploadModal(false)}
        subjects={subjects}
        classes={classes}
        onUploadSuccess={(newExam) => {
          setRecentlyCreatedTexExam(newExam);
          onRefreshExams();
          showSuccess(`Đã tạo đề thi từ file LaTeX: "${newExam.title}"!`);
        }}
      />

      {/* QR Plickers Response Card Printable Modal */}
      {qrPrintModalExam && (
        <QRCardPrintModal
          isOpen={Boolean(qrPrintModalExam)}
          classes={classes}
          onClose={() => setQrPrintModalExam(null)}
        />
      )}

      {/* QR Plickers Live Scanner Modal */}
      {qrScannerModalSession && (
        <QRExamScannerModal
          isOpen={Boolean(qrScannerModalSession)}
          exam={qrScannerModalSession.exam}
          questions={qrScannerModalSession.questions}
          classes={classes}
          onClose={() => setQrScannerModalSession(null)}
          onSaveResults={() => {
            showSuccess('Đã lưu kết quả quét phiếu trực tiếp thành công!');
            onRefreshExams();
          }}
        />
      )}

      {/* Plickers Live Camera Scanner View */}
      {plickersScannerSession && (
        <PlickersScannerView
          exam={plickersScannerSession.exam}
          questions={plickersScannerSession.questions}
          classes={classes}
          onClose={() => setPlickersScannerSession(null)}
          onOpenPresentation={() => {
            const target = plickersScannerSession;
            setPlickersScannerSession(null);
            setPlickersPresentationSession(target);
          }}
        />
      )}

      {/* Plickers Live Presentation View */}
      {plickersPresentationSession && (
        <PlickersPresentationView
          exam={plickersPresentationSession.exam}
          questions={plickersPresentationSession.questions}
          classes={classes}
          onClose={() => setPlickersPresentationSession(null)}
          onOpenScanner={() => {
            const target = plickersPresentationSession;
            setPlickersPresentationSession(null);
            setPlickersScannerSession(target);
          }}
        />
      )}

      {/* Word (.docx) Custom Export Modal */}
      {wordExportModalExam && (
        <WordExportModal
          isOpen={Boolean(wordExportModalExam)}
          exam={wordExportModalExam}
          onClose={() => setWordExportModalExam(null)}
        />
      )}

      {/* PowerPoint (.pptx) Presentation Export Modal */}
      {pptxExportModalExam && (
        <PowerPointExportModal
          isOpen={Boolean(pptxExportModalExam)}
          exam={pptxExportModalExam}
          onClose={() => setPptxExportModalExam(null)}
          onOpenWordExport={() => {
            const targetExam = pptxExportModalExam;
            setPptxExportModalExam(null);
            setWordExportModalExam(targetExam);
          }}
          onOpenPdfPrint={() => {
            const targetExam = pptxExportModalExam;
            setPptxExportModalExam(null);
            setPrintTarget({ exam: targetExam, mode: 'exam' });
          }}
        />
      )}
      {/* Plickers Online Setup Modal launched from Exam Manager */}
      {plickersOnlineSetupExam && (
        <PlickersOnlineSetupModal
          isOpen={Boolean(plickersOnlineSetupExam)}
          exams={exams}
          classes={classes}
          initialExamId={plickersOnlineSetupExam.id}
          teacherId={user?.uid || 'teacher_local'}
          teacherName={profile?.displayName || user?.displayName || 'Giáo viên'}
          onClose={() => setPlickersOnlineSetupExam(null)}
          onRoomCreated={(room) => {
            setPlickersOnlineSetupExam(null);
            setPlickersOnlineActiveRoomCode(room.roomCode);
          }}
        />
      )}

      {/* Plickers Online Live Teacher Control Overlay */}
      {plickersOnlineActiveRoomCode && (
        <div className="fixed inset-0 z-50 bg-slate-100 overflow-y-auto p-3 sm:p-5">
          <div className="max-w-7xl mx-auto">
            <PlickersOnlineTeacherControl
              roomCode={plickersOnlineActiveRoomCode}
              onBack={() => setPlickersOnlineActiveRoomCode(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
};
