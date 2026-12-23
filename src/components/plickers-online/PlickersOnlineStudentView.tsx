import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  CheckCircle2,
  XCircle,
  Trophy,
  Lock,
  Loader2,
  Send,
  User,
  Zap,
  ChevronRight,
  AlertCircle,
  MonitorPlay,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getPlickersStudents } from '../../services/db';
import { PlickersStudent } from '../../types';
import {
  OPTION_LETTERS,
  PlickersOnlineParticipant,
  PlickersOnlineResponse,
  PlickersOnlineRoom,
  StudentJoinDraft,
} from '../../types/plickersOnline';
import {
  computeElapsedQuestionMs,
  computeFinalSummaryRows,
  formatResponseTime,
  joinRoom,
  saveStudentJoinDraft,
  submitStudentAnswer,
  subscribeParticipants,
  subscribeResponses,
  subscribeRoom,
  updateParticipantSelfPacedIndex,
} from '../../services/plickersOnlineService';
import { useFullscreen } from '../../hooks/useFullscreen';

interface PlickersOnlineStudentViewProps {
  roomCode: string;
  initialDraft?: StudentJoinDraft | null;
  onExit: () => void;
}

export const PlickersOnlineStudentView: React.FC<PlickersOnlineStudentViewProps> = ({
  roomCode,
  initialDraft,
  onExit,
}) => {
  const { user, profile } = useAuth();
  const [room, setRoom] = useState<PlickersOnlineRoom | null>(null);
  const [roomMissing, setRoomMissing] = useState(false);
  const [participants, setParticipants] = useState<PlickersOnlineParticipant[]>([]);
  const [participantsLoaded, setParticipantsLoaded] = useState(false);
  const [responses, setResponses] = useState<PlickersOnlineResponse[]>([]);

  // Identity state
  const [identity, setIdentity] = useState<StudentJoinDraft | null>(
    initialDraft && initialDraft.roomCode === roomCode.toUpperCase()
      ? initialDraft
      : null
  );
  const [roster, setRoster] = useState<PlickersStudent[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [selectedRosterId, setSelectedRosterId] = useState('');
  const [manualName, setManualName] = useState(profile?.displayName || '');
  const [manualCode, setManualCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Answer submission state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(0);

  // Self-paced local question pointer & timer
  const [selfIdx, setSelfIdx] = useState<number>(0);
  const [selfDone, setSelfDone] = useState<boolean>(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const selfQuestionStartRef = useRef<number>(Date.now());
  const { isFullscreen, toggleFullscreen } = useFullscreen();

  useEffect(() => {
    setParticipantsLoaded(false);
    setConnectionError(null);
    const unsubRoom = subscribeRoom(
      roomCode,
      (next) => {
        setConnectionError(null);
        if (!next) {
          setRoomMissing(true);
        } else {
          setRoomMissing(false);
          setRoom(next);
        }
      },
      () => {
        setConnectionError('Mất kết nối máy chủ. Đang tự động kết nối lại...');
      }
    );
    const unsubPart = subscribeParticipants(
      roomCode,
      (list) => {
        setParticipants(list);
        setParticipantsLoaded(true);
      },
      () => {
        setConnectionError('Không thể đồng bộ danh sách lớp. Vui lòng kiểm tra mạng.');
      }
    );
    const unsubResp = subscribeResponses(
      roomCode,
      setResponses,
      () => {
        setConnectionError('Không thể đồng bộ kết quả trả lời. Vui lòng kiểm tra mạng.');
      }
    );
    return () => {
      unsubRoom();
      unsubPart();
      unsubResp();
    };
  }, [roomCode]);

  // Load class roster when room loads
  useEffect(() => {
    if (!room || !room.classId || room.classId === 'general' || room.classId === 'all_students') {
      return;
    }
    setRosterLoading(true);
    getPlickersStudents(room.classId)
      .then((list) => {
        setRoster(list.filter((s) => s.status !== 'disabled'));
      })
      .catch(() => {})
      .finally(() => setRosterLoading(false));
  }, [room?.classId]);

  // Ensure reconnecting student is marked online again (only after initial snapshot and while room is open)
  const hasSelfParticipant = Boolean(
    identity && participants.some((p) => p.studentId === identity.studentId)
  );
  useEffect(() => {
    if (
      participantsLoaded &&
      identity &&
      room &&
      room.status !== 'ended' &&
      !roomMissing &&
      !hasSelfParticipant
    ) {
      joinRoom({
        roomCode: room.roomCode,
        studentId: identity.studentId,
        studentCode: identity.studentCode,
        displayName: identity.displayName,
        className: identity.className,
      }).catch(() => {});
    }
  }, [participantsLoaded, identity, room?.roomCode, room?.status, roomMissing, hasSelfParticipant]);

  // Sync self-paced progress from participant doc on reconnect
  const myParticipant = useMemo(() => {
    if (!identity) return undefined;
    return participants.find((p) => p.studentId === identity.studentId);
  }, [participants, identity]);

  useEffect(() => {
    if (room?.mode === 'self_paced' && myParticipant) {
      if (myParticipant.completedAt) {
        setSelfDone(true);
      } else if (
        typeof myParticipant.currentQuestionIndex === 'number' &&
        myParticipant.currentQuestionIndex > selfIdx
      ) {
        setSelfIdx(myParticipant.currentQuestionIndex);
      }
    }
  }, [room?.mode, myParticipant?.completedAt, myParticipant?.currentQuestionIndex]);

  // Reset self-paced timer whenever question index changes
  useEffect(() => {
    selfQuestionStartRef.current = Date.now();
  }, [selfIdx]);

  const activeQuestionIdx =
    room?.mode === 'self_paced' ? selfIdx : room?.currentQuestionIndex ?? 0;

  // Timer tick
  useEffect(() => {
    if (!room || !room.settings.timerEnabled) {
      setRemainingSec(0);
      return;
    }
    const tick = () => {
      if (room.status === 'waiting') {
        setRemainingSec(room.settings.timePerQuestionSec);
        return;
      }
      if (room.status === 'ended' || (room.mode === 'sync' && room.isAnswerRevealed)) {
        setRemainingSec(0);
        return;
      }
      const elapsedMs =
        room.mode === 'sync'
          ? computeElapsedQuestionMs(room, Date.now())
          : Math.max(0, Date.now() - selfQuestionStartRef.current);
      const rem = Math.max(
        0,
        Math.ceil(room.settings.timePerQuestionSec - elapsedMs / 1000)
      );
      setRemainingSec(rem);
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [room, selfIdx]);

  // Clear submit error when switching questions
  useEffect(() => {
    setSubmitError(null);
  }, [activeQuestionIdx]);

  const myCurrentResponse = useMemo(() => {
    if (!identity) return undefined;
    return responses.find(
      (r) => r.questionIndex === activeQuestionIdx && r.studentId === identity.studentId
    );
  }, [responses, identity, activeQuestionIdx]);

  const myRank = useMemo(() => {
    if (!identity || participants.length === 0) return null;
    const rows = computeFinalSummaryRows(participants, 'score');
    return rows.find((r) => r.studentId === identity.studentId)?.rank ?? null;
  }, [participants, identity]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!room) return;
    setJoinError(null);

    let studentId = '';
    let displayName = '';
    let studentCode = '';

    if (selectedRosterId) {
      const found = roster.find((s) => s.id === selectedRosterId);
      if (!found) {
        setJoinError('Vui lòng chọn đúng họ tên của em trong danh sách lớp.');
        return;
      }
      studentId = found.id;
      displayName = found.displayName;
      studentCode = found.studentCode || '';
    } else {
      const cleanName = manualName.trim();
      if (cleanName.length < 2) {
        setJoinError('Vui lòng nhập đầy đủ họ và tên của em.');
        return;
      }
      // Deterministic safe ID for guest/manual join so reconnect preserves progress
      const safeSlug = cleanName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .slice(0, 24);
      studentId =
        user?.uid ||
        `hs_${safeSlug}_${(manualCode.trim() || '0').replace(/[^a-zA-Z0-9]/g, '')}`;
      displayName = cleanName;
      studentCode = manualCode.trim();
    }

    setJoining(true);
    try {
      const draft: StudentJoinDraft = {
        roomCode: room.roomCode,
        studentId,
        studentCode: studentCode || undefined,
        displayName,
        className: room.className || 'Chung',
      };
      await joinRoom(draft);
      saveStudentJoinDraft(draft);
      setIdentity(draft);
    } catch (err) {
      console.error('joinRoom error:', err);
      setJoinError('Không thể tham gia phòng. Vui lòng thử lại.');
    } finally {
      setJoining(false);
    }
  };

  const handlePickOption = async (optIdx: number) => {
    if (!room || !identity) return;
    if (submitting) return;
    if (room.status !== 'running') return;
    if (room.mode === 'sync' && (room.isQuestionLocked || room.isAnswerRevealed)) return;
    if (myCurrentResponse && room.settings.lockAfterSubmit) return;

    setSubmitError(null);
    setSubmitting(true);
    try {
      const res = await submitStudentAnswer({
        roomCode: room.roomCode,
        studentId: identity.studentId,
        studentName: identity.displayName,
        questionIndex: activeQuestionIdx,
        selectedOption: optIdx,
        clientResponseTimeMs:
          room.mode === 'self_paced'
            ? Math.max(0, Date.now() - selfQuestionStartRef.current)
            : undefined,
      });
      if (!res.ok) {
        setSubmitError(res.reason);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelfPacedNext = async () => {
    if (!room || !identity) return;
    const nextIdx = selfIdx + 1;
    try {
      if (nextIdx >= room.questions.length) {
        setSelfDone(true);
        await updateParticipantSelfPacedIndex(
          room.roomCode,
          identity.studentId,
          room.questions.length - 1,
          true
        );
      } else {
        setSelfIdx(nextIdx);
        await updateParticipantSelfPacedIndex(
          room.roomCode,
          identity.studentId,
          nextIdx,
          false
        );
      }
    } catch {
      setSubmitError('Không thể cập nhật tiến độ lên máy chủ. Vui lòng kiểm tra kết nối mạng.');
    }
  };

  const handleLeave = () => {
    saveStudentJoinDraft(null);
    onExit();
  };

  if (roomMissing) {
    return (
      <div className="max-w-lg mx-auto my-10 bg-white rounded-3xl border border-rose-200 p-8 text-center space-y-4 shadow-sm">
        <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-lg font-black text-slate-900">
          Không tìm thấy phòng {roomCode}
        </h2>
        <p className="text-xs text-slate-600">
          Vui lòng kiểm tra lại mã phòng từ giáo viên.
        </p>
        <button
          type="button"
          onClick={handleLeave}
          className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
        >
          Quay lại nhập mã khác
        </button>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="max-w-lg mx-auto my-12 text-center space-y-2">
        <Loader2 className="w-7 h-7 animate-spin text-blue-600 mx-auto" />
        <p className="text-sm font-semibold text-slate-600">
          Đang kết nối tới phòng {roomCode}...
        </p>
      </div>
    );
  }

  // STEP 1: Student Identity Join Screen
  if (!identity) {
    return (
      <div className="max-w-xl mx-auto py-4 sm:py-8">
        <form
          onSubmit={handleJoin}
          className="bg-white rounded-3xl border-2 border-blue-200 shadow-lg overflow-hidden"
        >
          <div className="px-6 py-5 bg-gradient-to-r from-blue-600 to-blue-800 text-white space-y-1">
            <button
              type="button"
              onClick={handleLeave}
              className="text-xs font-bold text-blue-100 hover:text-white inline-flex items-center gap-1 mb-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Đổi mã phòng
            </button>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-lg bg-white text-blue-800 text-xs font-black tracking-widest">
                PHÒNG {room.roomCode}
              </span>
              <span className="text-xs font-semibold text-blue-100">
                Lớp: {room.className}
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-black">{room.examTitle}</h2>
          </div>

          <div className="p-5 sm:p-6 space-y-4">
            {joinError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{joinError}</span>
              </div>
            )}

            {rosterLoading ? (
              <div className="text-xs text-slate-500 flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                Đang tải danh sách học sinh lớp {room.className}...
              </div>
            ) : roster.length > 0 ? (
              <div className="space-y-1.5">
                <label className="block text-xs font-black text-slate-700 uppercase">
                  Chọn tên của em trong danh sách lớp {room.className}
                </label>
                <select
                  value={selectedRosterId}
                  onChange={(e) => {
                    setSelectedRosterId(e.target.value);
                    if (e.target.value) setManualName('');
                  }}
                  className="w-full px-3.5 py-3 rounded-xl border-2 border-blue-200 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-blue-600"
                >
                  <option value="">— Chọn họ tên học sinh —</option>
                  {roster.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.displayName} {s.studentCode ? `(${s.studentCode})` : ''}
                    </option>
                  ))}
                </select>
                <div className="text-center text-[11px] font-bold text-slate-400 pt-1">
                  — hoặc nhập thủ công nếu chưa có tên —
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Họ và tên học sinh
                </label>
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => {
                    setManualName(e.target.value);
                    if (e.target.value) setSelectedRosterId('');
                  }}
                  placeholder="VD: Nguyễn Văn An"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Mã HS / SBD (tùy chọn)
                </label>
                <input
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="VD: 01"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={joining}
              className="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-base font-black shadow-md cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {joining ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <MonitorPlay className="w-5 h-5" />
              )}
              <span>{joining ? 'Đang vào phòng...' : 'Vào phòng kiểm tra'}</span>
            </button>
          </div>
        </form>
      </div>
    );
  }

  // Common Student Header
  const currentQuestion = room.questions[activeQuestionIdx];
  // Strictly NEVER reveal correct answer before teacher clicks reveal (or ends room)
  const revealedCorrectIdx =
    room.status === 'ended' || (room.mode === 'sync' && room.isAnswerRevealed)
      ? room.revealedAnswers?.[String(activeQuestionIdx)]
      : undefined;

  const isLocked =
    room.status !== 'running' ||
    (room.mode === 'sync' && (room.isQuestionLocked || room.isAnswerRevealed));

  const studentHasSubmitted = Boolean(myCurrentResponse);
  const canClickOption =
    !isLocked &&
    !submitting &&
    (!studentHasSubmitted || !room.settings.lockAfterSubmit) &&
    !(room.settings.timerEnabled && room.mode === 'sync' && remainingSec === 0 && room.settings.autoLockOnTimeout);

  // ENDED OR SELF-PACED COMPLETED VIEW
  if (room.status === 'ended' || (room.mode === 'self_paced' && selfDone)) {
    const score = myParticipant?.totalScore ?? 0;
    const correctCount = myParticipant?.correctCount ?? 0;
    const wrongCount = myParticipant?.wrongCount ?? 0;
    const avgMs =
      myParticipant && myParticipant.answeredCount > 0
        ? Math.round(myParticipant.totalResponseTimeMs / myParticipant.answeredCount)
        : 0;

    return (
      <div className="max-w-xl mx-auto py-6">
        <div className="bg-white rounded-3xl border-2 border-blue-200 shadow-lg overflow-hidden text-center">
          <div className="p-6 bg-gradient-to-br from-blue-600 to-blue-800 text-white space-y-2">
            <Trophy className="w-12 h-12 text-amber-300 mx-auto" />
            <h2 className="text-2xl font-black">
              {room.status === 'ended'
                ? 'Đã kết thúc bài kiểm tra!'
                : 'Em đã hoàn thành tất cả câu hỏi!'}
            </h2>
            <p className="text-sm text-blue-100">
              {identity.displayName} · {room.examTitle}
            </p>
          </div>

          <div className="p-6 space-y-4">
            {room.status === 'ended' ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-2xl bg-blue-50 border border-blue-200">
                  <div className="text-[11px] font-bold text-blue-700">Tổng điểm</div>
                  <div className="text-2xl font-black text-blue-900">
                    {Number.isInteger(score) ? score : score.toFixed(2)}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                  <div className="text-[11px] font-bold text-emerald-700">Câu đúng</div>
                  <div className="text-2xl font-black text-emerald-800">
                    {correctCount}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200">
                  <div className="text-[11px] font-bold text-rose-700">Câu sai</div>
                  <div className="text-2xl font-black text-rose-800">
                    {wrongCount}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200">
                  <div className="text-[11px] font-bold text-amber-800">Thứ hạng</div>
                  <div className="text-2xl font-black text-amber-900">
                    {room.settings.showSpeedRanking && myRank ? `#${myRank}` : '—'}
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-sm font-semibold text-blue-900">
                Câu trả lời của em đã được ghi nhận. Vui lòng chờ giáo viên kết thúc bài thi để xem đáp án đúng và điểm tổng kết!
              </div>
            )}

            {room.status === 'ended' && room.settings.showResponseTime && avgMs > 0 && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">
                <Zap className="w-3.5 h-3.5 text-blue-600" />
                <span>Thời gian trả lời trung bình: {formatResponseTime(avgMs)}</span>
              </div>
            )}

            <div>
              <button
                type="button"
                onClick={handleLeave}
                className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold cursor-pointer"
              >
                Rời khỏi phòng kiểm tra
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // WAITING SCREEN BEFORE TEACHER STARTS
  if (room.status === 'waiting') {
    return (
      <div className="max-w-xl mx-auto py-8">
        <div className="bg-white rounded-3xl border-2 border-blue-200 shadow-md p-8 text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 border border-blue-200 flex items-center justify-center mx-auto">
            <Loader2 className="w-8 h-8 animate-spin" />
          </div>
          <span className="inline-block px-3 py-1 rounded-xl bg-blue-100 text-blue-800 text-xs font-black tracking-widest">
            MÃ PHÒNG: {room.roomCode}
          </span>
          <h2 className="text-xl font-black text-slate-900">
            Xin chào, {identity.displayName}!
          </h2>
          <p className="text-sm text-slate-600">
            Em đã vào phòng kiểm tra <strong>{room.examTitle}</strong>. Vui lòng chờ giáo viên nhấn <strong>Bắt đầu</strong>...
          </p>
          <button
            type="button"
            onClick={handleLeave}
            className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            Thoát / Đổi tên học sinh
          </button>
        </div>
      </div>
    );
  }

  // ACTIVE QUESTION VIEW
  const mySelected = myCurrentResponse?.selectedOption;
  const isMyAnswerCorrect =
    revealedCorrectIdx !== undefined && mySelected === revealedCorrectIdx;
  const isMyAnswerWrong =
    revealedCorrectIdx !== undefined &&
    mySelected !== undefined &&
    mySelected !== revealedCorrectIdx;

  return (
    <div className={isFullscreen ? 'fixed inset-0 z-50 bg-slate-50 overflow-y-auto p-3 sm:p-6 space-y-4' : 'max-w-4xl mx-auto space-y-4 pb-10'}>
      {connectionError && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
          <span>{connectionError}</span>
        </div>
      )}
      {/* Student Top Header Bar */}
      <div className="bg-white rounded-2xl border-2 border-blue-200 shadow-xs px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2 py-0.5 rounded-lg bg-blue-600 text-white text-xs font-black">
              {room.roomCode}
            </span>
            <h2 className="text-sm sm:text-base font-black text-slate-900 truncate">
              {room.examTitle}
            </h2>
          </div>
          <div className="text-xs text-slate-600 font-semibold flex items-center gap-1.5 mt-0.5">
            <User className="w-3.5 h-3.5 text-blue-600" />
            <span>{identity.displayName}</span>
            {room.settings.showScoreStats && myParticipant && (
              <span className="ml-2 px-2 py-0.5 rounded bg-blue-50 text-blue-800 font-black">
                Điểm: {Number.isInteger(myParticipant.totalScore) ? myParticipant.totalScore : myParticipant.totalScore.toFixed(2)}
              </span>
            )}
            {room.settings.showSpeedRanking && myRank && revealedCorrectIdx !== undefined && (
              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-black">
                Hạng #{myRank}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
            title={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4 text-blue-600" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <span className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-800 border border-blue-200 text-xs sm:text-sm font-black">
            Câu {activeQuestionIdx + 1} / {room.questions.length}
          </span>
          {room.settings.timerEnabled && (
            <span
              className={`px-3 py-1.5 rounded-xl text-sm font-black inline-flex items-center gap-1.5 border ${
                remainingSec <= 5 && room.status === 'running' && !room.isAnswerRevealed
                  ? 'bg-rose-50 text-rose-700 border-rose-300 animate-pulse'
                  : 'bg-blue-600 text-white border-blue-600'
              }`}
            >
              <Clock className="w-4 h-4" />
              {remainingSec}s
            </span>
          )}
        </div>
      </div>

      {/* Paused Banner */}
      {room.status === 'paused' && (
        <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs sm:text-sm font-bold text-center">
          Giáo viên đang tạm dừng bài kiểm tra. Vui lòng chờ trong giây lát...
        </div>
      )}

      {/* Question Card */}
      {currentQuestion && (
        <div className="bg-white rounded-3xl border-2 border-blue-200 shadow-sm p-5 sm:p-7 space-y-5">
          <div className="text-lg sm:text-xl font-bold text-slate-900 leading-relaxed whitespace-pre-wrap">
            {currentQuestion.prompt}
          </div>

          {currentQuestion.imageUrl && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 flex justify-center">
              <img
                src={currentQuestion.imageUrl}
                alt="Hình ảnh câu hỏi"
                className="max-h-72 object-contain rounded-xl"
              />
            </div>
          )}

          {submitError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Large Clickable A, B, C, D Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {OPTION_LETTERS.map((letter, idx) => {
              const isSelected = mySelected === idx;
              const isCorrectOption = revealedCorrectIdx === idx;
              const isWrongSelected =
                revealedCorrectIdx !== undefined && isSelected && idx !== revealedCorrectIdx;

              let btnClass =
                'border-blue-200 bg-white hover:border-blue-500 hover:bg-blue-50 text-slate-900';
              let badgeClass = 'bg-blue-600 text-white';

              if (revealedCorrectIdx !== undefined) {
                if (isCorrectOption) {
                  btnClass = 'border-emerald-500 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-300';
                  badgeClass = 'bg-emerald-600 text-white';
                } else if (isWrongSelected) {
                  btnClass = 'border-rose-500 bg-rose-50 text-rose-950';
                  badgeClass = 'bg-rose-600 text-white';
                } else {
                  btnClass = 'border-slate-200 bg-slate-50 text-slate-500 opacity-70';
                  badgeClass = 'bg-slate-400 text-white';
                }
              } else if (isSelected) {
                btnClass = 'border-blue-600 bg-blue-100 text-blue-950 ring-2 ring-blue-300';
                badgeClass = 'bg-blue-700 text-white';
              }

              return (
                <button
                  key={letter}
                  type="button"
                  disabled={!canClickOption}
                  onClick={() => handlePickOption(idx)}
                  className={`p-4 rounded-2xl border-2 text-left flex items-center gap-3.5 transition-all shadow-2xs active:scale-[0.98] disabled:cursor-default ${btnClass} ${
                    canClickOption ? 'cursor-pointer' : ''
                  }`}
                >
                  <span
                    className={`w-11 h-11 rounded-xl font-black text-lg flex items-center justify-center shrink-0 shadow-xs ${badgeClass}`}
                  >
                    {letter}
                  </span>
                  <span className="flex-1 text-sm sm:text-base font-bold leading-snug break-words">
                    {currentQuestion.options[idx]}
                  </span>
                  {isCorrectOption && (
                    <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                  )}
                  {isWrongSelected && (
                    <XCircle className="w-6 h-6 text-rose-600 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Feedback / Status Banner */}
          {revealedCorrectIdx !== undefined ? (
            <div
              className={`p-4 rounded-2xl border-2 flex flex-wrap items-center justify-between gap-3 ${
                isMyAnswerCorrect
                  ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                  : isMyAnswerWrong
                  ? 'bg-rose-50 border-rose-400 text-rose-950'
                  : 'bg-slate-50 border-slate-300 text-slate-800'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {isMyAnswerCorrect ? (
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                ) : (
                  <XCircle className="w-6 h-6 text-rose-600 shrink-0" />
                )}
                <div>
                  <div className="text-sm sm:text-base font-black">
                    {isMyAnswerCorrect
                      ? `Chính xác! +${myCurrentResponse?.pointsEarned ?? currentQuestion.points} điểm`
                      : isMyAnswerWrong
                      ? `Chưa đúng! Đáp án đúng là ${OPTION_LETTERS[revealedCorrectIdx]}`
                      : `Em chưa gửi đáp án. Đáp án đúng là ${OPTION_LETTERS[revealedCorrectIdx]}`}
                  </div>
                  <div className="text-xs font-semibold opacity-80">
                    Đáp án đúng: <strong>{OPTION_LETTERS[revealedCorrectIdx]}</strong>
                    {myParticipant && (
                      <>
                        {' '}
                        · Tổng điểm hiện tại:{' '}
                        <strong>
                          {Number.isInteger(myParticipant.totalScore)
                            ? myParticipant.totalScore
                            : myParticipant.totalScore.toFixed(2)}
                        </strong>
                      </>
                    )}
                    {room.settings.showSpeedRanking && myRank ? ` · Hạng #${myRank}` : ''}
                  </div>
                </div>
              </div>
              {room.settings.showResponseTime && myCurrentResponse && (
                <span className="px-2.5 py-1 rounded-xl bg-white/80 text-xs font-bold border border-black/10">
                  {formatResponseTime(myCurrentResponse.responseTimeMs)}
                </span>
              )}
            </div>
          ) : studentHasSubmitted ? (
            <div className="p-4 rounded-2xl bg-blue-50 border-2 border-blue-300 text-blue-950 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Send className="w-5 h-5 text-blue-600 shrink-0" />
                <div>
                  <div className="text-sm font-black">
                    Đã gửi câu trả lời: {OPTION_LETTERS[mySelected ?? 0]}
                  </div>
                  <div className="text-xs text-blue-800">
                    {room.mode === 'sync'
                      ? 'Vui lòng chờ giáo viên bấm HIỂN THỊ ĐÁP ÁN ĐÚNG...'
                      : 'Nhấn "Câu tiếp theo" để làm câu kế tiếp.'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {room.settings.showResponseTime && (
                  <span className="px-2.5 py-1 rounded-xl bg-white border border-blue-200 text-xs font-bold text-blue-800">
                    {formatResponseTime(myCurrentResponse?.responseTimeMs)}
                  </span>
                )}
                {room.settings.lockAfterSubmit && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-blue-600 text-white text-xs font-bold">
                    <Lock className="w-3 h-3" />
                    Đã khóa
                  </span>
                )}
                {room.mode === 'self_paced' && (
                  <button
                    type="button"
                    onClick={handleSelfPacedNext}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-black inline-flex items-center gap-1 cursor-pointer shadow-xs"
                  >
                    <span>
                      {activeQuestionIdx >= room.questions.length - 1
                        ? 'Hoàn thành bài thi'
                        : 'Câu tiếp theo'}
                    </span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ) : room.mode === 'sync' && room.isQuestionLocked ? (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs sm:text-sm font-bold flex items-center justify-center gap-2">
              <Lock className="w-4 h-4" />
              <span>Đã hết thời gian trả lời. Chờ giáo viên hiển thị đáp án đúng...</span>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};
