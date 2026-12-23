import React, { useState, useEffect, useMemo } from 'react';
import { 
  BookOpen, 
  Clock, 
  Users, 
  GraduationCap, 
  Search, 
  KeyRound, 
  Play, 
  Pin, 
  Settings2, 
  List, 
  Table as TableIcon, 
  LayoutGrid, 
  ArrowUpDown, 
  Filter, 
  Sparkles, 
  ShieldCheck, 
  AlertCircle,
  ChevronRight,
  Layers,
  CheckCircle2,
  Lock,
  FileUp,
  Library,
  Building2,
  MonitorPlay,
  Music
} from 'lucide-react';

import { useAuth } from '../../context/AuthContext';
import { 
  Exam, 
  Question, 
  SchoolClass, 
  Subject, 
  HomepageSettings, 
  DEFAULT_HOMEPAGE_SETTINGS,
  ExamDisplayMode 
} from '../../types';
import { 
  getExamQuestions, 
  togglePinExam, 
  startOrCreateAttempt,
  getHomepageSettings,
  saveHomepageSettings
} from '../../services/db';
import { ConfirmModal } from '../common/ConfirmModal';
import { ShareExamModal } from '../common/ShareExamModal';
import { SecureExamStudentSelectModal } from '../common/SecureExamStudentSelectModal';
import { ExamCard } from './ExamCard';
import { PinnedExamsConfigModal } from './PinnedExamsConfigModal';
import { FeaturedStudyPostsSection } from './FeaturedStudyPostsSection';
import { VanNgheQuickSettingsModal } from '../vannghe/VanNgheQuickSettingsModal';

interface HomeLandingProps {
  exams: Exam[];
  classes: SchoolClass[];
  subjects: Subject[];
  onNavigateTab: (tab: string) => void;
  onOpenWordUpload: () => void;
  onOpenSchoolSettings?: () => void;
  onSelectExamToTake?: (exam: Exam, questions: Question[]) => void;
  onEditExam?: (exam: Exam) => void;
  onDeleteExam?: (exam: Exam) => void;
  onRefreshExams?: () => void;
  onDirectStartExam?: (exam: Exam, questions: Question[], attempt: any) => void;
}

// Helper to extract numeric grade for ascending sorting (6 -> 7 -> 8 -> 9 -> 10 -> 11 -> 12)
export const parseGradeNumber = (gradeStr?: string | number): number => {
  if (gradeStr === undefined || gradeStr === null) return 999;
  const num = parseInt(String(gradeStr).replace(/\D/g, ''), 10);
  return isNaN(num) ? 999 : num;
};

export const HomeLanding: React.FC<HomeLandingProps> = ({
  exams,
  classes,
  subjects,
  onNavigateTab,
  onOpenWordUpload,
  onOpenSchoolSettings,
  onSelectExamToTake,
  onEditExam,
  onDeleteExam,
  onRefreshExams,
  onDirectStartExam
}) => {
  const { user, profile, activeRole } = useAuth();

  // Free trial / exam code input state
  const [examCodeInput, setExamCodeInput] = useState<string>('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [loadingExamId, setLoadingExamId] = useState<string | null>(null);

  // Modals & Action Targets
  const [examToDelete, setExamToDelete] = useState<Exam | null>(null);
  const [shareExamTarget, setShareExamTarget] = useState<Exam | null>(null);
  const [secureExamForRoster, setSecureExamForRoster] = useState<Exam | null>(null);
  const [pinActionSuccess, setPinActionSuccess] = useState<string | null>(null);
  const [showPinConfigModal, setShowPinConfigModal] = useState(false);
  const [showVanNgheSettingsModal, setShowVanNgheSettingsModal] = useState(false);

  // Homepage Settings from Firestore (siteSettings/homepage)
  const [homepageSettings, setHomepageSettings] = useState<HomepageSettings>(DEFAULT_HOMEPAGE_SETTINGS);

  // Display Mode ('list' | 'table' | 'grid') with localStorage persistence
  const [displayMode, setDisplayMode] = useState<ExamDisplayMode>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('edutest_display_mode');
      if (saved === 'table' || saved === 'grid' || saved === 'list') {
        return saved;
      }
    }
    return 'list'; // Default is single-line list
  });

  const handleSetDisplayMode = (mode: ExamDisplayMode) => {
    setDisplayMode(mode);
    if (typeof window !== 'undefined') {
      localStorage.setItem('edutest_display_mode', mode);
    }
  };

  // Search & Filters for unpinned exams
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGradeFilter, setSelectedGradeFilter] = useState<string>('all');
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'name_asc' | 'grade_asc' | 'subject_asc'>('newest');

  // Load Homepage Settings from DB
  useEffect(() => {
    getHomepageSettings(true).then(st => {
      setHomepageSettings(st);
    }).catch(err => {
      console.warn('Load homepage settings note:', err);
    });

    const handleSettingsUpdated = (e: any) => {
      if (e.detail) {
        setHomepageSettings(e.detail);
      }
    };
    window.addEventListener('edutest:homepage_settings_updated', handleSettingsUpdated);
    return () => window.removeEventListener('edutest:homepage_settings_updated', handleSettingsUpdated);
  }, []);

  // Check if current active view role is an authorized teacher or admin
  const isPrivilegedStaff = activeRole === 'admin' || activeRole === 'teacher';

  // Determine if user can edit or delete a specific exam
  const canManageExam = (exam: Exam) => {
    if (!user) return false;
    if (isPrivilegedStaff) return true;
    if (exam.createdBy === user.uid || (profile && exam.createdByName === profile.displayName)) return true;
    return false;
  };

  // Determine if user can pin an exam
  const canPin = (exam: Exam): boolean => {
    return Boolean(isPrivilegedStaff || (user && exam.createdBy === user.uid));
  };

  const visibleExams = useMemo(() => exams.filter(e => !e.isHidden), [exams]);

  // Quick Stats
  const totalExams = visibleExams.length;
  const activeExams = visibleExams.filter(e => e.isPublished).length;
  const totalClasses = classes.length;
  const estimatedStudents = classes.reduce((sum, c) => sum + (c.studentCount || 35), 0);

  // Available unique subjects across exams for filters
  const availableSubjects = useMemo(() => {
    const set = new Set<string>();
    subjects.forEach(s => set.add(s.name));
    visibleExams.forEach(e => {
      if (e.subjectName) set.add(e.subjectName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [subjects, visibleExams]);

  // =========================================================================
  // PINNED EXAMS CALCULATION (Strict adherence to Firestore HomepageSettings)
  // =========================================================================
  const { pinnedExams, pinnedExamIdSet, effectiveMaxTotal } = useMemo(() => {
    if (!homepageSettings.pinnedEnabled) {
      return { pinnedExams: [], pinnedExamIdSet: new Set<string>(), effectiveMaxTotal: 0 };
    }

    const norm = (val?: string | null) => (val || '').trim().toLowerCase();
    const matchesSubject = (exam: Exam, target: string) => {
      const t = norm(target);
      if (!t) return false;
      return norm(exam.subjectName) === t || norm(exam.subjectId) === t;
    };

    const nowMs = Date.now();
    const isEligibleForViewer = (e: Exam): boolean => {
      if (homepageSettings.publishedOnly && !e.isPublished && !canManageExam(e)) {
        return false;
      }
      if (homepageSettings.hideExpired && e.closeTime) {
        const isExpired = new Date(e.closeTime).getTime() < nowMs;
        if (isExpired) return false;
      }
      return true;
    };

    const orderMap = new Map<string, number>();
    (homepageSettings.pinnedOrder || []).forEach((id, idx) => orderMap.set(id, idx));

    const sortCandidates = (list: Exam[]) => {
      return [...list].sort((a, b) => {
        const idxA = orderMap.has(a.id) ? orderMap.get(a.id)! : 9999;
        const idxB = orderMap.has(b.id) ? orderMap.get(b.id)! : 9999;
        if (idxA !== idxB) return idxA - idxB;

        const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        if (tA !== tB) return tB - tA;

        const gA = parseGradeNumber(a.grade);
        const gB = parseGradeNumber(b.grade);
        if (gA !== gB) return gA - gB;

        return (a.subjectName || '').localeCompare(b.subjectName || '', 'vi');
      });
    };

    const selectedSubjects = (homepageSettings.pinnedSubjectIds || []).filter(Boolean);
    const subjectLimits = homepageSettings.pinnedSubjectLimits || {};
    const explicitIds = new Set(homepageSettings.pinnedExamIds || []);

    const getLimitForSubject = (sName: string): number | undefined => {
      if (typeof subjectLimits[sName] === 'number' && subjectLimits[sName] > 0) {
        return subjectLimits[sName];
      }
      const key = Object.keys(subjectLimits).find(k => norm(k) === norm(sName));
      if (key && typeof subjectLimits[key] === 'number' && subjectLimits[key] > 0) {
        return subjectLimits[key];
      }
      return undefined;
    };

    // Per-subject configured mode: honor each subject's exact limit cleanly
    if (selectedSubjects.length > 0) {
      const allowedSubjects =
        homepageSettings.maxPinnedSubjects > 0
          ? selectedSubjects.slice(0, homepageSettings.maxPinnedSubjects)
          : selectedSubjects;

      const allHaveExplicitLimit = allowedSubjects.every(sName => getLimitForSubject(sName) !== undefined);
      const sumConfiguredLimits = allowedSubjects.reduce((sum, sName) => {
        const lim = getLimitForSubject(sName);
        return sum + (lim ?? 0);
      }, 0);

      // When every selected subject column has an explicit limit, that sum is the true display target;
      // otherwise fall back to maxPinnedExams (or the sum if larger).
      const effectiveMax = allHaveExplicitLimit
        ? Math.max(1, sumConfiguredLimits)
        : (Math.max(homepageSettings.maxPinnedExams || 0, sumConfiguredLimits) || 4);

      const picked: Exam[] = [];
      const pickedIds = new Set<string>();
      const remainingSlots: number[] = [];

      // Distribute fallback capacity evenly when some subjects don't have explicit limits
      const unspecifiedCount = allowedSubjects.filter(sName => getLimitForSubject(sName) === undefined).length;
      const remainingTotalForUnspec = Math.max(0, effectiveMax - sumConfiguredLimits);

      allowedSubjects.forEach((sName, idx) => {
        const customLimit = getLimitForSubject(sName);
        let subjCap: number;
        if (customLimit !== undefined) {
          subjCap = customLimit;
        } else {
          const base = Math.floor(remainingTotalForUnspec / Math.max(1, unspecifiedCount));
          const extra = idx < (remainingTotalForUnspec % Math.max(1, unspecifiedCount)) ? 1 : 0;
          subjCap = Math.max(1, base + extra);
        }

        const eligibleInSubj = visibleExams.filter(
          (e) => matchesSubject(e, sName) && isEligibleForViewer(e)
        );
        const pinnedInSubj = sortCandidates(
          eligibleInSubj.filter((e) => explicitIds.has(e.id) || Boolean(e.isPinned))
        );

        const chosenForSubj: Exam[] = [];
        for (const ex of pinnedInSubj) {
          if (chosenForSubj.length >= subjCap) break;
          if (!pickedIds.has(ex.id)) {
            chosenForSubj.push(ex);
            pickedIds.add(ex.id);
          }
        }

        // Auto-fill remaining column slots with published, non-expired exams of the same subject
        // so students/guests still see the full requested quantity when a pinned exam is hidden/expired/draft.
        if (chosenForSubj.length < subjCap) {
          const fillPool = sortCandidates(
            eligibleInSubj.filter(
              (e) => !pickedIds.has(e.id) && (e.isPublished || canManageExam(e))
            )
          );
          for (const ex of fillPool) {
            if (chosenForSubj.length >= subjCap) break;
            chosenForSubj.push(ex);
            pickedIds.add(ex.id);
          }
        }

        remainingSlots.push(Math.max(0, subjCap - chosenForSubj.length));
        picked.push(...chosenForSubj);
      });

      // If any subject truly ran out of exams, fill leftover slots from other allowed subjects
      // so the total displayed count still matches effectiveMax whenever enough exams exist.
      const totalDeficit = remainingSlots.reduce((a, b) => a + b, 0);
      if (totalDeficit > 0 && picked.length < effectiveMax) {
        const overflowPool = sortCandidates(
          visibleExams.filter(
            (e) =>
              !pickedIds.has(e.id) &&
              allowedSubjects.some(s => matchesSubject(e, s)) &&
              isEligibleForViewer(e) &&
              (e.isPublished || canManageExam(e))
          )
        );
        for (const ex of overflowPool) {
          if (picked.length >= effectiveMax) break;
          picked.push(ex);
          pickedIds.add(ex.id);
        }
      }

      const capped = picked.slice(0, effectiveMax);
      return {
        pinnedExams: capped,
        pinnedExamIdSet: new Set<string>(capped.map((e) => e.id)),
        effectiveMaxTotal: effectiveMax,
      };
    }

    // Default mode (no subject filter configured): IGNORE orphaned pinnedSubjectLimits!
    // Sort FIRST by pinnedOrder / newest so maxPinnedSubjects never drops higher-priority pinned exams.
    let candidates = sortCandidates(
      visibleExams.filter((e) => {
        const isMarked = explicitIds.has(e.id) || Boolean(e.isPinned);
        if (!isMarked) return false;
        return isEligibleForViewer(e);
      })
    );

    const effectiveMax = Math.max(1, homepageSettings.maxPinnedExams || 4);

    if (homepageSettings.maxPinnedSubjects > 0) {
      const allowedSubjectSet = new Set<string>();
      const subjectMatched = candidates.filter((e) => {
        const sKey = norm(e.subjectName) || norm(e.subjectId) || 'chung';
        if (allowedSubjectSet.has(sKey)) return true;
        if (allowedSubjectSet.size < homepageSettings.maxPinnedSubjects) {
          allowedSubjectSet.add(sKey);
          return true;
        }
        return false;
      });
      // Only enforce maxPinnedSubjects cap if it doesn't artificially drop below requested maxPinnedExams
      // when teacher explicitly pinned exams across multiple subjects.
      candidates = subjectMatched.length >= Math.min(effectiveMax, candidates.length)
        ? subjectMatched
        : candidates;
    }

    const capped = candidates.slice(0, effectiveMax);
    const idSet = new Set<string>(capped.map((e) => e.id));

    return { pinnedExams: capped, pinnedExamIdSet: idSet, effectiveMaxTotal: effectiveMax };
  }, [visibleExams, homepageSettings, canManageExam]);

  // Group pinned exams by Subject (preserving configured pinnedSubjectIds order for Left/Right columns)
  const pinnedBySubject = useMemo(() => {
    const map = new Map<string, Exam[]>();
    pinnedExams.forEach(e => {
      const subj = e.subjectName || 'Khác';
      if (!map.has(subj)) map.set(subj, []);
      map.get(subj)!.push(e);
    });
    const norm = (val?: string | null) => (val || '').trim().toLowerCase();
    const orderIdx = new Map<string, number>();
    const selectedSubjects = (homepageSettings.pinnedSubjectIds || []).filter(Boolean);
    selectedSubjects.forEach((s, idx) => orderIdx.set(norm(s), idx));
    const subjectLimits = homepageSettings.pinnedSubjectLimits || {};

    return Array.from(map.entries())
      .map(([subjectName, examList]) => {
        const isConfigured = selectedSubjects.some(s => norm(s) === norm(subjectName));
        const limKey = isConfigured
          ? Object.keys(subjectLimits).find(k => norm(k) === norm(subjectName))
          : undefined;
        return {
          subjectName,
          exams: examList,
          limit: limKey ? subjectLimits[limKey] : undefined
        };
      })
      .sort((a, b) => {
        const ia = orderIdx.has(norm(a.subjectName)) ? orderIdx.get(norm(a.subjectName))! : 999;
        const ib = orderIdx.has(norm(b.subjectName)) ? orderIdx.get(norm(b.subjectName))! : 999;
        return ia - ib;
      });
  }, [pinnedExams, homepageSettings.pinnedSubjectIds, homepageSettings.pinnedSubjectLimits]);

  // =========================================================================
  // UNPINNED CATALOG EXAMS (Excluded pinned exams to avoid duplication)
  // =========================================================================
  const unpinnedExams = useMemo(() => {
    return visibleExams.filter(e => {
      // Exclude pinned exams if excludePinnedFromList is true
      if (homepageSettings.excludePinnedFromList && pinnedExamIdSet.has(e.id)) {
        return false;
      }

      // Guest / Student: only show published exams
      if (!e.isPublished && !canManageExam(e)) return false;

      // Grade filter
      if (selectedGradeFilter !== 'all' && e.grade !== selectedGradeFilter) return false;

      // Subject filter
      if (selectedSubjectFilter !== 'all' && (e.subjectName || '') !== selectedSubjectFilter) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchTitle = e.title.toLowerCase().includes(q);
        const matchCode = (e.trialCode || e.examCode || '').toLowerCase().includes(q);
        const matchSubj = (e.subjectName || '').toLowerCase().includes(q);
        if (!matchTitle && !matchCode && !matchSubj) return false;
      }

      return true;
    });
  }, [
    visibleExams, 
    pinnedExamIdSet, 
    homepageSettings.excludePinnedFromList, 
    canManageExam, 
    selectedGradeFilter, 
    selectedSubjectFilter, 
    searchQuery
  ]);

  // Sort unpinned exams according to user selection
  const sortedUnpinnedExams = useMemo(() => {
    const list = [...unpinnedExams];
    switch (sortBy) {
      case 'newest':
        return list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      case 'oldest':
        return list.sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
      case 'name_asc':
        return list.sort((a, b) => a.title.localeCompare(b.title, 'vi'));
      case 'grade_asc':
        return list.sort((a, b) => {
          const gA = parseGradeNumber(a.grade);
          const gB = parseGradeNumber(b.grade);
          return gA - gB;
        });
      case 'subject_asc':
        return list.sort((a, b) => (a.subjectName || '').localeCompare(b.subjectName || '', 'vi'));
      default:
        return list;
    }
  }, [unpinnedExams, sortBy]);

  // Group unpinned exams by Grade (KHỐI 6, 7, 8, 9, 10, 11, 12) and Subject
  // Rule: Do NOT create empty groups! Only groups with actual exams are rendered.
  const groupedCatalog = useMemo(() => {
    // If a specific grade is selected or searching, return single flat group or grade groups
    const gradeMap = new Map<string, Exam[]>();

    sortedUnpinnedExams.forEach(exam => {
      const g = exam.grade ? `Khối ${exam.grade}` : 'Khác';
      if (!gradeMap.has(g)) {
        gradeMap.set(g, []);
      }
      gradeMap.get(g)!.push(exam);
    });

    // Sort grade groups numerically (Khối 6 -> 7 -> 8 -> 9 -> 10 -> 11 -> 12)
    const sortedGroups = Array.from(gradeMap.entries()).sort(([gA], [gB]) => {
      const nA = parseGradeNumber(gA);
      const nB = parseGradeNumber(gB);
      return nA - nB;
    });

    return sortedGroups.map(([groupName, groupExams]) => {
      // Further group by Subject within this grade
      const subjectMap = new Map<string, Exam[]>();
      groupExams.forEach(ex => {
        const s = ex.subjectName || 'Chung';
        if (!subjectMap.has(s)) subjectMap.set(s, []);
        subjectMap.get(s)!.push(ex);
      });

      return {
        groupName,
        totalExams: groupExams.length,
        exams: groupExams,
        subjects: Array.from(subjectMap.entries()).map(([subjName, sExams]) => ({
          subjectName: subjName,
          exams: sExams
        }))
      };
    });
  }, [sortedUnpinnedExams]);

  // Handle pin toggle
  const handleTogglePin = async (exam: Exam, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    try {
      const nextPin = !exam.isPinned;
      await togglePinExam(exam.id, nextPin);
      exam.isPinned = nextPin;

      // Also update homepageSettings pinnedExamIds to maintain sync
      const currentPinnedIds = homepageSettings.pinnedExamIds || [];
      const updatedIds = nextPin
        ? Array.from(new Set([...currentPinnedIds, exam.id]))
        : currentPinnedIds.filter(id => id !== exam.id);

      const savedSettings = await saveHomepageSettings({
        pinnedExamIds: updatedIds,
        pinnedOrder: updatedIds
      });
      setHomepageSettings(savedSettings);

      setPinActionSuccess(`Đã ${nextPin ? 'ghim đề thi lên khu vực nổi bật' : 'bỏ ghim đề thi'}: "${exam.title}"`);
      if (onRefreshExams) onRefreshExams();
      setTimeout(() => setPinActionSuccess(null), 3000);
    } catch (err) {
      console.error('Lỗi khi ghim đề thi:', err);
    }
  };

  // Handle entering exam code or trial code
  const handleEnterExamCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setCodeError(null);
    const code = examCodeInput.trim().toUpperCase();
    if (!code) {
      setCodeError('Vui lòng nhập mã đề thi.');
      return;
    }

    const matched = visibleExams.find(ex => {
      const exCode = (ex.trialCode || '').toUpperCase();
      const examCode = (ex.examCode || '').toUpperCase();
      const exId = ex.id.toUpperCase();
      const exTitle = ex.title.toUpperCase();
      return exCode === code || examCode === code || exId === code || exTitle.includes(code);
    });

    if (!matched) {
      setCodeError(`Không tìm thấy đề thi với mã "${code}". Vui lòng thử các mã như TOAN6, THITHU-01 hoặc chọn từ danh sách.`);
      return;
    }

    // If it's a secure semester exam and user is guest -> Open Student Roster Picker
    if (matched.isSecure && !user) {
      setSecureExamForRoster(matched);
      return;
    }

    handleTakeExam(matched);
  };

  // Launch exam taking
  const handleTakeExam = async (exam: Exam) => {
    if (exam.isSecure && !user) {
      setSecureExamForRoster(exam);
      return;
    }

    if (onSelectExamToTake) {
      setLoadingExamId(exam.id);
      try {
        const qList = await getExamQuestions(exam.id);
        onSelectExamToTake(exam, qList);
      } catch (err) {
        console.error('Lỗi tải câu hỏi đề thi:', err);
      } finally {
        setLoadingExamId(null);
      }
    }
  };

  // Handle student selected from secure roster modal
  const handleStudentSelectedFromRoster = async (studentInfo: {
    id: string;
    displayName: string;
    email: string;
    classId: string;
    className: string;
  }) => {
    if (!secureExamForRoster) return;
    const targetExam = secureExamForRoster;
    setSecureExamForRoster(null);
    setLoadingExamId(targetExam.id);

    try {
      const qList = await getExamQuestions(targetExam.id);
      const studentProfile = {
        id: studentInfo.id,
        displayName: studentInfo.displayName,
        email: studentInfo.email,
        role: 'student' as const,
        status: 'active' as const,
        className: studentInfo.className,
        classIds: [studentInfo.classId],
        createdAt: new Date().toISOString()
      };

      const attempt = await startOrCreateAttempt(targetExam, studentProfile, qList.length);
      if (onDirectStartExam) {
        onDirectStartExam(targetExam, qList, attempt);
      } else if (onSelectExamToTake) {
        onSelectExamToTake(targetExam, qList);
      }
    } catch (err) {
      console.error('Lỗi khi vào phòng thi bảo mật:', err);
    } finally {
      setLoadingExamId(null);
    }
  };

  return (
    <div className="max-w-4xl xl:max-w-[920px] mx-auto space-y-5 pb-12 animate-in fade-in duration-200 overflow-x-hidden">

      {/* ================================================================= */}
      {/* 2. BANNER CHÍNH (Nền chuyển sắc Teal – Xanh biển có điểm nhấn nổi bật) */}
      {/* ================================================================= */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0e4f5c] via-[#0f6b6e] to-[#133b5c] dark:from-[#0d2b36] dark:via-[#113140] dark:to-[#0f1c2e] text-white p-4 sm:p-6 shadow-md border border-teal-600/40 dark:border-teal-500/35">
        {/* Accent glow orbs */}
        <div className="absolute -top-12 -right-12 w-72 h-72 bg-amber-300/20 dark:bg-teal-400/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-14 -left-10 w-60 h-60 bg-cyan-300/20 dark:bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-amber-300 via-teal-300 to-cyan-300 opacity-85" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Left: Branding & Core Message */}
          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-amber-400/20 text-amber-200 border border-amber-300/40 shrink-0 backdrop-blur-xs">
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                <span>EduTest PRO</span>
              </span>
              <span className="text-xs font-medium text-teal-100/90 hidden sm:inline">
                Khảo thí Trực tuyến THCS &amp; THPT
              </span>
            </div>

            <h1 className="text-lg sm:text-xl font-black tracking-tight text-white leading-snug drop-shadow-2xs">
              HỆ THỐNG THI TRỰC TUYẾN THÔNG MINH
            </h1>

            <p className="text-xs sm:text-[13px] text-teal-50/90 leading-relaxed max-w-xl">
              Nền tảng kiểm tra, đánh giá và luyện tập dành cho giáo viên và học sinh.
            </p>
          </div>

          {/* Right: Quick Exam Code Entry */}
          <div className="w-full lg:w-72 shrink-0">
            <form onSubmit={handleEnterExamCode} className="w-full">
              <div className="flex items-center bg-white/95 dark:bg-slate-900/90 p-1 rounded-xl border border-white/40 dark:border-slate-700 shadow-sm">
                <div className="relative flex-1 flex items-center min-w-0">
                  <KeyRound className="w-4 h-4 text-teal-600 dark:text-teal-400 absolute left-3 shrink-0" />
                  <input
                    type="text"
                    value={examCodeInput}
                    onChange={(e) => {
                      setExamCodeInput(e.target.value);
                      if (codeError) setCodeError(null);
                    }}
                    placeholder="Nhập mã đề (VD: TOAN6)..."
                    className="w-full pl-9 pr-2 py-1.5 text-xs font-semibold text-slate-900 dark:text-white placeholder-slate-400 bg-transparent border-none focus:outline-none uppercase"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 min-h-[32px] bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs rounded-lg shadow-xs transition-all flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-95"
                >
                  <Play className="w-3 h-3 fill-current shrink-0" />
                  <span>Vào thi</span>
                </button>
              </div>

              {codeError && (
                <div className="mt-1.5 p-2 bg-rose-950/65 border border-rose-300/40 rounded-lg text-xs text-rose-100 flex items-center gap-1.5 animate-in fade-in">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                  <span className="break-words [overflow-wrap:anywhere] flex-1">{codeError}</span>
                </div>
              )}
            </form>
          </div>
        </div>

        {/* Staff-only Quick Action Buttons Row (hidden completely from students) */}
        {isPrivilegedStaff && (
          <div className="relative z-10 flex flex-wrap items-center gap-2 pt-3 mt-3 border-t border-white/15">
            <button
              type="button"
              onClick={onOpenWordUpload}
              className="px-3 py-1.5 bg-blue-500 hover:bg-blue-400 text-white rounded-lg text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>Nhập đề (Link / Word / PDF)</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('omr-grading')}
              className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Library className="w-3.5 h-3.5" />
              <span>Thư viện phiếu OMR 2026</span>
            </button>
            <button
              type="button"
              onClick={() => setShowVanNgheSettingsModal(true)}
              className="px-2.5 py-1.5 bg-rose-500 hover:bg-rose-400 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shrink-0"
              title="Ẩn/hiện và chỉnh sửa mục Văn nghệ 20/11"
            >
              <Music className="w-3.5 h-3.5" />
              <span>Văn nghệ 20/11</span>
            </button>
            {onOpenSchoolSettings && (
              <button
                type="button"
                onClick={onOpenSchoolSettings}
                className="px-2.5 py-1.5 bg-white/15 hover:bg-white/25 border border-white/25 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shrink-0"
              >
                <Building2 className="w-3.5 h-3.5 text-amber-300" />
                <span>Trường &amp; Điểm</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowPinConfigModal(true)}
              className="px-2.5 py-1.5 bg-white/15 hover:bg-white/25 border border-white/25 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shrink-0"
            >
              <Settings2 className="w-3.5 h-3.5 text-teal-200" />
              <span>Cấu hình ghim</span>
            </button>
          </div>
        )}

        {/* 4 Stats Cards integrated directly inside Banner with frosted glass contrast */}
        <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3 mt-3.5 border-t border-white/15">
          <div className="bg-white/12 backdrop-blur-xs rounded-xl p-2.5 sm:p-3 border border-white/20 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-teal-100/85 block">Đề thi</span>
              <p className="text-base sm:text-lg font-black text-white">{totalExams}</p>
            </div>
            <div className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center">
              <BookOpen className="w-3.5 h-3.5 text-teal-200" />
            </div>
          </div>

          <div className="bg-white/12 backdrop-blur-xs rounded-xl p-2.5 sm:p-3 border border-white/20 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-teal-100/85 block">Lớp học</span>
              <p className="text-base sm:text-lg font-black text-emerald-200">{totalClasses}</p>
            </div>
            <div className="w-7 h-7 rounded-lg bg-emerald-400/20 flex items-center justify-center">
              <GraduationCap className="w-3.5 h-3.5 text-emerald-200" />
            </div>
          </div>

          <div className="bg-white/12 backdrop-blur-xs rounded-xl p-2.5 sm:p-3 border border-white/20 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-teal-100/85 block">Kỳ thi</span>
              <p className="text-base sm:text-lg font-black text-amber-200">{activeExams}</p>
            </div>
            <div className="w-7 h-7 rounded-lg bg-amber-400/20 flex items-center justify-center">
              <Clock className="w-3.5 h-3.5 text-amber-200" />
            </div>
          </div>

          <div className="bg-white/12 backdrop-blur-xs rounded-xl p-2.5 sm:p-3 border border-white/20 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-teal-100/85 block">Thí sinh</span>
              <p className="text-base sm:text-lg font-black text-cyan-200">~{estimatedStudents}</p>
            </div>
            <div className="w-7 h-7 rounded-lg bg-cyan-400/20 flex items-center justify-center">
              <Users className="w-3.5 h-3.5 text-cyan-200" />
            </div>
          </div>
        </div>
      </div>

      {/* Pin Action Toast Notification */}
      {pinActionSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 dark:bg-emerald-950/70 dark:border-emerald-500/30 dark:text-emerald-200 rounded-xl text-xs flex items-center gap-2 animate-in fade-in">
          <Pin className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 fill-current" />
          <span className="font-bold">{pinActionSuccess}</span>
        </div>
      )}

      {/* ================================================================= */}
      {/* 2B. BÀI VIẾT NỔI BẬT: ĐỀ CƯƠNG ÔN TẬP CK1 TIN HỌC (6 - 9) */}
      {/* ================================================================= */}
      <FeaturedStudyPostsSection canManage={isPrivilegedStaff} />

      {/* ================================================================= */}
      {/* 3. KHU VỰC ĐỀ THI ĐƯỢC GHIM: "ĐỀ THI NỔI BẬT" */}
      {/* Hỗ trợ chia 2 cột theo từng môn với giao diện đồng bộ TÀI LIỆU MỚI */}
      {/* ================================================================= */}
      {homepageSettings.pinnedEnabled && (pinnedExams.length > 0 || isPrivilegedStaff) && (() => {
        const useTwoColumnsStyle = homepageSettings.pinnedLayoutMode !== 'catalog';
        const columnThemes = ['teal', 'blue', 'indigo', 'emerald', 'amber', 'rose'] as const;
        const headerBadgeColors = [
          'bg-teal-600 text-white',
          'bg-blue-600 text-white',
          'bg-indigo-600 text-white',
          'bg-emerald-600 text-white',
          'bg-amber-500 text-slate-950',
          'bg-rose-600 text-white'
        ];
        const headerCountColors = [
          'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-500/20 dark:text-teal-200 dark:border-teal-400/35',
          'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-500/20 dark:text-blue-200 dark:border-blue-400/35',
          'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-500/20 dark:text-indigo-200 dark:border-indigo-400/35',
          'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-400/35',
          'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-400/35',
          'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-400/35'
        ];
        return (
        <section
          aria-label="Đề thi nổi bật"
          className={
            useTwoColumnsStyle
              ? 'relative overflow-hidden rounded-2xl border-2 border-amber-300/90 dark:border-amber-500/35 bg-gradient-to-br from-amber-50/90 via-white to-teal-50/60 dark:from-[#1b2234] dark:via-[#151e30] dark:to-[#11262c] p-4 sm:p-5 shadow-sm space-y-4'
              : 'bg-white dark:bg-[#151e30] p-4 sm:p-5 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-4'
          }
        >
          {/* Header Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-amber-200/70 dark:border-slate-800">
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-xs shrink-0">
                <Pin className="w-4 h-4 fill-current" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-50 tracking-tight">
                    ĐỀ THI NỔI BẬT
                  </h2>
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-md bg-teal-600 text-white shadow-2xs">
                    Ưu tiên
                  </span>
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    ({pinnedExams.length}/{effectiveMaxTotal} đề)
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  {useTwoColumnsStyle
                    ? 'Phân chia rõ theo từng môn học — bấm vào từng đề để vào thi ngay.'
                    : 'Các đề thi trọng tâm được giáo viên chọn lọc và ghim ưu tiên lên đầu trang chủ.'}
                </p>
              </div>
            </div>

            {/* Teacher / Admin: Quick config trigger */}
            {isPrivilegedStaff && (
              <button
                type="button"
                onClick={() => setShowPinConfigModal(true)}
                className="self-start sm:self-auto px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-100 bg-white hover:bg-amber-50 border border-amber-300 dark:bg-slate-800 dark:hover:bg-amber-500/15 dark:border-amber-500/40 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs shrink-0"
              >
                <Settings2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Cấu hình 2 cột &amp; đề ghim</span>
              </button>
            )}
          </div>

          {/* Pinned Exams Content */}
          {pinnedExams.length > 0 ? (
            useTwoColumnsStyle ? (
              <div className={`grid grid-cols-1 ${pinnedBySubject.length >= 2 ? 'md:grid-cols-2' : ''} gap-4`}>
                {pinnedBySubject.map((group, colIdx) => {
                  const accent = columnThemes[colIdx % columnThemes.length];
                  const badgeBg = headerBadgeColors[colIdx % headerBadgeColors.length];
                  const countColor = headerCountColors[colIdx % headerCountColors.length];
                  return (
                    <div
                      key={`pinned-col-${group.subjectName}`}
                      className="space-y-3 rounded-xl bg-white/60 dark:bg-slate-900/40 border border-amber-200/80 dark:border-slate-700/80 p-3.5"
                    >
                      {/* Column Header */}
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-amber-200/70 dark:border-slate-700/80">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-7 h-7 rounded-lg font-black text-xs flex items-center justify-center shadow-2xs shrink-0 ${badgeBg}`}>
                            {group.subjectName[0]?.toUpperCase() || 'M'}
                          </span>
                          <h3 className="text-sm font-black text-slate-900 dark:text-slate-50 uppercase tracking-tight truncate">
                            Môn {group.subjectName}
                          </h3>
                        </div>
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border shrink-0 ${countColor}`}>
                          {group.limit ? `${group.exams.length}/${group.limit} đề` : `${group.exams.length} đề`}
                        </span>
                      </div>

                      {/* Cards styled like FeaturedStudyPostsSection */}
                      <div className={pinnedBySubject.length === 1 ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : 'space-y-3'}>
                        {group.exams.map((exam) => (
                          <ExamCard
                            key={`pinned-featured-${exam.id}`}
                            exam={exam}
                            displayMode="grid"
                            variant="featured"
                            accentTheme={accent}
                            isPinned={true}
                            canManage={canManageExam(exam)}
                            canPin={canPin(exam)}
                            isLoadingThis={loadingExamId === exam.id}
                            onTakeExam={handleTakeExam}
                            onShareExam={setShareExamTarget}
                            onTogglePin={handleTogglePin}
                            onEditExam={onEditExam}
                            onDeleteExam={setExamToDelete}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : displayMode === 'table' ? (
              <div className="bg-white dark:bg-[#111827] rounded-xl border border-slate-200/90 dark:border-slate-800 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                        <th className="py-3 px-3.5">Tên đề thi</th>
                        <th className="py-3 px-3">Môn học</th>
                        <th className="py-3 px-3">Khối</th>
                        <th className="py-3 px-3">Thời gian</th>
                        <th className="py-3 px-3">Số câu</th>
                        <th className="py-3 px-3">Trạng thái</th>
                        <th className="py-3 px-3.5 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {pinnedExams.map(exam => (
                        <ExamCard
                          key={`pinned-table-${exam.id}`}
                          exam={exam}
                          displayMode="table"
                          isPinned={true}
                          canManage={canManageExam(exam)}
                          canPin={canPin(exam)}
                          isLoadingThis={loadingExamId === exam.id}
                          onTakeExam={handleTakeExam}
                          onShareExam={setShareExamTarget}
                          onTogglePin={handleTogglePin}
                          onEditExam={onEditExam}
                          onDeleteExam={setExamToDelete}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : displayMode === 'list' ? (
              <div className="space-y-2.5">
                {pinnedExams.map(exam => (
                  <ExamCard
                    key={`pinned-list-${exam.id}`}
                    exam={exam}
                    displayMode="list"
                    isPinned={true}
                    canManage={canManageExam(exam)}
                    canPin={canPin(exam)}
                    isLoadingThis={loadingExamId === exam.id}
                    onTakeExam={handleTakeExam}
                    onShareExam={setShareExamTarget}
                    onTogglePin={handleTogglePin}
                    onEditExam={onEditExam}
                    onDeleteExam={setExamToDelete}
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {pinnedExams.map(exam => (
                  <ExamCard
                    key={`pinned-grid-${exam.id}`}
                    exam={exam}
                    displayMode="grid"
                    isPinned={true}
                    canManage={canManageExam(exam)}
                    canPin={canPin(exam)}
                    isLoadingThis={loadingExamId === exam.id}
                    onTakeExam={handleTakeExam}
                    onShareExam={setShareExamTarget}
                    onTogglePin={handleTogglePin}
                    onEditExam={onEditExam}
                    onDeleteExam={setExamToDelete}
                  />
                ))}
              </div>
            )
          ) : (
            <div className="p-6 text-center bg-white/75 dark:bg-slate-900/60 rounded-xl border border-dashed border-amber-300 dark:border-amber-500/40 text-slate-600 dark:text-slate-300 space-y-2">
              <Pin className="w-6 h-6 mx-auto text-amber-500" />
              <p className="text-xs font-semibold">
                Chưa có đề thi nổi bật nào được chọn.
              </p>
              <button
                type="button"
                onClick={() => setShowPinConfigModal(true)}
                className="px-3.5 py-1.5 text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white rounded-xl shadow-2xs transition-all cursor-pointer inline-flex items-center gap-1.5"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>Chọn đề ghim ngay</span>
              </button>
            </div>
          )}
        </section>
        );
      })()}

      {/* ================================================================= */}
      {/* 4. KHU VỰC DANH MỤC ĐỀ THI VÀ KHẢO THÍ (PHÂN NHÓM KHỐI & MÔN) */}
      {/* ================================================================= */}
      <section className="space-y-4 pt-2">
        
        {/* Catalog Control Toolbar: Search, Filters, Sorters, Display Modes */}
        <div className="bg-white dark:bg-[#151e30] p-4 sm:p-5 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-3">
          
          {/* Top row: Title + Display Mode Switcher */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-50 flex items-center gap-2 flex-wrap">
                <span>DANH MỤC ĐỀ THI VÀ KHẢO THÍ</span>
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  ({unpinnedExams.length} đề)
                </span>
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Luyện tập tự do hoặc tham gia kỳ thi học kỳ theo khối lớp được phân công
              </p>
            </div>

            {/* 3 Display Mode Buttons */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900/80 rounded-xl self-start sm:self-auto border border-slate-200/70 dark:border-slate-700/80">
              <button
                type="button"
                onClick={() => handleSetDisplayMode('list')}
                className={`p-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                  displayMode === 'list'
                    ? 'bg-white dark:bg-teal-500/20 text-teal-700 dark:text-teal-200 shadow-2xs font-bold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="Chế độ 1: Danh sách một dòng (Mặc định)"
              >
                <List className="w-4 h-4" />
                <span className="hidden sm:inline">Danh sách</span>
              </button>

              <button
                type="button"
                onClick={() => handleSetDisplayMode('table')}
                className={`p-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                  displayMode === 'table'
                    ? 'bg-white dark:bg-teal-500/20 text-teal-700 dark:text-teal-200 shadow-2xs font-bold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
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
                    ? 'bg-white dark:bg-teal-500/20 text-teal-700 dark:text-teal-200 shadow-2xs font-bold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="Chế độ 3: Dạng thẻ lưới"
              >
                <LayoutGrid className="w-4 h-4" />
                <span className="hidden sm:inline">Lưới</span>
              </button>
            </div>
          </div>

          {/* Second row: Grade Pills Filter (Scrollable on mobile) */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider shrink-0 mr-1 flex items-center gap-1">
              <Filter className="w-3 h-3 text-slate-400" />
              Khối:
            </span>
            <button
              type="button"
              onClick={() => setSelectedGradeFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer border ${
                selectedGradeFilter === 'all'
                  ? 'bg-teal-700 border-teal-700 text-white dark:bg-teal-500/25 dark:border-teal-400/50 dark:text-teal-200 shadow-xs'
                  : 'bg-slate-100 border-transparent text-slate-700 hover:bg-amber-50 hover:border-amber-200 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              Tất cả
            </button>
            {['6', '7', '8', '9', '10', '11', '12'].map(g => (
              <button
                key={`btn-grade-${g}`}
                type="button"
                onClick={() => setSelectedGradeFilter(g)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer border ${
                  selectedGradeFilter === g
                    ? 'bg-teal-600 border-teal-600 text-white dark:bg-teal-500/25 dark:border-teal-400/50 dark:text-teal-200 shadow-xs'
                    : 'bg-slate-100 border-transparent text-slate-700 hover:bg-amber-50 hover:border-amber-200 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                Khối {g}
              </button>
            ))}
          </div>

          {/* Third row: Search, Subject Dropdown, Sort Dropdown */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            {/* Search Input */}
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm kiếm đề thi theo tên hoặc mã đề..."
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:bg-white dark:focus:bg-slate-900 focus:border-teal-500 focus:outline-none"
              />
            </div>

            {/* Subject Selector */}
            <select
              value={selectedSubjectFilter}
              onChange={(e) => setSelectedSubjectFilter(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:border-teal-500"
            >
              <option value="all">Tất cả môn học</option>
              {availableSubjects.map(s => (
                <option key={`opt-sub-${s}`} value={s}>{s}</option>
              ))}
            </select>

            {/* Sort Selector */}
            <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-2">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                value={sortBy}
                onChange={(e: any) => setSortBy(e.target.value)}
                className="py-1.5 pr-2 text-xs font-medium bg-transparent border-none focus:outline-none text-slate-800 dark:text-slate-100"
              >
                <option value="newest">Mới nhất</option>
                <option value="oldest">Cũ nhất</option>
                <option value="name_asc">Tên A–Z</option>
                <option value="grade_asc">Theo khối</option>
                <option value="subject_asc">Theo môn</option>
              </select>
            </div>
          </div>

        </div>

        {/* =============================================================== */}
        {/* CATALOG EXAMS RENDERING BY SELECTED DISPLAY MODE & GROUPS */}
        {/* =============================================================== */}

        {/* 1. TABLE MODE */}
        {displayMode === 'table' ? (
          <div className="bg-white dark:bg-[#151e30] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                    <th className="py-3 px-3.5">Tên đề thi</th>
                    <th className="py-3 px-3">Môn học</th>
                    <th className="py-3 px-3">Khối</th>
                    <th className="py-3 px-3">Thời gian</th>
                    <th className="py-3 px-3">Số câu</th>
                    <th className="py-3 px-3">Trạng thái</th>
                    <th className="py-3 px-3.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {sortedUnpinnedExams.map(exam => (
                    <ExamCard
                      key={`table-${exam.id}`}
                      exam={exam}
                      displayMode="table"
                      isPinned={false}
                      canManage={canManageExam(exam)}
                      canPin={canPin(exam)}
                      isLoadingThis={loadingExamId === exam.id}
                      onTakeExam={handleTakeExam}
                      onShareExam={setShareExamTarget}
                      onTogglePin={handleTogglePin}
                      onEditExam={onEditExam}
                      onDeleteExam={setExamToDelete}
                    />
                  ))}
                </tbody>
              </table>
            </div>

            {sortedUnpinnedExams.length === 0 && (
              <div className="p-10 text-center text-slate-500 dark:text-slate-400 text-xs">
                Không tìm thấy đề thi phù hợp.
              </div>
            )}
          </div>

        ) : (
          /* 2. LIST OR GRID MODE: Grouped by Grade & Subject (Clean, non-empty groups) */
          <div className="space-y-6">
            {groupedCatalog.map(group => (
              <div key={`group-${group.groupName}`} className="space-y-3">
                
                {/* Group Heading Header */}
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-200 dark:border-slate-800 px-1">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-teal-600 dark:bg-teal-400" />
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
                      {group.groupName.toUpperCase()}
                    </h3>
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      ({group.totalExams} đề thi)
                    </span>
                  </div>

                  {/* Subject quick breakdown */}
                  <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                    {group.subjects.map(s => (
                      <span key={`group-sub-${s.subjectName}`} className="hidden md:inline">
                        {s.subjectName}: <strong className="text-slate-800 dark:text-slate-200">{s.exams.length}</strong>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Items in this group */}
                {displayMode === 'list' ? (
                  <div className="space-y-2.5">
                    {group.exams.map(exam => (
                      <ExamCard
                        key={`list-${exam.id}`}
                        exam={exam}
                        displayMode="list"
                        isPinned={false}
                        canManage={canManageExam(exam)}
                        canPin={canPin(exam)}
                        isLoadingThis={loadingExamId === exam.id}
                        onTakeExam={handleTakeExam}
                        onShareExam={setShareExamTarget}
                        onTogglePin={handleTogglePin}
                        onEditExam={onEditExam}
                        onDeleteExam={setExamToDelete}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {group.exams.map(exam => (
                      <ExamCard
                        key={`grid-${exam.id}`}
                        exam={exam}
                        displayMode="grid"
                        isPinned={false}
                        canManage={canManageExam(exam)}
                        canPin={canPin(exam)}
                        isLoadingThis={loadingExamId === exam.id}
                        onTakeExam={handleTakeExam}
                        onShareExam={setShareExamTarget}
                        onTogglePin={handleTogglePin}
                        onEditExam={onEditExam}
                        onDeleteExam={setExamToDelete}
                      />
                    ))}
                  </div>
                )}
              </div>
            ))}

            {groupedCatalog.length === 0 && (
              <div className="py-12 text-center bg-white dark:bg-[#151e30] rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 space-y-2">
                <BookOpen className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-500" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Không tìm thấy đề thi nào phù hợp với bộ lọc hiện tại.
                </p>
                {(selectedGradeFilter !== 'all' || selectedSubjectFilter !== 'all' || searchQuery.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedGradeFilter('all');
                      setSelectedSubjectFilter('all');
                      setSearchQuery('');
                    }}
                    className="text-xs text-teal-600 dark:text-teal-400 font-bold hover:underline cursor-pointer"
                  >
                    Xóa tất cả bộ lọc
                  </button>
                )}
              </div>
            )}
          </div>
        )}

      </section>

      {/* ================================================================= */}
      {/* MODALS */}
      {/* ================================================================= */}

      {/* Pinned Exams Config Modal (Teacher / Admin Only) */}
      <PinnedExamsConfigModal
        isOpen={showPinConfigModal}
        onClose={() => setShowPinConfigModal(false)}
        exams={visibleExams}
        subjects={subjects}
        currentSettings={homepageSettings}
        onEditExam={onEditExam}
        onSaved={(newSettings) => {
          setHomepageSettings(newSettings);
          setPinActionSuccess('Đã cập nhật cấu hình đề ghim trang chủ thành công!');
          setTimeout(() => setPinActionSuccess(null), 3000);
          if (onRefreshExams) onRefreshExams();
        }}
      />

      {/* Confirmation Modal for Exam Deletion */}
      <ConfirmModal
        isOpen={examToDelete !== null}
        title={`Xác nhận xóa đề thi "${examToDelete?.title}"?`}
        message={`Đề thi "${examToDelete?.title}" và toàn bộ câu hỏi liên quan sẽ bị xóa khỏi hệ thống. Thao tác này không thể hoàn tác.`}
        confirmText="Xóa đề thi này"
        onConfirm={async () => {
          if (examToDelete && onDeleteExam) {
            const target = examToDelete;
            setExamToDelete(null);
            await onDeleteExam(target);
          }
        }}
        onCancel={() => setExamToDelete(null)}
      />

      {/* QR Code & Share Exam Modal */}
      {shareExamTarget && (
        <ShareExamModal
          isOpen={Boolean(shareExamTarget)}
          exam={shareExamTarget}
          onClose={() => setShareExamTarget(null)}
        />
      )}

      {/* Secure Exam Student Roster Selector Modal */}
      {secureExamForRoster && (
        <SecureExamStudentSelectModal
          isOpen={Boolean(secureExamForRoster)}
          onClose={() => setSecureExamForRoster(null)}
          exam={secureExamForRoster}
          onSelectStudent={handleStudentSelectedFromRoster}
        />
      )}

      {/* Van Nghe 20/11 Quick Settings Modal */}
      {isPrivilegedStaff && (
        <VanNgheQuickSettingsModal
          isOpen={showVanNgheSettingsModal}
          onClose={() => setShowVanNgheSettingsModal(false)}
          onSaved={(cfg) => {
            setPinActionSuccess(
              `Đã cập nhật Văn nghệ 20/11 (${cfg.isEnabled !== false ? 'Đang hiện' : 'Đang ẩn'}).`
            );
            setTimeout(() => setPinActionSuccess(null), 3000);
          }}
        />
      )}

    </div>
  );
};
