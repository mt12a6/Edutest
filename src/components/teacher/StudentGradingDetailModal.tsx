import React, { useState, useEffect } from 'react';
import { 
  X, 
  CheckCircle2, 
  XCircle, 
  Check, 
  Sparkles, 
  Save, 
  Award, 
  Clock, 
  BookOpen, 
  ShieldAlert, 
  User, 
  HelpCircle,
  Printer,
  ChevronDown,
  ChevronUp,
  FileText,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { Exam, Question, ExamResult, ExamAttempt } from '../../types';
import { MathRenderer } from '../common/MathRenderer';
import { gradeEssaySubmission, updateExamResultScore, getAllUsers, getAttemptById } from '../../services/db';
import { useAuth } from '../../context/AuthContext';
import { 
  isMultipleChoiceCorrect as checkMCCorrect, 
  isFillBlankCorrect as checkFBCorrect, 
  evaluateTrueFalseQuestion as evalTF,
  calculateExamSubmissionBreakdown 
} from '../../utils/grading';
import { resolveCanonicalOptionLetter } from '../../utils/omrSheetSpec';

interface StudentGradingDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  exam: Exam;
  questions: Question[];
  result: ExamResult;
  attempt?: ExamAttempt;
  onGradedSuccess: () => void;
}

export const StudentGradingDetailModal: React.FC<StudentGradingDetailModalProps> = ({
  isOpen,
  onClose,
  exam,
  questions,
  result,
  attempt,
  onGradedSuccess
}) => {
  const essayQuestions = questions.filter(q => q.type === 'essay' || q.section === 4);
  const [isExpandedFs, setIsExpandedFs] = useState<boolean>(false);

  // Robust student answers loading: attempts, result.answers, or async fallback
  const [loadedAnswers, setLoadedAnswers] = useState<Record<string, any>>(() => {
    return attempt?.answers || (result as any)?.answers || {};
  });

  useEffect(() => {
    const current = attempt?.answers || (result as any)?.answers;
    if (current && Object.keys(current).length > 0) {
      setLoadedAnswers(current);
    } else {
      const targetId = result.attemptId || result.id;
      if (targetId) {
        getAttemptById(targetId).then(att => {
          if (att?.answers && Object.keys(att.answers).length > 0) {
            setLoadedAnswers(att.answers);
          }
        }).catch(() => {});
      }
    }
  }, [attempt, result]);

  const studentAnswers = loadedAnswers;

  // Multiple essay questions score mapping (questionId -> score)
  const [essayScores, setEssayScores] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    essayQuestions.forEach(q => {
      if (result.essayGrades?.[q.id]?.score !== undefined) {
        map[q.id] = result.essayGrades[q.id].score;
      } else if (result.essayScore !== undefined && essayQuestions.length === 1) {
        map[q.id] = result.essayScore;
      } else {
        map[q.id] = 0;
      }
    });
    return map;
  });

  // Multiple essay questions feedback mapping (questionId -> feedback)
  const [essayFeedbacks, setEssayFeedbacks] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    essayQuestions.forEach(q => {
      if (result.essayGrades?.[q.id]?.feedback) {
        map[q.id] = result.essayGrades[q.id].feedback;
      } else if (result.essayFeedback && essayQuestions.length === 1) {
        map[q.id] = result.essayFeedback;
      } else {
        map[q.id] = '';
      }
    });
    return map;
  });

  const [loadingAiMap, setLoadingAiMap] = useState<Record<string, boolean>>({});
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [showPrintView, setShowPrintView] = useState<boolean>(false);

  if (!isOpen) return null;

  // Calculate sum of essay scores
  const totalEssayScore = Number(
    essayQuestions.reduce((sum, q) => sum + (essayScores[q.id] ?? 0), 0).toFixed(2)
  );
  const totalMaxEssayPoints = Number(
    essayQuestions.reduce((sum, q) => sum + (q.points || 1), 0).toFixed(2)
  );

  // Full 4-part score breakdown
  const currentBreakdown = React.useMemo(() => {
    const gradesMapForBreakdown: Record<string, { score: number }> = {};
    essayQuestions.forEach(q => {
      gradesMapForBreakdown[q.id] = { score: essayScores[q.id] ?? 0 };
    });
    return calculateExamSubmissionBreakdown(
      exam,
      questions,
      studentAnswers,
      gradesMapForBreakdown,
      totalEssayScore
    );
  }, [exam, questions, studentAnswers, essayScores, totalEssayScore]);

  // Check if multiple choice is correct
  const isMultipleChoiceCorrect = (q: Question) => {
    return checkMCCorrect(studentAnswers[q.id], q.correctOption, q.options);
  };

  // Check fill blank
  const isFillBlankCorrect = (q: Question) => {
    return checkFBCorrect(studentAnswers[q.id], q.acceptableAnswers, q.correctOption, q.sampleAnswer);
  };

  // Calculate True/False details using the official 0.25 formula
  const getTrueFalseBreakdown = (q: Question) => {
    const studentChoice = studentAnswers[q.id] || {};
    const tfResult = evalTF(studentChoice, q.subQuestions, q.points || 1);
    const subList = q.subQuestions || [];
    const items = subList.map(sub => {
      const detail = tfResult.subDetails[sub.key] || {
        student: null,
        correct: sub.correct,
        isMatch: false
      };
      return {
        key: sub.key,
        text: sub.text,
        studentVal: detail.student,
        correctVal: detail.correct,
        isMatch: detail.isMatch,
        points: sub.points ?? 0.25
      };
    });

    return { 
      items, 
      matchCount: tfResult.subMatches, 
      earnedPoints: tfResult.earnedPoints, 
      maxPoints: q.points || 1 
    };
  };

  // Call AI to suggest essay grade for a specific essay question
  const handleAiSuggestSingleEssay = async (q: Question) => {
    setLoadingAiMap(prev => ({ ...prev, [q.id]: true }));
    try {
      const studentEssayAns = studentAnswers[q.id] || '';
      const apiRes = await fetch('/api/grade-essay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: q.prompt,
          sampleAnswer: q.sampleAnswer,
          rubric: q.rubric,
          studentAnswer: studentEssayAns,
          maxPoints: q.points || 2.5
        })
      });
      const apiJson = await apiRes.json();
      if (apiJson.success && apiJson.data) {
        const score = Number(apiJson.data.score || 0);
        setEssayScores(prev => ({ ...prev, [q.id]: score }));
        const fb = `${apiJson.data.feedback || ''}\n• Điểm mạnh: ${apiJson.data.strengths || ''}\n• Cần cải thiện: ${apiJson.data.improvements || ''}`.trim();
        setEssayFeedbacks(prev => ({ ...prev, [q.id]: fb }));
      }
    } catch (err) {
      console.error('Lỗi khi AI gợi ý chấm bài:', err);
    } finally {
      setLoadingAiMap(prev => ({ ...prev, [q.id]: false }));
    }
  };

  const { profile } = useAuth();
  const [systemTeachers, setSystemTeachers] = useState<string[]>([]);

  useEffect(() => {
    getAllUsers().then(users => {
      const list = users
        .filter(u => u.role === 'teacher' || u.role === 'admin')
        .map(u => u.displayName || u.username)
        .filter((x): x is string => Boolean(x));
      // Remove duplicates
      const uniqueList = Array.from(new Set(list));
      setSystemTeachers(uniqueList);
    }).catch(() => {});
  }, []);

  const [graderName, setGraderName] = useState<string>(
    result.essayGradedBy || profile?.displayName || 'Giáo viên phụ trách'
  );

  // Save manual essay grades for all essay questions
  const handleSaveTeacherGrade = async () => {
    setIsSaving(true);
    setSaveSuccessMsg(null);
    try {
      const gradesMap: Record<string, {
        score: number;
        feedback: string;
        questionNumber: number;
        maxPoints: number;
        gradedBy: string;
        gradedAt: string;
      }> = {};

      const now = new Date().toISOString();
      const finalGraderName = graderName.trim() || 'Giáo viên phụ trách';

      essayQuestions.forEach(q => {
        gradesMap[q.id] = {
          score: essayScores[q.id] ?? 0,
          feedback: essayFeedbacks[q.id] || '',
          questionNumber: q.questionNumber,
          maxPoints: q.points || 1,
          gradedBy: finalGraderName,
          gradedAt: now
        };
      });

      const combinedFeedback = essayQuestions.length === 1
        ? (essayFeedbacks[essayQuestions[0]?.id] || 'Đã được giáo viên chấm và ghi nhận điểm.')
        : essayQuestions.map(q => `Câu ${q.questionNumber}: ${essayFeedbacks[q.id] || 'Đạt ' + (essayScores[q.id] ?? 0) + 'đ'}`).join(' | ');

      const updatedResult = await gradeEssaySubmission(
        result.attemptId || result.id,
        totalEssayScore,
        combinedFeedback,
        false, // Marked as teacher graded
        finalGraderName,
        gradesMap,
        profile?.id || 'teacher'
      );

      // Instant local reflection so UI updates immediately
      if (updatedResult) {
        result.score = updatedResult.score;
        result.hasEssayGraded = true;
        result.essayScore = totalEssayScore;
        result.objectiveScore = updatedResult.objectiveScore;
        result.graderId = updatedResult.graderId;
        result.essayGradedBy = updatedResult.essayGradedBy;
        result.essayGradedAt = updatedResult.essayGradedAt;
        result.lastUpdatedById = updatedResult.lastUpdatedById;
        result.lastUpdatedBy = updatedResult.lastUpdatedBy;
        result.lastUpdatedAt = updatedResult.lastUpdatedAt;
        result.graderHistory = updatedResult.graderHistory;
        result.status = 'completed';
      }

      setSaveSuccessMsg(`Đã lưu thành công điểm tự luận (+${totalEssayScore}đ)! Tổng điểm mới: ${result.score} điểm.`);
      setTimeout(() => {
        onGradedSuccess();
        onClose();
      }, 1200);
    } catch (err: any) {
      console.error('Lỗi lưu điểm tự luận:', err);
    } finally {
      setIsSaving(false);
    }
  };

  // State & handler for direct score override / manual adjustments
  const [manualScore, setManualScore] = useState<number>(result.score);
  const [manualReason, setManualReason] = useState<string>('');
  const [isSavingManual, setIsSavingManual] = useState<boolean>(false);
  const [showManualSection, setShowManualSection] = useState<boolean>(essayQuestions.length === 0);

  const handleSaveManualScore = async () => {
    setIsSavingManual(true);
    try {
      const updated = await updateExamResultScore(
        result.attemptId || result.id,
        manualScore,
        manualReason || 'Giáo viên chỉnh sửa điểm trực tiếp',
        profile?.displayName || 'Giáo viên bộ môn',
        profile?.id || 'teacher'
      );
      if (updated) {
        result.score = updated.score;
        result.percentage = updated.percentage;
        result.lastUpdatedAt = updated.lastUpdatedAt;
        result.lastUpdatedBy = updated.lastUpdatedBy;
        result.graderHistory = updated.graderHistory;
        setSaveSuccessMsg(`Đã lưu thành công điểm điều chỉnh: ${updated.score} điểm.`);
        setTimeout(() => {
          onGradedSuccess();
          onClose();
        }, 1200);
      }
    } catch (e) {
      console.error('Lỗi điều chỉnh điểm:', e);
    } finally {
      setIsSavingManual(false);
    }
  };

  return (
    <div className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs overflow-y-auto animate-in fade-in ${isExpandedFs ? 'p-0' : 'p-0 sm:p-4'}`}>
      <div className={`bg-white shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 ${
        isExpandedFs
          ? 'w-screen h-screen rounded-none border-0'
          : 'rounded-none sm:rounded-3xl border-0 sm:border border-slate-200 w-full sm:max-w-4xl h-full sm:h-auto sm:max-h-[92vh]'
      }`}>
        
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md">
              <User className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-extrabold text-base leading-tight">
                  Chi tiết bài làm: {result.studentName}
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  Đầy đủ Trắc nghiệm & Tự luận
                </span>
                {result.classId && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                    Lớp {result.classId}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-300">
                Đề thi: {exam.title} • Nộp lúc: {new Date(result.submittedAt).toLocaleString('vi-VN')}
              </p>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsExpandedFs(prev => !prev)}
              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border border-slate-700 shadow-xs"
              title={isExpandedFs ? 'Thu gọn cửa sổ chấm bài' : 'Mở rộng toàn màn hình'}
            >
              {isExpandedFs ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              <span className="hidden sm:inline">{isExpandedFs ? 'Thu gọn' : 'Toàn màn hình'}</span>
            </button>
            <button
              onClick={() => setShowPrintView(true)}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border border-slate-700 shadow-xs"
              title="In hoặc xuất bài làm học sinh đầy đủ 4 phần (PDF)"
            >
              <Printer className="w-4 h-4 text-emerald-400" />
              <span className="hidden sm:inline">In bài làm (4 phần)</span>
            </button>
            <button 
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Score overview summary ribbon with 4 component parts */}
        <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-4">
              <div>
                <span className="text-slate-400 font-semibold block text-[10px] uppercase">Tổng điểm bài thi</span>
                {result.hasEssayGraded || (result.essayScore !== undefined && result.essayScore > 0) ? (
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-black text-purple-700 bg-purple-50 px-2.5 py-0.5 rounded-xl border border-purple-200">
                      {result.score} <span className="text-xs font-normal text-purple-500">/ {result.maxScore || 10}</span>
                    </span>
                    <span className="text-[11px] font-bold text-purple-600 hidden sm:inline">
                      (Trắc nghiệm: {result.objectiveScore ?? Math.max(0, Number(((result.score || 0) - (result.essayScore || 0)).toFixed(2)))}đ + Tự luận: +{result.essayScore}đ)
                    </span>
                  </div>
                ) : (
                  <span className="text-xl font-black text-slate-900">
                    {result.score} <span className="text-xs font-normal text-slate-400">/ {result.maxScore || 10}</span>
                  </span>
                )}
              </div>
              <div className="h-7 w-px bg-slate-200" />
              <div>
                <span className="text-slate-400 font-semibold block text-[10px] uppercase">Đúng / Sai</span>
                <span className="font-bold text-slate-800">
                  <span className="text-emerald-700">{result.correctCount} đúng</span> • <span className="text-rose-600">{result.wrongCount} sai</span>
                </span>
              </div>
              <div className="h-7 w-px bg-slate-200" />
              <div>
                <span className="text-slate-400 font-semibold block text-[10px] uppercase">Trạng thái tự luận</span>
                <span className={`inline-block font-bold px-2 py-0.5 rounded-full text-[10px] ${
                  result.status === 'pending_essay_grading'
                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                    : result.isAiGraded
                    ? 'bg-purple-100 text-purple-800 border border-purple-200'
                    : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                }`}>
                  {result.status === 'pending_essay_grading' 
                    ? `Chờ chấm tự luận (${essayQuestions.length} câu)` 
                    : result.isAiGraded 
                    ? '🤖 AI đã chấm' 
                    : '🧑‍🏫 Giáo viên đã chấm'}
                </span>
              </div>
            </div>

            {(result.tabViolations || result.focusExitCount) ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                <span>{Math.max(result.tabViolations || 0, result.focusExitCount || 0)} lần rời màn hình thi</span>
              </span>
            ) : (
              <span className="text-[11px] text-emerald-700 font-semibold">
                ✓ Không ghi nhận rời màn hình
              </span>
            )}
          </div>

          {((result.focusEvents && result.focusEvents.length > 0) || (attempt?.focusEvents && attempt.focusEvents.length > 0)) && (
            <div className="p-2.5 rounded-xl bg-amber-50/80 border border-amber-200 text-[11px] text-amber-950 space-y-1">
              <div className="font-bold">Lịch sử sự kiện rời màn hình (ghi nhận khách quan):</div>
              <ul className="list-disc pl-4 space-y-0.5 max-h-24 overflow-y-auto">
                {(result.focusEvents || attempt?.focusEvents || []).map((ev, idx) => (
                  <li key={idx}>
                    <span className="font-mono font-semibold mr-1.5">
                      {new Date(ev.timestamp).toLocaleTimeString('vi-VN')}
                    </span>
                    {ev.detail}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* 4 Parts Component Breakdown Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-slate-200/60">
            <div className="p-2 bg-white rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[10px] font-semibold text-slate-500 block truncate">Phần I: Trắc nghiệm</span>
              <span className="text-sm font-extrabold text-slate-800">
                {currentBreakdown.part1.earnedPoints} <span className="text-[10px] text-slate-400 font-normal">/ {currentBreakdown.part1.maxPoints}đ</span>
              </span>
              <span className="text-[9px] text-slate-400 block mt-0.5">{currentBreakdown.part1.questionCount} câu hỏi</span>
            </div>

            <div className="p-2 bg-white rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[10px] font-semibold text-slate-500 block truncate">Phần II: Đúng / Sai</span>
              <span className="text-sm font-extrabold text-slate-800">
                {currentBreakdown.part2.earnedPoints} <span className="text-[10px] text-slate-400 font-normal">/ {currentBreakdown.part2.maxPoints}đ</span>
              </span>
              <span className="text-[9px] text-slate-400 block mt-0.5">{currentBreakdown.part2.questionCount} câu hỏi</span>
            </div>

            <div className="p-2 bg-white rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[10px] font-semibold text-slate-500 block truncate">Phần III: Trả lời ngắn</span>
              <span className="text-sm font-extrabold text-slate-800">
                {currentBreakdown.part3.earnedPoints} <span className="text-[10px] text-slate-400 font-normal">/ {currentBreakdown.part3.maxPoints}đ</span>
              </span>
              <span className="text-[9px] text-slate-400 block mt-0.5">{currentBreakdown.part3.questionCount} câu hỏi</span>
            </div>

            <div className="p-2 bg-purple-50/60 rounded-xl border border-purple-200 shadow-2xs">
              <span className="text-[10px] font-semibold text-purple-700 block truncate">Phần IV: Tự luận</span>
              <span className="text-sm font-extrabold text-purple-900">
                {totalEssayScore} <span className="text-[10px] text-purple-500 font-normal">/ {totalMaxEssayPoints}đ</span>
              </span>
              <span className="text-[9px] text-purple-500 block mt-0.5">{essayQuestions.length} câu tự luận</span>
            </div>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">

          {saveSuccessMsg && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs flex items-center gap-2 animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{saveSuccessMsg}</span>
            </div>
          )}

          {/* SECTION 1: ESSAY GRADING SECTION (RENDERS ALL ESSAY QUESTIONS) */}
          {essayQuestions.length > 0 && (
            <div className="p-5 rounded-3xl border-2 border-indigo-200 bg-indigo-50/40 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-indigo-100 gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-indigo-600 text-white font-bold text-sm flex items-center justify-center shadow-xs">
                    ✍️
                  </span>
                  <div>
                    <h4 className="font-extrabold text-sm text-indigo-950">
                      Chấm điểm phần Tự luận ({essayQuestions.length} câu hỏi)
                    </h4>
                    <p className="text-[11px] text-indigo-800/80">
                      Hiển thị toàn bộ câu tự luận và bài làm của học sinh. Giáo viên chấm điểm từng câu và cộng vào tổng điểm bài thi.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center">
                  <span className="text-xs font-bold text-indigo-950 px-3 py-1 bg-white rounded-xl border border-indigo-200 shadow-2xs">
                    Tổng điểm tự luận: <strong className="text-indigo-600 font-black">{totalEssayScore}</strong> / {totalMaxEssayPoints}đ
                  </span>
                </div>
              </div>

              {/* Loop over ALL essay questions */}
              <div className="space-y-5">
                {essayQuestions.map((q, idx) => {
                  const studentAns = studentAnswers[q.id];
                  const hasAnswered = typeof studentAns === 'string' && studentAns.trim().length > 0;
                  const isAiLoading = Boolean(loadingAiMap[q.id]);
                  const qMaxPoints = q.points || 2.5;

                  return (
                    <div 
                      key={q.id} 
                      className="p-4 bg-white rounded-2xl border border-indigo-100 shadow-xs space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-lg bg-indigo-700 text-white font-bold text-xs flex items-center justify-center">
                            {q.questionNumber || idx + 1}
                          </span>
                          <span className="font-extrabold text-xs text-slate-900">
                            Câu {q.questionNumber || idx + 1}: Câu hỏi Tự luận
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            Tối đa: {qMaxPoints} điểm
                          </span>
                        </div>

                        <button
                          type="button"
                          disabled={isAiLoading || !hasAnswered}
                          onClick={() => handleAiSuggestSingleEssay(q)}
                          className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-bold transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          title="Nhờ AI gợi ý chấm điểm cho câu này"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>{isAiLoading ? 'Đang đọc bài...' : 'AI gợi ý chấm'}</span>
                        </button>
                      </div>

                      {/* Prompt */}
                      <div className="space-y-1 text-xs">
                        <span className="font-bold text-slate-700 block">Đề bài:</span>
                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-slate-900 leading-relaxed font-medium">
                          <MathRenderer content={q.prompt} />
                        </div>
                      </div>

                      {/* Image if attached */}
                      {q.imageUrl && (
                        <div className="p-2 bg-slate-50 rounded-xl border border-slate-200 inline-block">
                          <img src={q.imageUrl} alt="Hình minh họa" className="max-h-48 rounded-lg object-contain bg-white" />
                        </div>
                      )}

                      {/* Student's written answer */}
                      <div className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-700 block">Bài làm của học sinh:</span>
                          {!hasAnswered ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                              Chưa làm câu này
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                              Đã nộp bài ({studentAns.split(/\s+/).filter(Boolean).length} từ • {studentAns.length} ký tự)
                            </span>
                          )}
                        </div>

                        {hasAnswered ? (
                          <div className="p-4 bg-slate-50/80 rounded-2xl border-2 border-indigo-300 text-slate-900 leading-relaxed font-sans whitespace-pre-wrap text-sm min-h-[90px] shadow-2xs">
                            {studentAns}
                          </div>
                        ) : (
                          <div className="p-4 bg-rose-50/50 rounded-2xl border border-dashed border-rose-300 text-rose-700 text-xs italic">
                            (Học sinh để trống câu này, không nhập bài làm)
                          </div>
                        )}
                      </div>

                      {/* Sample answer / Rubric */}
                      {(q.sampleAnswer || q.rubric) && (
                        <div className="p-3 bg-emerald-50/70 rounded-xl border border-emerald-200 text-xs text-emerald-950 space-y-1">
                          <span className="font-bold text-emerald-900 block">Đáp án mẫu & Biểu điểm:</span>
                          {q.sampleAnswer && <p className="whitespace-pre-line text-[11px] leading-relaxed">{q.sampleAnswer}</p>}
                          {q.rubric && <p className="text-[10px] text-emerald-800 italic mt-1">Thang điểm chi tiết: {q.rubric}</p>}
                        </div>
                      )}

                      {/* Teacher Grading Inputs for this question */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
                        <div>
                          <label className="block text-xs font-bold text-indigo-950 mb-1">
                            Điểm câu {q.questionNumber || idx + 1}:
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              step="0.25"
                              min="0"
                              max={qMaxPoints}
                              value={essayScores[q.id] ?? 0}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value) || 0;
                                const clamped = Math.max(0, Math.min(qMaxPoints, val));
                                setEssayScores(prev => ({ ...prev, [q.id]: clamped }));
                              }}
                              className="w-24 p-2 text-sm font-black text-indigo-950 bg-white border-2 border-indigo-300 rounded-xl focus:ring-2 focus:ring-indigo-500"
                            />
                            <span className="text-xs font-bold text-slate-600">/ {qMaxPoints} điểm</span>
                          </div>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-xs font-bold text-indigo-950 mb-1">
                            Lời phê / Nhận xét câu {q.questionNumber || idx + 1}:
                          </label>
                          <input
                            type="text"
                            value={essayFeedbacks[q.id] || ''}
                            onChange={(e) => setEssayFeedbacks(prev => ({ ...prev, [q.id]: e.target.value }))}
                            placeholder="Nhận xét ưu điểm, lỗi sai hoặc hướng dẫn sửa..."
                            className="w-full p-2 text-xs bg-white border border-indigo-200 rounded-xl focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Grader Name Customization */}
              <div className="p-3.5 bg-white rounded-2xl border border-indigo-200 shadow-2xs space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Giáo viên chấm bài:</span>
                  </label>
                  <div className="flex items-center gap-2 flex-1 max-w-sm">
                    <input
                      type="text"
                      value={graderName}
                      onChange={(e) => setGraderName(e.target.value)}
                      placeholder="Nhập tên giáo viên chấm..."
                      className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl font-medium focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                    />
                  </div>
                </div>

                {systemTeachers.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-1 text-[11px]">
                    <span className="text-slate-400 font-semibold">Chọn nhanh:</span>
                    {systemTeachers.map((name) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() => setGraderName(name)}
                        className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold transition-all cursor-pointer ${
                          graderName === name
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                            : 'bg-slate-100 hover:bg-indigo-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Save All Essays Button */}
              <div className="pt-3 border-t border-indigo-100 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-indigo-900 font-semibold">
                  Tổng điểm tự luận sẽ được cộng: <span className="font-black text-sm text-indigo-700">{totalEssayScore}đ</span> / {totalMaxEssayPoints}đ
                </div>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSaveTeacherGrade}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? 'Đang lưu điểm...' : `Lưu điểm tất cả ${essayQuestions.length} câu tự luận`}</span>
                </button>
              </div>
            </div>
          )}

          {/* SECTION: DIRECT SCORE ADJUSTMENT & AUDIT HISTORY */}
          <div className="p-4 rounded-2xl border border-sky-200 bg-sky-50/50 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-xl bg-sky-600 text-white flex items-center justify-center font-bold text-xs shadow-xs">
                  ⚙️
                </span>
                <div>
                  <h4 className="font-bold text-xs text-sky-950">
                    Điều chỉnh điểm thi trực tiếp & Lịch sử sửa đổi
                  </h4>
                  <p className="text-[10px] text-sky-800">
                    Dành cho giáo viên muốn sửa điểm trực tiếp, cộng điểm thưởng hoặc hiệu chỉnh điểm số học sinh.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowManualSection(!showManualSection)}
                className="text-xs font-bold text-sky-700 hover:text-sky-900 cursor-pointer"
              >
                {showManualSection ? 'Thu gọn ▲' : 'Mở bảng sửa điểm ▼'}
              </button>
            </div>

            {showManualSection && (
              <div className="pt-3 border-t border-sky-100 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Điểm số mới (Thang điểm {result.maxScore || 10}):
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max={result.maxScore || 10}
                      value={manualScore}
                      onChange={(e) => setManualScore(parseFloat(e.target.value) || 0)}
                      className="w-full px-3 py-2 text-sm font-black bg-white border border-sky-300 rounded-xl focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Lý do điều chỉnh (lưu vào nhật ký):
                    </label>
                    <input
                      type="text"
                      placeholder="Ví dụ: Cộng điểm phát biểu, sửa câu 3..."
                      value={manualReason}
                      onChange={(e) => setManualReason(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-sky-300 rounded-xl focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-slate-500">
                    Điểm hiện tại: <strong>{result.score}đ</strong> → Điểm mới: <strong className="text-sky-700 font-black">{manualScore}đ</strong>
                  </span>
                  <button
                    type="button"
                    disabled={isSavingManual}
                    onClick={handleSaveManualScore}
                    className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs shadow-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSavingManual ? 'Đang cập nhật...' : 'Lưu điểm điều chỉnh'}</span>
                  </button>
                </div>

                {/* Audit History Log */}
                {result.graderHistory && result.graderHistory.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-sky-200/60">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1.5">
                      Nhật ký chấm & sửa đổi điểm số:
                    </span>
                    <div className="space-y-1">
                      {result.graderHistory.map((h, i) => (
                        <div key={i} className="text-[10px] text-slate-600 flex items-center justify-between bg-white/80 px-2 py-1 rounded-lg border border-sky-100">
                          <span>
                            <strong>{h.graderName}</strong>: {h.action}
                          </span>
                          <span className="font-mono text-slate-400">
                            {new Date(h.timestamp).toLocaleString('vi-VN')} • {h.score}đ
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* SECTION 2: QUESTION BY QUESTION DETAILED BREAKDOWN */}
          <div className="space-y-4">
            <h4 className="font-extrabold text-sm text-slate-900 pb-2 border-b border-slate-200 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-emerald-600" />
              Chi tiết toàn bộ bài thi theo từng câu hỏi & Đáp án học sinh
            </h4>

            <div className="space-y-4">
              {questions.map((q) => {
                const qType = q.type || 'multiple_choice';

                return (
                  <div key={q.id} className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs space-y-3">
                    
                    {/* Question Header */}
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-lg bg-slate-900 text-white font-bold text-[11px] flex items-center justify-center">
                          {q.questionNumber}
                        </span>
                        <span className="font-bold text-slate-800">
                          Câu {q.questionNumber}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                          {qType === 'multiple_choice' && 'Phần I: Trắc nghiệm 4 lựa chọn'}
                          {qType === 'true_false' && 'Phần II: Đúng / Sai 4 ý'}
                          {qType === 'fill_blank' && 'Phần III: Trả lời ngắn'}
                          {qType === 'essay' && 'Phần IV: Tự luận'}
                        </span>
                      </div>

                      {/* Status badge */}
                      {qType === 'multiple_choice' && (
                        !studentAnswers[q.id] ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                            Chưa trả lời (0đ)
                          </span>
                        ) : isMultipleChoiceCorrect(q) ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            <Check className="w-3.5 h-3.5" /> Đúng (+{q.points || 1}đ)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                            <X className="w-3.5 h-3.5" /> Sai (0đ)
                          </span>
                        )
                      )}

                      {qType === 'fill_blank' && (
                        isFillBlankCorrect(q) ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            <Check className="w-3.5 h-3.5" /> Đúng (+{q.points || 1}đ)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                            <X className="w-3.5 h-3.5" /> Sai (0đ)
                          </span>
                        )
                      )}

                      {qType === 'essay' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                          Đạt {essayScores[q.id] ?? 0} / {q.points || 2.5}đ
                        </span>
                      )}
                    </div>

                    {/* Prompt */}
                    <div className="text-xs sm:text-sm font-semibold text-slate-900 leading-relaxed">
                      <MathRenderer content={q.prompt} />
                    </div>

                    {/* Image if attached */}
                    {q.imageUrl && (
                      <div className="p-2 bg-slate-50 rounded-xl border border-slate-200 inline-block">
                        <img src={q.imageUrl} alt="Hình minh họa" className="max-h-48 rounded-lg object-contain bg-white" />
                      </div>
                    )}

                    {/* DẠNG 1: MULTIPLE CHOICE */}
                    {qType === 'multiple_choice' && q.options && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        {(['A', 'B', 'C', 'D'] as const).map(key => {
                          const text = q.options?.[key];
                          if (!text && text !== '0') return null;
                          const canonicalCorrect = resolveCanonicalOptionLetter(q.correctOption, q.options);
                          const canonicalChosen = resolveCanonicalOptionLetter(studentAnswers[q.id], q.options);
                          const isCorrect = canonicalCorrect === key;
                          const isChosen = canonicalChosen === key;

                          let style = 'bg-slate-50 border-slate-200 text-slate-700';
                          if (isCorrect && isChosen) {
                            style = 'bg-emerald-100/80 border-2 border-emerald-500 text-emerald-950 font-bold shadow-2xs';
                          } else if (isCorrect) {
                            style = 'bg-emerald-50 border-2 border-emerald-400 text-emerald-950 font-bold';
                          } else if (isChosen) {
                            style = 'bg-rose-100/80 border-2 border-rose-500 text-rose-950 font-bold shadow-2xs';
                          }

                          return (
                            <div key={key} className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 transition-all ${style}`}>
                              <div className="flex items-center gap-2">
                                <span className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[10px] ${
                                  isCorrect ? 'bg-emerald-600 text-white' : isChosen ? 'bg-rose-600 text-white' : 'bg-slate-200 text-slate-700'
                                }`}>
                                  {key}
                                </span>
                                <span><MathRenderer content={text} inline /></span>
                              </div>
                              {isChosen && isCorrect && (
                                <span className="text-[10px] font-extrabold text-emerald-900 bg-emerald-200 px-2 py-0.5 rounded-full uppercase border border-emerald-400 flex items-center gap-1 shrink-0">
                                  ✓ Học sinh chọn (ĐÚNG)
                                </span>
                              )}
                              {isChosen && !isCorrect && (
                                <span className="text-[10px] font-extrabold text-rose-900 bg-rose-200 px-2 py-0.5 rounded-full uppercase border border-rose-400 flex items-center gap-1 shrink-0">
                                  ✗ Học sinh chọn (SAI)
                                </span>
                              )}
                              {!isChosen && isCorrect && (
                                <span className="text-[10px] font-bold text-emerald-700 uppercase shrink-0">
                                  Đáp án đúng
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* DẠNG 2: TRUE / FALSE CHI TIẾT TỪNG Ý (ĐÚNG Ý NÀO TÍNH 0.25 Ý ĐÓ) */}
                    {qType === 'true_false' && (() => {
                      const tfBreakdown = getTrueFalseBreakdown(q);
                      return (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                            <span>Chi tiết 4 khẳng định Đúng / Sai:</span>
                            <span className="text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                              Đạt {tfBreakdown.earnedPoints} / {tfBreakdown.maxPoints} điểm (Đúng {tfBreakdown.matchCount}/4 ý • 0.25đ/ý)
                            </span>
                          </div>

                          <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100 text-xs">
                            {tfBreakdown.items.map((sub) => (
                              <div key={sub.key} className="p-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                <div className="flex items-start gap-2 flex-1">
                                  <span className="w-5 h-5 rounded-md bg-indigo-100 text-indigo-700 font-bold text-[11px] flex items-center justify-center shrink-0">
                                    {sub.key}
                                  </span>
                                  <div className="text-slate-800">
                                    <MathRenderer content={sub.text} inline />
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                    sub.studentVal === true
                                      ? 'bg-blue-50 text-blue-800 border-blue-200'
                                      : sub.studentVal === false
                                      ? 'bg-slate-100 text-slate-800 border-slate-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                  }`}>
                                    HS: <strong>{sub.studentVal === true ? 'ĐÚNG' : sub.studentVal === false ? 'SAI' : 'Chưa chọn'}</strong>
                                  </span>

                                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px] border border-slate-200">
                                    Đáp án: <strong>{sub.correctVal ? 'ĐÚNG' : 'SAI'}</strong>
                                  </span>

                                  {sub.isMatch ? (
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px] flex items-center gap-1 border border-emerald-300">
                                      <Check className="w-3 h-3 text-emerald-700" />
                                      <span>ĐÚNG (+0.25đ)</span>
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold text-[10px] flex items-center gap-1 border border-rose-300">
                                      <X className="w-3 h-3 text-rose-700" />
                                      <span>SAI (0đ)</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    {/* DẠNG 3: FILL IN THE BLANK */}
                    {qType === 'fill_blank' && (
                      <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1.5">
                        <div className="flex items-center gap-2">
                          <span className="text-slate-500 font-medium">Học sinh điền:</span>
                          <strong className={`px-2 py-0.5 rounded ${
                            isFillBlankCorrect(q) ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                          }`}>
                            {studentAnswers[q.id] || '(Để trống)'}
                          </strong>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-slate-500 font-medium">Đáp án chuẩn:</span>
                          <strong className="text-emerald-700">
                            {(q.acceptableAnswers || []).join(' hoặc ')}
                          </strong>
                        </div>
                      </div>
                    )}

                    {/* DẠNG 4: ESSAY IN DETAILED LIST */}
                    {qType === 'essay' && (
                      <div className="p-3 bg-indigo-50/50 rounded-xl border border-indigo-200 text-xs space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-indigo-950">Bài làm của học sinh:</span>
                          <span className="font-bold text-indigo-700 bg-white px-2 py-0.5 rounded border border-indigo-200">
                            Điểm: {essayScores[q.id] ?? 0} / {q.points || 2.5}đ
                          </span>
                        </div>
                        <div className="p-2.5 bg-white rounded-lg border border-indigo-100 font-mono text-slate-800 whitespace-pre-line text-[11px]">
                          {studentAnswers[q.id] || '(Học sinh để trống)'}
                        </div>
                        {essayFeedbacks[q.id] && (
                          <div className="text-[11px] text-indigo-900 bg-indigo-100/50 p-2 rounded-lg">
                            <strong>Nhận xét:</strong> {essayFeedbacks[q.id]}
                          </div>
                        )}
                      </div>
                    )}

                  </div>
                );
              })}
            </div>
          </div>

        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 text-xs shrink-0">
          <button
            onClick={() => setShowPrintView(true)}
            className="px-4 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold rounded-xl cursor-pointer flex items-center gap-1.5 shadow-2xs"
          >
            <Printer className="w-4 h-4 text-emerald-600" />
            <span>In bài làm (4 phần)</span>
          </button>

          <button
            onClick={onClose}
            className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl cursor-pointer"
          >
            Đóng
          </button>
        </div>

      </div>

      {/* PRINTABLE REPORT OVERLAY (MODAL FOR PRINTING COMPLETE 4-SECTION STUDENT WORK) */}
      {showPrintView && (
        <div className="fixed inset-0 z-60 bg-white overflow-y-auto p-4 sm:p-8 animate-in fade-in print:p-0">
          <div className="max-w-4xl mx-auto space-y-6 bg-white text-slate-900">
            
            {/* Top Toolbar (Hidden on print) */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 print:hidden">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-600" />
                <h3 className="font-extrabold text-sm sm:text-base">
                  Bản in bài thi học sinh (Đầy đủ 4 phần)
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-md cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>In / Lưu PDF ngay</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintView(false)}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
                >
                  Quay lại
                </button>
              </div>
            </div>

            {/* Print Header */}
            <div className="border-b-2 border-slate-900 pb-4 space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider">HỆ THỐNG THI TRỰC TUYẾN EDUTEST</h4>
                  <h2 className="text-xl font-black text-slate-900 uppercase mt-0.5">{exam.title}</h2>
                  <p className="text-xs text-slate-600 font-medium">Môn: {exam.subjectName} • Khối {exam.grade}</p>
                </div>
                <div className="p-3 border-2 border-slate-900 rounded-xl text-center min-w-[120px]">
                  <span className="text-[10px] font-bold text-slate-500 uppercase block">ĐIỂM TỔNG KẾT</span>
                  <span className="text-2xl font-black text-slate-900">{result.score}</span>
                  <span className="text-xs text-slate-500"> / {result.maxScore || 10}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div>
                  <span className="text-slate-400 block text-[10px]">Họ và tên thí sinh:</span>
                  <strong className="text-slate-900">{result.studentName}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Lớp:</span>
                  <strong className="text-slate-900">{result.classId || 'Tự do'}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Thời gian nộp bài:</span>
                  <strong className="text-slate-900">{new Date(result.submittedAt).toLocaleString('vi-VN')}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Kết quả:</span>
                  <strong className={result.score >= (exam.passScore || 5) ? 'text-emerald-700' : 'text-rose-700'}>
                    {result.score >= (exam.passScore || 5) ? 'ĐẠT YÊU CẦU' : 'CHƯA ĐẠT'}
                  </strong>
                </div>

                <div>
                  <span className="text-slate-400 block text-[10px]">Điểm trắc nghiệm (TN):</span>
                  <strong className="text-indigo-900">
                    {result.objectiveScore ?? Math.max(0, Number(((result.score || 0) - (result.essayScore || 0)).toFixed(2)))} điểm
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Điểm tự luận (TL):</span>
                  <strong className="text-purple-700">
                    {result.hasEssayGraded ? `+${result.essayScore || 0} điểm` : 'Chưa chấm'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Giáo viên chấm thi:</span>
                  <strong className="text-slate-900 font-bold">
                    {result.lastUpdatedBy || result.essayGradedBy || profile?.displayName || 'Chưa xác định'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Thời điểm chấm / cập nhật:</span>
                  <strong className="text-slate-700">
                    {result.lastUpdatedAt ? new Date(result.lastUpdatedAt).toLocaleString('vi-VN') : result.essayGradedAt ? new Date(result.essayGradedAt).toLocaleString('vi-VN') : '---'}
                  </strong>
                </div>
              </div>
            </div>

            {/* Questions by Section */}
            {/* PHẦN 1: TRẮC NGHIỆM */}
            <div className="space-y-3">
              <h4 className="text-xs font-black uppercase text-indigo-950 bg-indigo-50 p-2 rounded-lg border border-indigo-100">
                PHẦN I: CÂU TRẮC NGHIỆM NHIỀU PHƯƠNG ÁN LỰA CHỌN
              </h4>
              <div className="space-y-3">
                {questions.filter(q => (q.type || 'multiple_choice') === 'multiple_choice').map(q => {
                  const studentAns = studentAnswers[q.id];
                  const isCorrect = isMultipleChoiceCorrect(q);
                  return (
                    <div key={q.id} className="p-3 border border-slate-200 rounded-xl text-xs space-y-2 break-inside-avoid">
                      <div className="flex justify-between font-bold">
                        <span>Câu {q.questionNumber}: <MathRenderer content={q.prompt} inline /></span>
                        <span className={isCorrect ? 'text-emerald-700' : 'text-rose-600'}>
                          {isCorrect ? `Đúng (+${q.points || 1}đ)` : 'Sai (0đ)'}
                        </span>
                      </div>
                      <div className="flex gap-4 text-[11px]">
                        <span>Học sinh chọn: <strong>{studentAns || 'Chưa chọn'}</strong></span>
                        <span>Đáp án chuẩn: <strong className="text-emerald-700">{q.correctOption}</strong></span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* PHẦN 2: ĐÚNG / SAI */}
            <div className="space-y-3">
              <h4 className="text-xs font-black uppercase text-emerald-950 bg-emerald-50 p-2 rounded-lg border border-emerald-100">
                PHẦN II: CÂU TRẮC NGHIỆM ĐÚNG / SAI
              </h4>
              <div className="space-y-3">
                {questions.filter(q => q.type === 'true_false').map(q => {
                  const breakdown = getTrueFalseBreakdown(q);
                  return (
                    <div key={q.id} className="p-3 border border-slate-200 rounded-xl text-xs space-y-2 break-inside-avoid">
                      <div className="flex justify-between font-bold">
                        <span>Câu {q.questionNumber}: <MathRenderer content={q.prompt} inline /></span>
                        <span className="text-emerald-700">Đạt {breakdown.earnedPoints} / {breakdown.maxPoints}đ</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                        {breakdown.items.map(sub => (
                          <div key={sub.key} className="p-2 bg-slate-50 rounded border border-slate-200 flex justify-between">
                            <span>{sub.key}) <MathRenderer content={sub.text} inline /></span>
                            <span>HS: <strong>{sub.studentVal === true ? 'Đ' : sub.studentVal === false ? 'S' : '-'}</strong> | ĐA: <strong>{sub.correctVal ? 'Đ' : 'S'}</strong> ({sub.isMatch ? '+0.25đ' : '0đ'})</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* PHẦN 3: ĐIỀN KẾT QUẢ */}
            <div className="space-y-3">
              <h4 className="text-xs font-black uppercase text-amber-950 bg-amber-50 p-2 rounded-lg border border-amber-100">
                PHẦN III: CÂU HỎI TRẢ LỜI NGẮN / ĐIỀN KẾT QUẢ
              </h4>
              <div className="space-y-3">
                {questions.filter(q => q.type === 'fill_blank').map(q => {
                  const isCorrect = isFillBlankCorrect(q);
                  return (
                    <div key={q.id} className="p-3 border border-slate-200 rounded-xl text-xs space-y-1.5 break-inside-avoid">
                      <div className="flex justify-between font-bold">
                        <span>Câu {q.questionNumber}: <MathRenderer content={q.prompt} inline /></span>
                        <span className={isCorrect ? 'text-emerald-700' : 'text-rose-600'}>
                          {isCorrect ? `Đúng (+${q.points || 1}đ)` : 'Sai (0đ)'}
                        </span>
                      </div>
                      <div className="flex gap-4 text-[11px]">
                        <span>Thí sinh điền: <strong>{studentAnswers[q.id] || '(Để trống)'}</strong></span>
                        <span>Đáp án chuẩn: <strong className="text-emerald-700">{(q.acceptableAnswers || []).join(' hoặc ')}</strong></span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* PHẦN 4: TỰ LUẬN */}
            {essayQuestions.length > 0 && (
              <div className="space-y-3">
                <h4 className="text-xs font-black uppercase text-purple-950 bg-purple-50 p-2 rounded-lg border border-purple-100">
                  PHẦN IV: CÂU HỎI TỰ LUẬN
                </h4>
                <div className="space-y-4">
                  {essayQuestions.map(q => (
                    <div key={q.id} className="p-4 border-2 border-slate-300 rounded-xl text-xs space-y-2.5 break-inside-avoid">
                      <div className="flex justify-between font-bold">
                        <span>Câu {q.questionNumber}: <MathRenderer content={q.prompt} inline /></span>
                        <span className="text-indigo-800">Điểm: {essayScores[q.id] ?? 0} / {q.points || 2.5}đ</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-700 text-[11px] block mb-1">Bài làm thí sinh:</span>
                        <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 font-mono whitespace-pre-line text-[11px]">
                          {studentAnswers[q.id] || '(Học sinh để trống câu này)'}
                        </div>
                      </div>
                      {essayFeedbacks[q.id] && (
                        <div className="p-2.5 bg-indigo-50 rounded-lg border border-indigo-100 text-[11px] text-indigo-950">
                          <strong>Lời phê của giáo viên:</strong> {essayFeedbacks[q.id]}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Signature Box */}
            <div className="grid grid-cols-2 gap-8 pt-8 pb-4 text-center text-xs">
              <div>
                <p className="font-bold uppercase tracking-wider">THÍ SINH DỰ THI</p>
                <p className="text-[10px] text-slate-400 italic">(Ký và ghi rõ họ tên)</p>
                <div className="h-16 flex items-end justify-center">
                  <span className="text-[11px] font-medium text-slate-700 italic border-b border-dashed border-slate-300 pb-0.5">
                    {result.studentName}
                  </span>
                </div>
                <p className="font-bold text-slate-800 mt-1">{result.studentName}</p>
                <p className="text-[10px] text-slate-400">Lớp: {result.classId || 'Tự do'}</p>
              </div>
              <div>
                <p className="font-bold uppercase tracking-wider">GIÁO VIÊN CHẤM THI</p>
                <p className="text-[10px] text-slate-400 italic">(Xác nhận từ tài khoản giáo viên)</p>
                <div className="h-16 flex items-end justify-center">
                  <span className="text-[11px] font-serif italic text-indigo-900 border-b border-dashed border-slate-300 pb-0.5">
                    (Đã ký điện tử xác nhận điểm)
                  </span>
                </div>
                <p className="font-extrabold text-slate-900 text-xs mt-1">
                  {result.lastUpdatedBy || result.essayGradedBy || profile?.displayName || 'Giáo viên phụ trách'}
                </p>
                {(result.lastUpdatedAt || result.essayGradedAt) && (
                  <p className="text-[10px] text-slate-500 italic">
                    Thời điểm: {new Date(result.lastUpdatedAt || result.essayGradedAt || '').toLocaleString('vi-VN')}
                  </p>
                )}
                {result.lastUpdatedBy && result.essayGradedBy && result.lastUpdatedBy !== result.essayGradedBy && (
                  <p className="text-[9px] text-indigo-600 italic">
                    (Chấm ban đầu bởi: {result.essayGradedBy})
                  </p>
                )}
              </div>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};
