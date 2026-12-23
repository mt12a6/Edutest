import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Play,
  Pause,
  SkipForward,
  CheckCircle2,
  XCircle,
  Square,
  Clock,
  Users,
  Eye,
  Copy,
  Check,
  Zap,
  BarChart3,
  Trophy,
  Lock,
  Loader2,
  SlidersHorizontal,
  AlertCircle,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import {
  OPTION_LETTERS,
  PlickersOnlineParticipant,
  PlickersOnlineResponse,
  PlickersOnlineRoom,
} from '../../types/plickersOnline';
import {
  computeElapsedQuestionMs,
  endRoomAndFinalizeGrades,
  formatResponseTime,
  getTeacherAnswerKey,
  lockCurrentQuestion,
  moveToNextQuestion,
  pauseRoom,
  resumeRoom,
  revealAndGradeCurrentQuestion,
  startRoom,
  subscribeParticipants,
  subscribeResponses,
  subscribeRoom,
  updateRoomSettings,
} from '../../services/plickersOnlineService';
import { PlickersOnlineSummaryTable } from './PlickersOnlineSummaryTable';
import { useFullscreen } from '../../hooks/useFullscreen';

interface PlickersOnlineTeacherControlProps {
  roomCode: string;
  onBack: () => void;
}

export const PlickersOnlineTeacherControl: React.FC<PlickersOnlineTeacherControlProps> = ({
  roomCode,
  onBack,
}) => {
  const [room, setRoom] = useState<PlickersOnlineRoom | null>(null);
  const [roomMissing, setRoomMissing] = useState<boolean>(false);
  const [participants, setParticipants] = useState<PlickersOnlineParticipant[]>([]);
  const [responses, setResponses] = useState<PlickersOnlineResponse[]>([]);
  const [answerKey, setAnswerKey] = useState<Record<string, number>>({});
  const [activeTab, setActiveTab] = useState<'live' | 'summary'>('live');
  const [copied, setCopied] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [showQuickToggles, setShowQuickToggles] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const autoLockedQuestionRef = useRef<number | null>(null);
  const { isFullscreen, toggleFullscreen } = useFullscreen();

  useEffect(() => {
    setRoomMissing(false);
    setActionError(null);
    const unsubRoom = subscribeRoom(
      roomCode,
      (next) => {
        if (!next) {
          setRoomMissing(true);
        } else {
          setRoomMissing(false);
          setRoom(next);
        }
      },
      (err) => {
        setActionError(err?.message || 'Mất kết nối tới phòng kiểm tra. Đang thử kết nối lại...');
      }
    );
    const unsubPart = subscribeParticipants(
      roomCode,
      setParticipants,
      (err) => setActionError(err?.message || 'Không thể đồng bộ danh sách học sinh.')
    );
    const unsubResp = subscribeResponses(
      roomCode,
      setResponses,
      (err) => setActionError(err?.message || 'Không thể đồng bộ câu trả lời trực tiếp.')
    );
    getTeacherAnswerKey(roomCode)
      .then(setAnswerKey)
      .catch(() => {});

    return () => {
      unsubRoom();
      unsubPart();
      unsubResp();
    };
  }, [roomCode]);

  // Countdown timer synced to room.questionStartedAt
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
      if (room.status === 'ended' || room.isAnswerRevealed) {
        setRemainingSec(0);
        return;
      }
      const elapsedMs = computeElapsedQuestionMs(room, Date.now());
      const rem = Math.max(
        0,
        Math.ceil(room.settings.timePerQuestionSec - elapsedMs / 1000)
      );
      setRemainingSec(rem);

      // Auto-lock when timeout expires in sync mode
      if (
        rem === 0 &&
        room.mode === 'sync' &&
        room.status === 'running' &&
        room.settings.autoLockOnTimeout &&
        !room.isQuestionLocked &&
        autoLockedQuestionRef.current !== room.currentQuestionIndex
      ) {
        autoLockedQuestionRef.current = room.currentQuestionIndex;
        lockCurrentQuestion(room.roomCode).catch(() => {});
      }
    };

    tick();
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [room]);

  // Automatically switch to summary when room ends
  useEffect(() => {
    if (room?.status === 'ended') {
      setActiveTab('summary');
    }
  }, [room?.status]);

  const currentIdx = room?.currentQuestionIndex ?? 0;
  const currentQuestion = room?.questions[currentIdx];
  const revealedCorrectIdx =
    room?.isAnswerRevealed || room?.status === 'ended'
      ? room?.revealedAnswers?.[String(currentIdx)]
      : undefined;
  const teacherKnownCorrectIdx = answerKey[String(currentIdx)];

  const currentResponses = useMemo(() => {
    return responses
      .filter((r) => r.questionIndex === currentIdx)
      .sort((a, b) => a.submittedAt - b.submittedAt);
  }, [responses, currentIdx]);

  const responseByStudent = useMemo(() => {
    const map = new Map<string, PlickersOnlineResponse>();
    currentResponses.forEach((r) => map.set(r.studentId, r));
    return map;
  }, [currentResponses]);

  const submitOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    currentResponses.forEach((r, idx) => map.set(r.studentId, r.submitOrder || idx + 1));
    return map;
  }, [currentResponses]);

  const optionCounts = useMemo(() => {
    const counts = [0, 0, 0, 0];
    currentResponses.forEach((r) => {
      if (r.selectedOption >= 0 && r.selectedOption <= 3) counts[r.selectedOption] += 1;
    });
    return counts;
  }, [currentResponses]);

  const answeredCount = currentResponses.length;
  const waitingCount = Math.max(0, participants.length - answeredCount);

  const correctCount = useMemo(() => {
    if (revealedCorrectIdx === undefined) return 0;
    return currentResponses.filter((r) => r.selectedOption === revealedCorrectIdx).length;
  }, [currentResponses, revealedCorrectIdx]);

  const wrongCount = useMemo(() => {
    if (revealedCorrectIdx === undefined) return 0;
    return currentResponses.filter((r) => r.selectedOption !== revealedCorrectIdx).length;
  }, [currentResponses, revealedCorrectIdx]);

  const speedLeaderboard = useMemo(() => {
    return [...currentResponses]
      .filter((r) =>
        revealedCorrectIdx === undefined ? true : r.selectedOption === revealedCorrectIdx
      )
      .sort((a, b) => a.responseTimeMs - b.responseTimeMs)
      .slice(0, 6);
  }, [currentResponses, revealedCorrectIdx]);

  const handleCopyInviteLink = () => {
    const url = `${window.location.origin}/plickers-online?room=${roomCode}`;
    const fallbackCopy = () => {
      const el = document.createElement('textarea');
      el.value = url;
      document.body.appendChild(el);
      el.select();
      try { document.execCommand('copy'); } catch {}
      document.body.removeChild(el);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleStart = async () => {
    setBusyAction('start');
    setActionError(null);
    try {
      autoLockedQuestionRef.current = null;
      await startRoom(roomCode);
    } catch (err: any) {
      setActionError(err?.message || 'Không thể bắt đầu phòng kiểm tra.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTogglePause = async () => {
    if (!room) return;
    setBusyAction('pause');
    setActionError(null);
    try {
      if (room.status === 'running') {
        await pauseRoom(room.roomCode);
      } else if (room.status === 'paused') {
        await resumeRoom(room);
      }
    } catch (err: any) {
      setActionError(err?.message || 'Không thể cập nhật trạng thái tạm dừng.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevealCorrect = async () => {
    if (!room) return;
    setBusyAction('reveal');
    setActionError(null);
    try {
      await revealAndGradeCurrentQuestion(room.roomCode, currentIdx);
    } catch (err: any) {
      setActionError(err?.message || 'Không thể công bố đáp án và chấm điểm.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleNext = async () => {
    if (!room) return;
    setBusyAction('next');
    setActionError(null);
    try {
      autoLockedQuestionRef.current = null;
      const moved = await moveToNextQuestion(room);
      if (!moved) {
        setShowEndConfirm(true);
      }
    } catch (err: any) {
      setActionError(err?.message || 'Không thể chuyển sang câu tiếp theo.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleEndRoom = async () => {
    setBusyAction('end');
    setShowEndConfirm(false);
    setActionError(null);
    try {
      await endRoomAndFinalizeGrades(roomCode);
      setActiveTab('summary');
    } catch (err: any) {
      setActionError(err?.message || 'Không thể kết thúc phòng và tổng hợp điểm.');
    } finally {
      setBusyAction(null);
    }
  };

  const toggleSetting = async (key: keyof PlickersOnlineRoom['settings']) => {
    if (!room) return;
    setActionError(null);
    try {
      await updateRoomSettings(room.roomCode, {
        ...room.settings,
        [key]: !room.settings[key],
      });
    } catch (err: any) {
      setActionError(err?.message || 'Không thể cập nhật cài đặt phòng.');
    }
  };

  if (roomMissing) {
    return (
      <div className="p-10 text-center bg-white rounded-2xl border border-rose-200 space-y-3 max-w-lg mx-auto my-8">
        <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
        <p className="text-base font-black text-slate-900">
          Không tìm thấy phòng {roomCode}
        </p>
        <p className="text-xs text-slate-600">
          Phòng kiểm tra có thể đã bị xóa hoặc mã phòng không hợp lệ.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
        >
          Quay lại danh sách phòng
        </button>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="p-10 text-center bg-white rounded-2xl border border-blue-200 space-y-2">
        <Loader2 className="w-6 h-6 animate-spin text-blue-600 mx-auto" />
        <p className="text-sm font-semibold text-slate-600">
          Đang tải phòng điều khiển {roomCode}...
        </p>
      </div>
    );
  }

  const isLastQuestion = currentIdx >= room.questions.length - 1;
  const maxBar = Math.max(1, ...optionCounts);

  return (
    <div className={isFullscreen ? 'fixed inset-0 z-50 bg-slate-50 overflow-y-auto p-3 sm:p-5 space-y-4' : 'space-y-4 pb-12'}>
      {actionError && (
        <div className="flex items-center justify-between gap-2 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-red-500 hover:text-red-700 cursor-pointer shrink-0"
          >
            Đóng
          </button>
        </div>
      )}
      {/* Top Bar: Room Code & Quick Controls */}
      <div className="bg-gradient-to-r from-blue-700 to-blue-900 text-white rounded-2xl p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-xl bg-white/15 hover:bg-white/25 transition-colors cursor-pointer shrink-0"
            title="Quay lại danh sách phòng"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-lg bg-white text-blue-800 text-sm font-black tracking-widest shadow-2xs">
                MÃ PHÒNG: {room.roomCode}
              </span>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-500/40 border border-blue-300/40">
                {room.mode === 'sync' ? 'Làm đồng thời' : 'Tự làm hết'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-black uppercase ${
                  room.status === 'running'
                    ? 'bg-emerald-500 text-white'
                    : room.status === 'paused'
                    ? 'bg-amber-400 text-slate-900'
                    : room.status === 'ended'
                    ? 'bg-slate-600 text-white'
                    : 'bg-blue-400/50 text-white'
                }`}
              >
                {room.status === 'running'
                  ? 'Đang diễn ra'
                  : room.status === 'paused'
                  ? 'Tạm dừng'
                  : room.status === 'ended'
                  ? 'Đã kết thúc'
                  : 'Đang chờ'}
              </span>
            </div>
            <h2 className="text-base sm:text-lg font-black truncate mt-1">
              {room.examTitle}
            </h2>
            <p className="text-xs text-blue-100 truncate">
              Lớp: {room.className} · {room.questions.length} câu hỏi · {participants.length} học sinh đã vào
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyInviteLink}
            className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-300" />
                <span>Đã sao chép link</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Sao chép link HS</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            title={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{isFullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowQuickToggles((v) => !v)}
            className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Tùy chọn hiển thị</span>
          </button>

          <div className="inline-flex rounded-xl bg-blue-950/50 p-0.5 border border-white/15">
            <button
              type="button"
              onClick={() => setActiveTab('live')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                activeTab === 'live' ? 'bg-white text-blue-800' : 'text-blue-100'
              }`}
            >
              Điều khiển
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('summary')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer inline-flex items-center gap-1 ${
                activeTab === 'summary' ? 'bg-white text-blue-800' : 'text-blue-100'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>Tổng hợp</span>
            </button>
          </div>
        </div>
      </div>

      {/* Live Quick Settings Strip */}
      {showQuickToggles && (
        <div className="bg-white rounded-2xl border border-blue-200 p-3.5 flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-700">
          <span className="font-black text-blue-800 uppercase">Hiển thị nhanh:</span>
          {[
            { key: 'showResponseTime', label: 'Thời gian trả lời' },
            { key: 'showSubmitOrder', label: 'Thứ tự gửi' },
            { key: 'showSpeedRanking', label: 'Xếp hạng tốc độ' },
            { key: 'showScoreStats', label: 'Thống kê đúng/sai/điểm' },
            { key: 'lockAfterSubmit', label: 'Khóa sau khi gửi' },
          ].map((item) => (
            <label
              key={item.key}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-blue-50 border border-blue-200 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={Boolean(
                  room.settings[item.key as keyof PlickersOnlineRoom['settings']]
                )}
                onChange={() =>
                  toggleSetting(item.key as keyof PlickersOnlineRoom['settings'])
                }
                className="rounded text-blue-600"
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
      )}

      {activeTab === 'summary' ? (
        <PlickersOnlineSummaryTable room={room} participants={participants} />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* CENTER / LEFT: Current Question + Big Control Buttons + Student Grid */}
          <div className="xl:col-span-8 space-y-4">
            {/* Center Question & Controls Card */}
            <div className="bg-white rounded-2xl border-2 border-blue-200 shadow-xs p-4 sm:p-5 space-y-4">
              {/* Status Row */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-blue-100">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-3 py-1 rounded-xl bg-blue-600 text-white text-sm font-black">
                    Câu {currentIdx + 1} / {room.questions.length}
                  </span>
                  {room.isQuestionLocked && !room.isAnswerRevealed && (
                    <span className="px-2.5 py-1 rounded-xl bg-amber-100 text-amber-800 border border-amber-300 text-xs font-black inline-flex items-center gap-1">
                      <Lock className="w-3.5 h-3.5" />
                      Đã khóa trả lời
                    </span>
                  )}
                  {room.isAnswerRevealed && (
                    <span className="px-2.5 py-1 rounded-xl bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-black inline-flex items-center gap-1">
                      <Eye className="w-3.5 h-3.5" />
                      Đã hiện đáp án đúng
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5">
                  {room.settings.timerEnabled && (
                    <div
                      className={`px-3.5 py-1.5 rounded-xl font-black text-base inline-flex items-center gap-1.5 border ${
                        remainingSec <= 5 && room.status === 'running' && !room.isAnswerRevealed
                          ? 'bg-rose-50 text-rose-700 border-rose-300 animate-pulse'
                          : 'bg-blue-50 text-blue-800 border-blue-200'
                      }`}
                    >
                      <Clock className="w-4 h-4" />
                      <span>{remainingSec}s</span>
                    </div>
                  )}

                  <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-black text-emerald-800">
                    Đã trả lời: {answeredCount}
                  </div>
                  <div className="px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-xs font-black text-slate-700">
                    Đang chờ: {waitingCount}
                  </div>
                </div>
              </div>

              {/* Question Prompt */}
              {currentQuestion && (
                <div className="space-y-3">
                  <div className="text-base sm:text-lg font-bold text-slate-900 leading-relaxed whitespace-pre-wrap">
                    {currentQuestion.prompt}
                  </div>

                  {currentQuestion.imageUrl && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-2 flex justify-center">
                      <img
                        src={currentQuestion.imageUrl}
                        alt="Minh họa câu hỏi"
                        className="max-h-60 object-contain rounded-lg"
                      />
                    </div>
                  )}

                  {/* Options A, B, C, D */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {OPTION_LETTERS.map((letter, idx) => {
                      const isCorrect =
                        revealedCorrectIdx !== undefined
                          ? revealedCorrectIdx === idx
                          : teacherKnownCorrectIdx === idx && room.status === 'waiting';
                      const isRevealedCorrect =
                        revealedCorrectIdx !== undefined && revealedCorrectIdx === idx;
                      const isRevealedWrong =
                        revealedCorrectIdx !== undefined && revealedCorrectIdx !== idx;

                      return (
                        <div
                          key={letter}
                          className={`p-3 rounded-xl border-2 flex items-start gap-2.5 transition-all ${
                            isRevealedCorrect
                              ? 'border-emerald-500 bg-emerald-50 shadow-xs'
                              : isRevealedWrong
                              ? 'border-slate-200 bg-slate-50 opacity-75'
                              : isCorrect
                              ? 'border-blue-300 bg-blue-50/70'
                              : 'border-blue-100 bg-white'
                          }`}
                        >
                          <span
                            className={`w-8 h-8 rounded-lg font-black text-sm flex items-center justify-center shrink-0 ${
                              isRevealedCorrect
                                ? 'bg-emerald-600 text-white'
                                : 'bg-blue-600 text-white'
                            }`}
                          >
                            {letter}
                          </span>
                          <div className="flex-1 min-w-0 text-sm font-semibold text-slate-800 pt-1">
                            {currentQuestion.options[idx]}
                          </div>
                          {isRevealedCorrect && (
                            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-1" />
                          )}
                          <span className="text-xs font-black text-slate-500 shrink-0 pt-1.5">
                            ({optionCounts[idx]})
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Primary Control Bar */}
              <div className="pt-3 border-t border-blue-100 space-y-2.5">
                {room.mode === 'sync' && room.status !== 'waiting' && room.status !== 'ended' && (
                  <button
                    type="button"
                    onClick={handleRevealCorrect}
                    disabled={busyAction !== null || room.isAnswerRevealed}
                    className={`w-full py-3.5 px-5 rounded-2xl text-base sm:text-lg font-black tracking-wide inline-flex items-center justify-center gap-2.5 shadow-md transition-all cursor-pointer active:scale-[0.99] disabled:opacity-60 ${
                      room.isAnswerRevealed
                        ? 'bg-emerald-100 text-emerald-800 border-2 border-emerald-400 cursor-default'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white border-2 border-emerald-500'
                    }`}
                  >
                    {busyAction === 'reveal' ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-6 h-6" />
                    )}
                    <span>
                      {room.isAnswerRevealed
                        ? `ĐÃ HIỂN THỊ ĐÁP ÁN ĐÚNG: ${OPTION_LETTERS[revealedCorrectIdx ?? 0]}`
                        : 'HIỂN THỊ ĐÁP ÁN ĐÚNG'}
                    </span>
                  </button>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {room.status === 'waiting' && (
                    <button
                      type="button"
                      onClick={handleStart}
                      disabled={busyAction !== null}
                      className="flex-1 sm:flex-none px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-white" />
                      <span>Bắt đầu bài thi</span>
                    </button>
                  )}

                  {(room.status === 'running' || room.status === 'paused') && (
                    <button
                      type="button"
                      onClick={handleTogglePause}
                      disabled={busyAction !== null}
                      className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {room.status === 'running' ? (
                        <>
                          <Pause className="w-4 h-4" />
                          <span>Tạm dừng</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-4 h-4 fill-white" />
                          <span>Tiếp tục</span>
                        </>
                      )}
                    </button>
                  )}

                  {room.mode === 'sync' &&
                    room.status !== 'waiting' &&
                    room.status !== 'ended' && (
                      <button
                        type="button"
                        onClick={handleNext}
                        disabled={busyAction !== null}
                        className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-black inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                      >
                        <SkipForward className="w-4 h-4" />
                        <span>
                          {isLastQuestion ? 'Hoàn tất & Chốt điểm' : 'Chuyển câu tiếp theo'}
                        </span>
                      </button>
                    )}

                  {room.status !== 'ended' && (
                    <button
                      type="button"
                      onClick={() => setShowEndConfirm(true)}
                      disabled={busyAction !== null}
                      className="ml-auto px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 fill-white" />
                      <span>Kết thúc bài thi</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Compact Student Card Grid */}
            <div className="bg-white rounded-2xl border border-blue-200 shadow-xs p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-blue-600" />
                  <h3 className="text-sm font-black text-slate-900">
                    Danh sách học sinh ({participants.length})
                  </h3>
                </div>
                <div className="flex items-center gap-2 text-[11px] font-bold">
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <span className="w-2.5 h-2.5 rounded-sm bg-slate-200 border border-slate-300" />
                    Chờ
                  </span>
                  <span className="inline-flex items-center gap-1 text-blue-700">
                    <span className="w-2.5 h-2.5 rounded-sm bg-blue-500" />
                    Đã trả lời
                  </span>
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                    Đúng
                  </span>
                  <span className="inline-flex items-center gap-1 text-rose-700">
                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                    Sai
                  </span>
                </div>
              </div>

              {participants.length === 0 ? (
                <div className="p-8 text-center rounded-xl border border-dashed border-blue-200 bg-blue-50/40 text-xs text-slate-600 space-y-1">
                  <p className="font-bold text-blue-900">
                    Đang chờ học sinh vào phòng {room.roomCode}...
                  </p>
                  <p>
                    Học sinh mở mục &ldquo;Plickers Online&rdquo; và nhập mã{' '}
                    <span className="font-black text-blue-700">{room.roomCode}</span>.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                  {participants.map((p) => {
                    const resp = responseByStudent.get(p.studentId);
                    const order = submitOrderMap.get(p.studentId);
                    const isRevealed = revealedCorrectIdx !== undefined;
                    const isCorrect =
                      isRevealed && resp && resp.selectedOption === revealedCorrectIdx;
                    const isWrong =
                      isRevealed && resp && resp.selectedOption !== revealedCorrectIdx;

                    let cardClass = 'bg-slate-50 border-slate-200 text-slate-700';
                    let badgeText = 'Đang chờ';
                    let badgeClass = 'bg-slate-200 text-slate-600';

                    if (isCorrect) {
                      cardClass = 'bg-emerald-50 border-emerald-400 text-emerald-950';
                      badgeText = `Đúng (${OPTION_LETTERS[resp!.selectedOption]})`;
                      badgeClass = 'bg-emerald-600 text-white';
                    } else if (isWrong) {
                      cardClass = 'bg-rose-50 border-rose-400 text-rose-950';
                      badgeText = `Sai (${OPTION_LETTERS[resp!.selectedOption]})`;
                      badgeClass = 'bg-rose-600 text-white';
                    } else if (resp) {
                      cardClass = 'bg-blue-50 border-blue-400 text-blue-950';
                      badgeText = `Đã chọn ${OPTION_LETTERS[resp.selectedOption]}`;
                      badgeClass = 'bg-blue-600 text-white';
                    }

                    return (
                      <div
                        key={p.studentId}
                        className={`p-2 rounded-xl border transition-all space-y-1 ${cardClass}`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <span className="text-xs font-bold leading-tight truncate">
                            {p.displayName}
                          </span>
                          {resp && room.settings.showSubmitOrder && order && (
                            <span className="text-[10px] font-black text-blue-700 bg-white px-1 rounded border border-blue-200 shrink-0">
                              #{order}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold truncate ${badgeClass}`}
                          >
                            {badgeText}
                          </span>
                          {resp && room.settings.showResponseTime && (
                            <span className="text-[10px] font-semibold opacity-80 shrink-0">
                              {formatResponseTime(resp.responseTimeMs)}
                            </span>
                          )}
                        </div>
                        {room.mode === 'self_paced' && (
                          <div className="text-[10px] font-semibold text-slate-500">
                            Tiến độ: {Math.min(room.questions.length, (p.currentQuestionIndex || 0) + (p.completedAt ? 0 : 1))}/{room.questions.length}
                            {p.completedAt ? ' (Xong)' : ''}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT PANEL: Stats & Speed Leaderboard */}
          <div className="xl:col-span-4 space-y-4">
            {/* Option Distribution Bar Chart */}
            <div className="bg-white rounded-2xl border border-blue-200 shadow-xs p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-blue-600" />
                  <h3 className="text-sm font-black text-slate-900">
                    Thống kê chọn A / B / C / D
                  </h3>
                </div>
                <span className="text-xs font-bold text-slate-500">
                  {answeredCount}/{participants.length}
                </span>
              </div>

              <div className="space-y-2.5">
                {OPTION_LETTERS.map((letter, idx) => {
                  const count = optionCounts[idx];
                  const pct =
                    answeredCount > 0 ? Math.round((count / answeredCount) * 100) : 0;
                  const barWidth =
                    answeredCount > 0 ? Math.round((count / maxBar) * 100) : 0;
                  const isCorrect =
                    revealedCorrectIdx !== undefined && revealedCorrectIdx === idx;

                  return (
                    <div key={letter} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span
                          className={`inline-flex items-center gap-1.5 ${
                            isCorrect ? 'text-emerald-700' : 'text-slate-700'
                          }`}
                        >
                          <span
                            className={`w-6 h-6 rounded-md text-white inline-flex items-center justify-center font-black ${
                              isCorrect ? 'bg-emerald-600' : 'bg-blue-600'
                            }`}
                          >
                            {letter}
                          </span>
                          {isCorrect && <CheckCircle2 className="w-3.5 h-3.5" />}
                        </span>
                        <span className="text-slate-700">
                          {count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-3 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isCorrect ? 'bg-emerald-500' : 'bg-blue-500'
                          }`}
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {revealedCorrectIdx !== undefined && room.settings.showScoreStats && (
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-center">
                    <div className="text-[11px] font-bold text-emerald-700 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Trả lời đúng
                    </div>
                    <div className="text-xl font-black text-emerald-800">
                      {correctCount}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-center">
                    <div className="text-[11px] font-bold text-rose-700 inline-flex items-center gap-1">
                      <XCircle className="w-3.5 h-3.5" />
                      Trả lời sai
                    </div>
                    <div className="text-xl font-black text-rose-800">
                      {wrongCount}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Speed Leaderboard */}
            {room.settings.showSpeedRanking && (
              <div className="bg-white rounded-2xl border border-blue-200 shadow-xs p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-amber-500 fill-amber-400" />
                  <h3 className="text-sm font-black text-slate-900">
                    {revealedCorrectIdx !== undefined
                      ? 'Xếp hạng tốc độ (Trả lời đúng)'
                      : 'Thứ tự gửi nhanh nhất'}
                  </h3>
                </div>

                {speedLeaderboard.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-4">
                    Chưa có dữ liệu trả lời cho câu hỏi này.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {speedLeaderboard.map((r, idx) => (
                      <div
                        key={r.id}
                        className="px-3 py-2 rounded-xl bg-blue-50/70 border border-blue-100 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-lg font-black flex items-center justify-center shrink-0 ${
                              idx === 0
                                ? 'bg-amber-400 text-slate-900'
                                : 'bg-blue-600 text-white'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <span className="font-bold text-slate-900 truncate">
                            {r.studentName}
                          </span>
                        </div>
                        <span className="font-black text-blue-700 shrink-0">
                          {formatResponseTime(r.responseTimeMs)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* End Confirmation Modal */}
      {showEndConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200">
            <h3 className="text-lg font-black text-slate-900">
              Xác nhận kết thúc bài thi?
            </h3>
            <p className="text-sm text-slate-600">
              Hệ thống sẽ khóa toàn bộ câu hỏi, chấm điểm tổng kết cho tất cả học sinh và lưu lịch sử phiên{' '}
              <span className="font-bold text-blue-700">{room.roomCode}</span>.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEndConfirm(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Tiếp tục thi
              </button>
              <button
                type="button"
                onClick={handleEndRoom}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer"
              >
                Kết thúc &amp; Chốt bảng điểm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
