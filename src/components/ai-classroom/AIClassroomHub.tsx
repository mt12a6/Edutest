import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  Download,
  Grid3X3,
  Hand,
  History,
  Lock,
  Play,
  RotateCcw,
  ShieldCheck,
  Upload,
  ScanFace,
} from 'lucide-react';
import { Exam, Question, SchoolClass } from '../../types';
import { useAuth } from '../../context/AuthContext';
import {
  AIClassroomBackupSnapshot,
  AnswerChoice,
  AnswerEngineInput,
  IntegrationLogRecord,
  ResponseSessionRecord,
  SeatPositionRecord,
  StudentAnswerRecord,
} from '../../types/aiClassroom';
import { processGestureInput } from '../../services/aiAnswerEngine';
import {
  createResponseSession,
  exportAIClassroomBackup,
  getIntegrationLogs,
  getRecentResponseSessions,
  getSeatPositions,
  getSessionAnswers,
  restoreAIClassroomBackup,
  saveManualAnswerOverride,
  saveStudentAnswerRecord,
  setSessionStatus,
  subscribeSeatPositions,
  subscribeSessionAnswers,
  updateResponseSession,
} from '../../services/aiClassroomService';
import {
  exportSessionReportExcel,
  fetchEduTestMultipleChoiceQuestions,
  syncConfirmedSessionToEduTest,
  syncRosterToSeatPositions,
} from '../../services/edutestConnector';
import { SeatMapManager } from './SeatMapManager';
import { HandGestureScanner } from './HandGestureScanner';
import { AIClassroomDashboard } from './AIClassroomDashboard';
import { MultimodalLivePanel } from './multimodal/MultimodalLivePanel';
import { DatasetPrivacyPanel } from './multimodal/DatasetPrivacyPanel';

interface AIClassroomHubProps {
  exams: Exam[];
  classes: SchoolClass[];
}

export const AIClassroomHub: React.FC<AIClassroomHubProps> = ({ exams, classes }) => {
  const { user, profile, activeRole } = useAuth();
  const isStaff = activeRole === 'teacher' || activeRole === 'admin';
  const teacherId = user?.uid || profile?.id || 'teacher';
  const teacherName = profile?.displayName || profile?.email || user?.email || 'Giáo viên';

  const [subTab, setSubTab] = useState<'live' | 'multimodal' | 'seats' | 'dataset' | 'logs'>('live');
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id || '');
  const [selectedExamId, setSelectedExamId] = useState<string>(
    exams.find((e) => !e.isHidden)?.id || exams[0]?.id || ''
  );
  const [seats, setSeats] = useState<SeatPositionRecord[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [session, setSession] = useState<ResponseSessionRecord | null>(null);
  const [answers, setAnswers] = useState<StudentAnswerRecord[]>([]);
  const [recentSessions, setRecentSessions] = useState<ResponseSessionRecord[]>([]);
  const [logs, setLogs] = useState<IntegrationLogRecord[]>([]);
  const [activeStudent, setActiveStudent] = useState<SeatPositionRecord | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || classes[0],
    [classes, selectedClassId]
  );

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  // Load seats & recent sessions for selected class
  useEffect(() => {
    if (!selectedClass?.id || !isStaff) return;
    let mounted = true;
    getSeatPositions(selectedClass.id).then((list) => {
      if (mounted) {
        setSeats(list);
        setActiveStudent((prev) => prev && list.some((s) => s.studentId === prev.studentId) ? prev : list[0] || null);
      }
    });
    getRecentResponseSessions(selectedClass.id).then((list) => {
      if (mounted) setRecentSessions(list);
    });
    const unsubSeats = subscribeSeatPositions(selectedClass.id, (list) => {
      if (mounted) setSeats(list);
    });
    return () => {
      mounted = false;
      unsubSeats();
    };
  }, [selectedClass?.id, isStaff]);

  // Subscribe to active session answers
  useEffect(() => {
    if (!session?.id || !isStaff) return;
    let mounted = true;
    getSessionAnswers(session.id).then((list) => {
      if (mounted) setAnswers(list);
    });
    const unsub = subscribeSessionAnswers(session.id, (list) => {
      if (mounted) setAnswers(list);
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, [session?.id, isStaff]);

  // Load logs when opening Logs tab
  useEffect(() => {
    if (subTab === 'logs' && isStaff) {
      getIntegrationLogs(session?.id).then(setLogs);
    }
  }, [subTab, session?.id, isStaff]);

  if (!isStaff) {
    return (
      <div className="max-w-lg mx-auto my-12 p-8 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5 text-slate-500 dark:text-slate-400" />
        </div>
        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
          Khu vực dành riêng cho Giáo viên &amp; Quản trị viên
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          AI Classroom (nhận diện cử chỉ tay) chỉ khả dụng khi đăng nhập bằng quyền Giáo viên hoặc Quản trị viên.
        </p>
      </div>
    );
  }

  const currentQuestion = questions[session?.currentQuestionIndex ?? 0] || questions[0];
  const currentQuestionAnswers = useMemo(
    () => (session ? answers.filter((a) => a.questionId === session.currentQuestionId) : []),
    [answers, session]
  );

  const handleStartNewSession = async () => {
    const exam = exams.find((e) => e.id === selectedExamId);
    if (!selectedClass || !exam) {
      showToast('err', 'Vui lòng chọn lớp học và đề thi hợp lệ.');
      return;
    }
    setIsBusy(true);
    try {
      const qList = await fetchEduTestMultipleChoiceQuestions(exam.id);
      if (qList.length === 0) {
        showToast('err', 'Đề thi này chưa có câu hỏi trắc nghiệm 4 lựa chọn (A/B/C/D).');
        return;
      }
      let classSeats = seats;
      if (classSeats.length === 0) {
        classSeats = await syncRosterToSeatPositions(selectedClass.id, 6, teacherName);
        setSeats(classSeats);
        setActiveStudent(classSeats[0] || null);
      }
      const created = await createResponseSession({
        classId: selectedClass.id,
        className: selectedClass.name,
        examId: exam.id,
        examTitle: exam.title,
        subjectName: exam.subjectName || 'Chung',
        teacherId,
        teacherName,
        currentQuestionId: qList[0].id,
        currentQuestionIndex: 0,
        questionNumber: qList[0].questionNumber || 1,
        totalQuestions: qList.length,
        totalStudents: classSeats.filter((s) => s.isParticipating).length,
      });
      setQuestions(qList);
      setAnswers([]);
      setSession(created);
      setSubTab('live');
      showToast('ok', `Đã tạo phiên AI Classroom (${qList.length} câu). Nhấn "Mở nhận đáp án" để bắt đầu.`);
    } catch (err: any) {
      showToast('err', err?.message || 'Không thể khởi tạo phiên.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleResumeSession = async (target: ResponseSessionRecord) => {
    setIsBusy(true);
    try {
      const qList = await fetchEduTestMultipleChoiceQuestions(target.examId);
      setQuestions(qList);
      setSession(target);
      setSubTab('live');
    } catch (err: any) {
      showToast('err', err?.message || 'Không thể mở lại phiên cũ.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleGestureCandidate = async (input: AnswerEngineInput) => {
    if (!session) return null;
    const existing = answers.find(
      (a) => a.questionId === input.questionId && a.studentId === input.studentId
    );
    const out = processGestureInput(input, session, existing);
    if (out.accepted && out.record) {
      setAnswers((prev) => [
        ...prev.filter((a) => a.id !== out.record!.id),
        out.record!,
      ]);
      await saveStudentAnswerRecord(out.record, out.event);
    }
    return out;
  };

  const handleManualOverride = async (seat: SeatPositionRecord, answer: AnswerChoice) => {
    if (!session || !currentQuestion) return;
    try {
      const existing = answers.find(
        (a) => a.questionId === currentQuestion.id && a.studentId === seat.studentId
      );
      const updated = await saveManualAnswerOverride({
        session,
        student: seat,
        questionId: currentQuestion.id,
        questionNumber: currentQuestion.questionNumber || session.currentQuestionIndex + 1,
        answer,
        existing,
        teacherId,
        teacherName,
      });
      setAnswers((prev) => [...prev.filter((a) => a.id !== updated.id), updated]);
    } catch (err: any) {
      showToast('err', err?.message || 'Lỗi sửa đáp án.');
    }
  };

  const moveQuestion = async (nextIdx: number) => {
    if (!session || nextIdx < 0 || nextIdx >= questions.length) return;
    const q = questions[nextIdx];
    const updates: Partial<ResponseSessionRecord> = {
      currentQuestionIndex: nextIdx,
      currentQuestionId: q.id,
      questionNumber: q.questionNumber || nextIdx + 1,
      isAnswerRevealed: false,
      status: session.status === 'finalized' ? 'finalized' : 'closed',
    };
    setSession({ ...session, ...updates });
    await updateResponseSession(session.id, updates);
  };

  const handleSyncEduTest = async () => {
    if (!session) return;
    setIsBusy(true);
    try {
      const res = await syncConfirmedSessionToEduTest({
        session,
        seats,
        answers,
        questions,
        teacherId,
        teacherName,
      });
      setSession({ ...session, status: 'finalized', syncedToEduTest: true, syncedAt: Date.now() });
      showToast('ok', `Đã xác nhận và đồng bộ điểm của ${res.syncedStudents} học sinh sang EduTest!`);
    } catch (err: any) {
      showToast('err', err?.message || 'Không thể đồng bộ sang EduTest.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleBackupDownload = async () => {
    try {
      const snap = await exportAIClassroomBackup(teacherName, selectedClass?.id);
      const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `AIClassroom_Backup_${selectedClass?.name || 'all'}_${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('ok', 'Đã tải xuống bản sao lưu JSON (hỗ trợ rollback an toàn).');
    } catch (err: any) {
      showToast('err', err?.message || 'Không thể xuất sao lưu.');
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as AIClassroomBackupSnapshot;
      const res = await restoreAIClassroomBackup(parsed, teacherId, teacherName);
      if (selectedClass?.id) {
        const refreshedSeats = await getSeatPositions(selectedClass.id);
        setSeats(refreshedSeats);
      }
      showToast('ok', `Rollback thành công ${res.restoredCount} bản ghi AI Classroom.`);
    } catch (err: any) {
      showToast('err', err?.message || 'File sao lưu không hợp lệ.');
    }
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* Header */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-black text-slate-900 dark:text-slate-100">
              AI Classroom — Nhận diện cử chỉ bàn tay
            </h2>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30">
              1=A · 2=B · 3=C · 4=D
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>Tích hợp EduTest · Không nhận diện khuôn mặt · Không lưu video lớp học</span>
          </p>
        </div>

        {/* Sub-navigation */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setSubTab('live')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === 'live'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Hand className="w-3.5 h-3.5" />
            <span>Phiên học trực tiếp</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('seats')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === 'seats'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            <span>Sơ đồ chỗ ngồi ({seats.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('multimodal')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === 'multimodal'
                ? 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <ScanFace className="w-3.5 h-3.5" />
            <span>Đa phương thức</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('dataset')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === 'dataset'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>Dataset &amp; Riêng tư</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('logs')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === 'logs'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Nhật ký &amp; Sao lưu</span>
          </button>
        </div>
      </div>

      {toast && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold border ${
            toast.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/70 dark:border-emerald-500/30 dark:text-emerald-200'
              : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/70 dark:border-rose-500/30 dark:text-rose-200'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Session Launcher */}
      <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-xs min-w-[160px] flex-1">
          <span className="font-semibold text-slate-600 dark:text-slate-300">Lớp học</span>
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                Lớp {c.name} (Khối {c.grade})
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1 text-xs min-w-[240px] flex-[2]">
          <span className="font-semibold text-slate-600 dark:text-slate-300">Đề thi EduTest (Trắc nghiệm)</span>
          <select
            value={selectedExamId}
            onChange={(e) => setSelectedExamId(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
          >
            {exams.filter((e) => !e.isHidden).map((e) => (
              <option key={e.id} value={e.id}>
                {e.title} ({e.subjectName} · {e.questionCount || 0} câu)
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={handleStartNewSession}
          disabled={isBusy || !selectedClass || !selectedExamId}
          className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
        >
          <Play className="w-3.5 h-3.5" />
          <span>Tạo phiên AI mới</span>
        </button>
      </div>

      {/* Main Content */}
      {subTab === 'seats' && selectedClass && (
        <SeatMapManager
          selectedClass={selectedClass}
          seats={seats}
          teacherId={teacherId}
          teacherName={teacherName}
          onSeatsUpdated={(next) => {
            setSeats(next);
            if (!activeStudent && next[0]) setActiveStudent(next[0]);
          }}
          onSelectStudentForScan={(seat) => {
            setActiveStudent(seat);
            setSubTab('live');
          }}
        />
      )}

      {subTab === 'multimodal' && (
        <MultimodalLivePanel
          session={session}
          currentQuestion={currentQuestion || null}
          seats={seats}
          className={selectedClass?.name || ''}
          teacherId={teacherId}
          teacherName={teacherName}
          onOpenQuestion={async () => {
            if (!session) return;
            const next = { ...session, status: 'open' as const, questionOpenedAt: Date.now() };
            setSession(next);
            await setSessionStatus(session.id, 'open');
          }}
          onCloseQuestion={async () => {
            if (!session) return;
            const next = { ...session, status: 'closed' as const, questionClosedAt: Date.now() };
            setSession(next);
            await setSessionStatus(session.id, 'closed');
          }}
        />
      )}

      {subTab === 'dataset' && (
        <DatasetPrivacyPanel
          classId={selectedClass?.id || ''}
          sessionId={session?.id}
          teacherId={teacherId}
          teacherName={teacherName}
          role={activeRole === 'admin' ? 'admin' : 'teacher'}
        />
      )}

      {subTab === 'live' && (
        session && currentQuestion ? (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-5">
              <HandGestureScanner
                session={session}
                seats={seats}
                activeStudent={activeStudent}
                onSelectStudent={setActiveStudent}
                onGestureCandidate={handleGestureCandidate}
              />
            </div>
            <div className="xl:col-span-7">
              <AIClassroomDashboard
                session={session}
                questions={questions}
                currentQuestion={currentQuestion}
                seats={seats}
                currentQuestionAnswers={currentQuestionAnswers}
                isSyncing={isBusy}
                activeStudentId={activeStudent?.studentId}
                onSelectStudentForScan={setActiveStudent}
                onOpenQuestion={async () => {
                  const next = { ...session, status: 'open' as const, questionOpenedAt: Date.now() };
                  setSession(next);
                  await setSessionStatus(session.id, 'open');
                }}
                onCloseQuestion={async () => {
                  const next = { ...session, status: 'closed' as const, questionClosedAt: Date.now() };
                  setSession(next);
                  await setSessionStatus(session.id, 'closed');
                }}
                onToggleRevealAnswer={async () => {
                  const rev = !session.isAnswerRevealed;
                  setSession({ ...session, isAnswerRevealed: rev });
                  await updateResponseSession(session.id, { isAnswerRevealed: rev });
                }}
                onPrevQuestion={() => moveQuestion(session.currentQuestionIndex - 1)}
                onNextQuestion={() => moveQuestion(session.currentQuestionIndex + 1)}
                onManualOverride={handleManualOverride}
                onConfirmAndSyncEduTest={handleSyncEduTest}
                onExportExcel={() =>
                  exportSessionReportExcel({
                    session,
                    seats,
                    answers,
                    questions,
                    actorId: teacherId,
                    actorName: teacherName,
                  })
                }
              />
            </div>
          </div>
        ) : (
          <div className="p-6 rounded-2xl bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="text-center max-w-lg mx-auto space-y-2 py-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 flex items-center justify-center mx-auto">
                <Hand className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Chọn lớp, đề thi và nhấn "Tạo phiên AI mới"
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hoặc tiếp tục một phiên AI Classroom đã tạo trước đây bên dưới.
              </p>
            </div>

            {recentSessions.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Phiên gần đây của lớp {selectedClass?.name}
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {recentSessions.slice(0, 6).map((rs) => (
                    <button
                      key={rs.id}
                      type="button"
                      onClick={() => handleResumeSession(rs)}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 hover:border-emerald-500/50 text-left transition-colors cursor-pointer"
                    >
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {rs.examTitle}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {rs.className} · Câu {rs.currentQuestionIndex + 1}/{rs.totalQuestions} ·{' '}
                        {rs.syncedToEduTest ? 'Đã đồng bộ EduTest' : rs.status}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      )}

      {subTab === 'logs' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Database className="w-4 h-4 text-blue-500" />
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Sao lưu &amp; Rollback dữ liệu AI Classroom
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Schema v1 độc lập (<code className="font-mono">aic_*</code>) — không ảnh hưởng bảng dữ liệu EduTest gốc.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleBackupDownload}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Xuất Backup JSON</span>
              </button>
              <input
                ref={restoreInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={handleRestoreFile}
              />
              <button
                type="button"
                onClick={() => restoreInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600/90 hover:bg-amber-600 text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Khôi phục / Rollback</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
              <Upload className="w-3.5 h-3.5 text-emerald-500" />
              <span>Nhật ký tích hợp &amp; kiểm toán</span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[360px] overflow-y-auto text-xs">
              {logs.map((l) => (
                <div key={l.id} className="px-4 py-2.5 flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-800 dark:text-slate-200">{l.summary}</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      {l.action} · {l.actorName}
                    </p>
                  </div>
                  <span className="text-[10px] text-slate-400 whitespace-nowrap">
                    {new Date(l.timestamp).toLocaleString('vi-VN')}
                  </span>
                </div>
              ))}
              {logs.length === 0 && (
                <div className="py-8 text-center text-slate-400">Chưa có nhật ký tích hợp nào.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
