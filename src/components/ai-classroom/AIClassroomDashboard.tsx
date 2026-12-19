import React, { useMemo } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  EyeOff,
  Lock,
  Play,
  Send,
  Square,
  Users,
  AlertTriangle,
  History,
} from 'lucide-react';
import { Question } from '../../types';
import {
  AnswerChoice,
  RecognitionStatus,
  ResponseSessionRecord,
  SeatPositionRecord,
  StudentAnswerRecord,
} from '../../types/aiClassroom';
import { MathRenderer } from '../common/MathRenderer';

interface AIClassroomDashboardProps {
  session: ResponseSessionRecord;
  questions: Question[];
  currentQuestion: Question;
  seats: SeatPositionRecord[];
  currentQuestionAnswers: StudentAnswerRecord[];
  isSyncing: boolean;
  onOpenQuestion: () => void;
  onCloseQuestion: () => void;
  onToggleRevealAnswer: () => void;
  onPrevQuestion: () => void;
  onNextQuestion: () => void;
  onManualOverride: (seat: SeatPositionRecord, answer: AnswerChoice) => void;
  onConfirmAndSyncEduTest: () => void;
  onExportExcel: () => void;
  onSelectStudentForScan: (seat: SeatPositionRecord) => void;
  activeStudentId?: string;
}

const CHOICES: AnswerChoice[] = ['A', 'B', 'C', 'D'];

function statusBadge(status: RecognitionStatus | 'MISSING') {
  switch (status) {
    case 'CONFIRMED':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30';
    case 'PENDING':
      return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30';
    case 'DETECTED':
      return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30';
    case 'LOW_CONFIDENCE':
      return 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30';
    case 'REJECTED':
      return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
    default:
      return 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700';
  }
}

export const AIClassroomDashboard: React.FC<AIClassroomDashboardProps> = ({
  session,
  questions,
  currentQuestion,
  seats,
  currentQuestionAnswers,
  isSyncing,
  onOpenQuestion,
  onCloseQuestion,
  onToggleRevealAnswer,
  onPrevQuestion,
  onNextQuestion,
  onManualOverride,
  onConfirmAndSyncEduTest,
  onExportExcel,
  onSelectStudentForScan,
  activeStudentId,
}) => {
  const answerByStudent = useMemo(() => {
    const map = new Map<string, StudentAnswerRecord>();
    for (const a of currentQuestionAnswers) map.set(a.studentId, a);
    return map;
  }, [currentQuestionAnswers]);

  const participatingSeats = useMemo(
    () => seats.filter((s) => s.isParticipating),
    [seats]
  );

  const stats = useMemo(() => {
    const counts: Record<AnswerChoice, number> = { A: 0, B: 0, C: 0, D: 0 };
    let answered = 0;
    let correct = 0;
    let pending = 0;
    for (const s of participatingSeats) {
      const a = answerByStudent.get(s.studentId);
      if (a?.answer) {
        counts[a.answer] += 1;
        answered += 1;
        if (a.status === 'PENDING' || a.status === 'LOW_CONFIDENCE') pending += 1;
        if (currentQuestion.correctOption && a.answer === currentQuestion.correctOption) {
          correct += 1;
        }
      }
    }
    const unanswered = Math.max(0, participatingSeats.length - answered);
    const accuracy = answered > 0 ? Math.round((correct / answered) * 100) : 0;
    return { counts, answered, unanswered, correct, pending, accuracy };
  }, [participatingSeats, answerByStudent, currentQuestion.correctOption]);

  const maxBar = Math.max(1, ...Object.values(stats.counts));

  return (
    <div className="space-y-4">
      {/* KPI Summary Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="p-3 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Lớp / Sĩ số</span>
            <Users className="w-3.5 h-3.5 text-blue-500" />
          </div>
          <p className="text-lg font-black text-slate-900 dark:text-slate-100 mt-0.5">
            {participatingSeats.length} HS
          </p>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {session.className}
          </p>
        </div>

        <div className="p-3 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Đã trả lời</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
          </div>
          <p className="text-lg font-black text-emerald-600 dark:text-emerald-300 mt-0.5">
            {stats.answered}
          </p>
          <p className="text-[10px] text-slate-500 dark:text-slate-400">
            Chờ xác nhận: {stats.pending}
          </p>
        </div>

        <div className="p-3 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Chưa trả lời</span>
            <Clock className="w-3.5 h-3.5 text-amber-500" />
          </div>
          <p className="text-lg font-black text-amber-600 dark:text-amber-300 mt-0.5">
            {stats.unanswered}
          </p>
          <p className="text-[10px] text-slate-500 dark:text-slate-400">
            Câu {session.currentQuestionIndex + 1}/{questions.length}
          </p>
        </div>

        <div className="p-3 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Tỷ lệ đúng</span>
            {session.isAnswerRevealed ? (
              <Eye className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Lock className="w-3.5 h-3.5 text-slate-400" />
            )}
          </div>
          <p className="text-lg font-black text-slate-900 dark:text-slate-100 mt-0.5">
            {session.isAnswerRevealed ? `${stats.accuracy}%` : '—'}
          </p>
          <p className="text-[10px] text-slate-500 dark:text-slate-400">
            {session.isAnswerRevealed
              ? `${stats.correct}/${stats.answered} đúng`
              : 'Ẩn đến khi GV chốt'}
          </p>
        </div>
      </div>

      {/* Question Card + Session Controls */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30">
              Câu {currentQuestion.questionNumber || session.currentQuestionIndex + 1} / {questions.length}
            </span>
            <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
              session.status === 'open'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                : session.status === 'finalized'
                ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30'
                : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
            }`}>
              {session.status === 'open'
                ? 'ĐANG MỞ NHẬN ĐÁP ÁN'
                : session.status === 'closed'
                ? 'ĐÃ ĐÓNG CÂU HỎI'
                : session.status === 'finalized'
                ? 'ĐÃ XÁC NHẬN & ĐỒNG BỘ'
                : 'CHƯA MỞ'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={onPrevQuestion}
              disabled={session.currentQuestionIndex <= 0}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              title="Câu trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onNextQuestion}
              disabled={session.currentQuestionIndex >= questions.length - 1}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              title="Câu tiếp"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {session.status !== 'open' ? (
              <button
                type="button"
                onClick={onOpenQuestion}
                disabled={session.status === 'finalized'}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Mở nhận đáp án</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onCloseQuestion}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Đóng câu hỏi</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleRevealAnswer}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {session.isAnswerRevealed ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Ẩn đáp án</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Xem đáp án đúng</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="text-sm text-slate-900 dark:text-slate-100 font-medium leading-relaxed">
          <MathRenderer content={currentQuestion.prompt} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {CHOICES.map((letter) => {
            const count = stats.counts[letter];
            const pct = stats.answered > 0 ? Math.round((count / stats.answered) * 100) : 0;
            const isCorrectOpt = session.isAnswerRevealed && currentQuestion.correctOption === letter;
            return (
              <div
                key={letter}
                className={`p-2.5 rounded-xl border space-y-1.5 ${
                  isCorrectOpt
                    ? 'bg-emerald-50 border-emerald-300 dark:bg-emerald-950/60 dark:border-emerald-500/40'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-6 h-6 rounded-md font-black text-xs flex items-center justify-center shrink-0 ${
                      isCorrectOpt
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100'
                    }`}>
                      {letter}
                    </span>
                    <span className="truncate text-slate-800 dark:text-slate-200">
                      <MathRenderer content={currentQuestion.options?.[letter] || ''} />
                    </span>
                  </div>
                  <span className="font-bold text-slate-600 dark:text-slate-300 shrink-0 tabular-nums">
                    {count} ({pct}%)
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      isCorrectOpt ? 'bg-emerald-500' : 'bg-blue-500/70'
                    }`}
                    style={{ width: `${Math.round((count / maxBar) * 100)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Student Responses Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Danh sách học sinh &amp; sửa nhanh đáp án nhận nhầm
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Bấm tên học sinh để gán luồng camera · Bấm A/B/C/D để xác nhận thủ công.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={onExportExcel}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất Excel</span>
            </button>
            <button
              type="button"
              onClick={onConfirmAndSyncEduTest}
              disabled={isSyncing || session.status === 'open'}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/90 hover:bg-emerald-600 dark:bg-emerald-500/20 dark:hover:bg-emerald-500/30 dark:text-emerald-200 dark:border dark:border-emerald-500/40 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              title="Chỉ đồng bộ điểm chính thức sau khi đóng câu hỏi và giáo viên xác nhận"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{session.syncedToEduTest ? 'Đồng bộ lại EduTest' : 'Xác nhận & Đồng bộ EduTest'}</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[380px]">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className="py-2 px-3">Ghế</th>
                <th className="py-2 px-3">Học sinh</th>
                <th className="py-2 px-3 text-center">Đáp án</th>
                <th className="py-2 px-3 text-center">Trạng thái</th>
                <th className="py-2 px-3 text-center">Tin cậy</th>
                <th className="py-2 px-3 text-center">Kết quả</th>
                <th className="py-2 px-3 text-right">Sửa / Xác nhận</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {participatingSeats.map((seat) => {
                const rec = answerByStudent.get(seat.studentId);
                const isSelected = activeStudentId === seat.studentId;
                const isCorrect =
                  session.isAnswerRevealed && rec?.answer && currentQuestion.correctOption
                    ? rec.answer === currentQuestion.correctOption
                    : undefined;
                const changes = Math.max(0, (rec?.history?.length || 1) - 1);

                return (
                  <tr
                    key={seat.studentId}
                    className={`transition-colors ${
                      isSelected
                        ? 'bg-emerald-50/70 dark:bg-emerald-500/10'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2 px-3 font-mono font-bold text-slate-600 dark:text-slate-300">
                      {seat.seatLabel}
                    </td>
                    <td className="py-2 px-3">
                      <button
                        type="button"
                        onClick={() => onSelectStudentForScan(seat)}
                        className="text-left cursor-pointer"
                      >
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {seat.studentName}
                        </p>
                        <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {seat.studentCode}
                          {changes > 0 && (
                            <span className="ml-1.5 inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-300">
                              <History className="w-2.5 h-2.5" />
                              đổi {changes} lần
                            </span>
                          )}
                        </p>
                      </button>
                    </td>
                    <td className="py-2 px-3 text-center">
                      {rec?.answer ? (
                        <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg font-black bg-slate-900 text-white dark:bg-slate-700">
                          {rec.answer}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-center">
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${statusBadge(rec?.status || 'MISSING')}`}>
                        {rec?.status || 'CHƯA TRẢ LỜI'}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-center tabular-nums text-slate-600 dark:text-slate-300">
                      {rec ? `${Math.round(rec.confidence * 100)}%` : '—'}
                    </td>
                    <td className="py-2 px-3 text-center">
                      {isCorrect === undefined ? (
                        <span className="text-slate-400">—</span>
                      ) : isCorrect ? (
                        <span className="text-emerald-600 dark:text-emerald-300 font-bold">Đúng</span>
                      ) : (
                        <span className="text-rose-600 dark:text-rose-300 font-bold inline-flex items-center gap-0.5">
                          <AlertTriangle className="w-3 h-3" />
                          Sai
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        {CHOICES.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => onManualOverride(seat, opt)}
                            disabled={session.status === 'finalized'}
                            className={`w-6 h-6 rounded text-[10px] font-bold border transition-colors cursor-pointer disabled:opacity-40 ${
                              rec?.answer === opt
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                            }`}
                            title={`Sửa thành ${opt}`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {participatingSeats.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Chưa có học sinh trong sơ đồ ghế. Hãy chuyển sang tab <strong>Sơ đồ chỗ ngồi</strong> để đồng bộ từ danh sách lớp.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
