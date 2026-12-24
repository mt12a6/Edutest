import React, { useState, useEffect } from 'react';
import { 
  Maximize2, 
  Minimize2, 
  ChevronLeft, 
  ChevronRight, 
  Eye, 
  EyeOff, 
  Users, 
  CheckCircle2, 
  BarChart3, 
  X, 
  Award, 
  Sparkles,
  Camera,
  Play,
  Smartphone,
  QrCode,
  Copy,
  Check,
  Radio,
  MonitorPlay,
  Trophy,
  Zap,
  Loader2,
  Square
} from 'lucide-react';
import { Exam, Question, SchoolClass, PlickersSession, PlickersResponse, PlickersStudent } from '../../types';
import { MathRenderer } from '../common/MathRenderer';
import { 
  createOrGetPlickersSession, 
  updatePlickersSessionState, 
  getPlickersResponsesForSession,
  getPlickersStudents,
  subscribeToPlickersSession,
  subscribeToPlickersResponses
} from '../../services/db';
import { generateQRCodeDataUrl } from '../../utils/qrEncoder';
import { useAuth } from '../../context/AuthContext';
import { useFullscreen } from '../../hooks/useFullscreen';
import {
  DEFAULT_PLICKERS_ONLINE_SETTINGS,
  OPTION_LETTERS,
  PlickersOnlineParticipant,
  PlickersOnlineResponse,
  PlickersOnlineRoom,
} from '../../types/plickersOnline';
import {
  createPlickersOnlineRoom,
  endRoomAndFinalizeGrades,
  formatResponseTime,
  moveToNextQuestion,
  revealAndGradeCurrentQuestion,
  subscribeParticipants,
  subscribeResponses,
  subscribeRoom,
} from '../../services/plickersOnlineService';
import { PlickersOnlineSummaryTable } from '../plickers-online/PlickersOnlineSummaryTable';

interface PlickersPresentationViewProps {
  exam: Exam;
  questions: Question[];
  classes: SchoolClass[];
  initialClassId?: string;
  onClose: () => void;
  onOpenScanner?: () => void;
}

export const PlickersPresentationView: React.FC<PlickersPresentationViewProps> = ({
  exam,
  questions,
  classes,
  initialClassId,
  onClose,
  onOpenScanner
}) => {
  const { user, profile } = useAuth();

  const [selectedClassId, setSelectedClassId] = useState<string>(initialClassId || exam.classIds?.[0] || classes[0]?.id || '6A');
  const [activeSession, setActiveSession] = useState<PlickersSession | null>(null);
  const [students, setStudents] = useState<PlickersStudent[]>([]);
  const [responses, setResponses] = useState<PlickersResponse[]>([]);

  // Navigation
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState<number>(0);
  const [revealAnswer, setRevealAnswer] = useState<boolean>(false);
  const [showChart, setShowChart] = useState<boolean>(true);
  const { isFullscreen, toggleFullscreen } = useFullscreen();

  // Phone Connect Remote QR
  const [showPhoneConnectModal, setShowPhoneConnectModal] = useState<boolean>(false);
  const [connectQrUrl, setConnectQrUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  // Plickers Online (Student PC / Browser live answering right from Presentation View)
  const [onlineRoom, setOnlineRoom] = useState<PlickersOnlineRoom | null>(null);
  const [onlineParticipants, setOnlineParticipants] = useState<PlickersOnlineParticipant[]>([]);
  const [onlineResponses, setOnlineResponses] = useState<PlickersOnlineResponse[]>([]);
  const [enablingOnline, setEnablingOnline] = useState<boolean>(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [showOnlineShareModal, setShowOnlineShareModal] = useState<boolean>(false);
  const [onlineQrUrl, setOnlineQrUrl] = useState<string>('');
  const [copiedOnlineLink, setCopiedOnlineLink] = useState<boolean>(false);
  const [showOnlineStatsModal, setShowOnlineStatsModal] = useState<boolean>(false);
  const [statsModalTab, setStatsModalTab] = useState<'cards' | 'summary'>('cards');

  const currentQ = questions[currentQuestionIndex] || questions[0];

  // Initialize Session & Students
  useEffect(() => {
    const initSession = async () => {
      const cls = classes.find(c => c.id === selectedClassId) || {
        id: selectedClassId,
        name: selectedClassId,
        grade: exam.grade || '6',
        schoolYear: '2026 - 2027',
        studentCount: 0,
        createdAt: new Date().toISOString()
      };

      const stdList = await getPlickersStudents(cls.id);
      setStudents(stdList);

      const session = await createOrGetPlickersSession(
        exam,
        cls,
        user?.uid || 'teacher',
        profile?.displayName || user?.displayName || 'Giáo viên'
      );
      setActiveSession(session);
      setCurrentQuestionIndex(session.currentQuestionIndex || 0);
      setRevealAnswer(session.revealAnswer || false);

      const existingResponses = await getPlickersResponsesForSession(session.id);
      setResponses(existingResponses);
    };

    initSession();
  }, [selectedClassId, exam.id]);

  // Generate remote phone connection QR Code
  useEffect(() => {
    if (activeSession?.id && typeof window !== 'undefined') {
      const mobileUrl = `${window.location.origin}/?tab=plickers-live&session=${activeSession.id}&classId=${selectedClassId}`;
      generateQRCodeDataUrl(mobileUrl, { width: 320, margin: 2 })
        .then(setConnectQrUrl)
        .catch(err => console.warn('QR code generation error:', err));
    }
  }, [activeSession?.id, selectedClassId]);

  // Generate QR code & subscribe to live updates when Online Room is enabled
  useEffect(() => {
    if (!onlineRoom?.roomCode) return;
    const code = onlineRoom.roomCode;

    if (typeof window !== 'undefined') {
      const studentUrl = `${window.location.origin}/plickers-online?room=${code}`;
      generateQRCodeDataUrl(studentUrl, { width: 320, margin: 2 })
        .then(setOnlineQrUrl)
        .catch(() => {});
    }

    const unsubRoom = subscribeRoom(code, (updated) => {
      if (updated) setOnlineRoom(updated);
    });
    const unsubPart = subscribeParticipants(code, setOnlineParticipants);
    const unsubResp = subscribeResponses(code, setOnlineResponses);
    return () => {
      unsubRoom();
      unsubPart();
      unsubResp();
    };
  }, [onlineRoom?.roomCode]);

  const handleEnableOnlineMode = async () => {
    if (onlineRoom) {
      setShowOnlineShareModal(true);
      return;
    }
    setEnablingOnline(true);
    setOnlineError(null);
    try {
      const cls = classes.find((c) => c.id === selectedClassId);
      const room = await createPlickersOnlineRoom({
        exam,
        questions,
        classId: cls?.id || selectedClassId,
        className: cls?.name || selectedClassId,
        teacherId: user?.uid || 'teacher',
        teacherName: profile?.displayName || user?.displayName || 'Giáo viên',
        mode: 'sync',
        settings: { ...DEFAULT_PLICKERS_ONLINE_SETTINGS, timerEnabled: true, timePerQuestionSec: 30 },
        autoStart: true,
        initialQuestionIndex: currentQuestionIndex,
      });
      setOnlineRoom(room);
      setShowOnlineShareModal(true);
    } catch (err: any) {
      console.error('Enable online mode error:', err);
      setOnlineError(err?.message || 'Không thể tạo phòng nhận đáp án online.');
    } finally {
      setEnablingOnline(false);
    }
  };

  // Real-time synchronization across devices (PC and Mobile Phone via Firestore)
  useEffect(() => {
    if (!activeSession?.id) return;

    // 1. Listen to remote Firestore session updates (e.g. if phone advances question)
    const unsubSession = subscribeToPlickersSession(activeSession.id, (updatedSession) => {
      if (updatedSession) {
        if (typeof updatedSession.currentQuestionIndex === 'number') {
          setCurrentQuestionIndex(updatedSession.currentQuestionIndex);
        }
        if (typeof updatedSession.revealAnswer === 'boolean') {
          setRevealAnswer(updatedSession.revealAnswer);
        }
      }
    });

    // 2. Listen to remote Firestore card responses from phone camera
    const unsubResponses = subscribeToPlickersResponses(activeSession.id, (realtimeResponses) => {
      setResponses(realtimeResponses);
    });

    // 3. Fallback local window event listeners for single-device testing
    const handleResponseRecorded = (e: any) => {
      if (e.detail) {
        setResponses(prev => {
          const filtered = prev.filter(r => r.id !== e.detail.id);
          return [...filtered, e.detail];
        });
      }
    };

    const handleSessionUpdated = (e: any) => {
      if (e.detail) {
        if (typeof e.detail.currentQuestionIndex === 'number') {
          setCurrentQuestionIndex(e.detail.currentQuestionIndex);
        }
        if (typeof e.detail.revealAnswer === 'boolean') {
          setRevealAnswer(e.detail.revealAnswer);
        }
      }
    };

    window.addEventListener('edutest:plickers_response_recorded', handleResponseRecorded);
    window.addEventListener('edutest:plickers_session_updated', handleSessionUpdated);

    return () => {
      unsubSession();
      unsubResponses();
      window.removeEventListener('edutest:plickers_response_recorded', handleResponseRecorded);
      window.removeEventListener('edutest:plickers_session_updated', handleSessionUpdated);
    };
  }, [activeSession?.id]);

  // Keyboard navigation shortcuts (Left/Right arrows, Space, R, F)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        handleNavigateQuestion(currentQuestionIndex + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        handleNavigateQuestion(currentQuestionIndex - 1);
      } else if (e.key === ' ' || e.key.toLowerCase() === 'r') {
        e.preventDefault();
        handleToggleRevealAnswer();
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [currentQuestionIndex, revealAnswer, questions.length, activeSession, onlineRoom, toggleFullscreen]);

  const handleNavigateQuestion = async (newIdx: number) => {
    if (newIdx < 0 || newIdx >= questions.length) return;
    setCurrentQuestionIndex(newIdx);
    setRevealAnswer(false);
    if (activeSession) {
      await updatePlickersSessionState(activeSession.id, {
        currentQuestionIndex: newIdx,
        revealAnswer: false
      });
    }
    if (onlineRoom && onlineRoom.status !== 'ended') {
      moveToNextQuestion(onlineRoom, newIdx).catch((err) => {
        setOnlineError(err?.message || 'Không thể đồng bộ câu hỏi tới phòng Plickers Online.');
      });
    }
  };

  const handleToggleRevealAnswer = async () => {
    const nextState = !revealAnswer;
    setRevealAnswer(nextState);
    if (activeSession) {
      await updatePlickersSessionState(activeSession.id, {
        revealAnswer: nextState
      });
    }
    if (onlineRoom && nextState && onlineRoom.status !== 'ended') {
      revealAndGradeCurrentQuestion(onlineRoom.roomCode, currentQuestionIndex).catch((err) => {
        setOnlineError(err?.message || 'Không thể công bố đáp án trên phòng Plickers Online.');
      });
    }
  };

  // Filter responses for current question (combine QR camera + Online student answers)
  const currentResponses = responses.filter(r => r.questionId === currentQ?.id);
  const currentOnlineResponses = onlineResponses
    .filter((r) => r.questionIndex === currentQuestionIndex)
    .sort((a, b) => a.submittedAt - b.submittedAt);

  const totalStudents = Math.max(students.length, onlineParticipants.length) || 35;
  const answeredCount = currentResponses.length + currentOnlineResponses.length;
  const percentAnswered = Math.min(100, Math.round((answeredCount / totalStudents) * 100));

  // Tally options A, B, C, D across both QR and Online
  const tally = { A: 0, B: 0, C: 0, D: 0 };
  let correctCount = 0;
  currentResponses.forEach(r => {
    if (r.answer && tally[r.answer] !== undefined) {
      tally[r.answer]++;
      if (r.answer === currentQ?.correctOption) {
        correctCount++;
      }
    }
  });
  currentOnlineResponses.forEach((r) => {
    const letter = OPTION_LETTERS[r.selectedOption];
    if (letter) {
      tally[letter]++;
      if (letter === currentQ?.correctOption) {
        correctCount++;
      }
    }
  });

  const correctPercent = answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0;

  if (!currentQ) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950 text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-slate-700 rounded-3xl p-6 text-center space-y-4">
          <h2 className="text-lg font-black">Đề thi chưa có câu hỏi để trình chiếu</h2>
          <p className="text-xs text-slate-400">
            Vui lòng chọn đề thi khác có câu hỏi trắc nghiệm rồi mở lại trình chiếu Plickers.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold cursor-pointer"
          >
            Quay lại
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col justify-between overflow-hidden font-sans select-none animate-in fade-in duration-200">
      
      {/* Top Classroom Presentation Bar */}
      <div className="px-6 py-4 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between shrink-0 backdrop-blur-md">
        <div className="flex items-center gap-4">
          <div className="px-3.5 py-1.5 rounded-xl bg-teal-500/20 border border-teal-500/40 text-teal-300 font-extrabold text-sm flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-teal-400 animate-pulse" />
            <span>CÂU HỎI {currentQuestionIndex + 1} / {questions.length}</span>
          </div>

          <div>
            <h1 className="text-base sm:text-lg font-black tracking-tight text-white line-clamp-1">
              {exam.title}
            </h1>
            <p className="text-xs text-slate-400">
              Lớp: <span className="font-bold text-teal-400">{classes.find(c => c.id === selectedClassId)?.name || selectedClassId}</span> • Môn: {exam.subjectName}
            </p>
          </div>
        </div>

        {/* Top Control Actions */}
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <button
            type="button"
            onClick={handleEnableOnlineMode}
            disabled={enablingOnline}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black flex items-center gap-2 transition-all cursor-pointer shadow-md border border-blue-400/50 disabled:opacity-60"
            title="Nhận câu trả lời trực tiếp từ máy tính/điện thoại học sinh qua mã phòng và link chia sẻ"
          >
            {enablingOnline ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <MonitorPlay className="w-4 h-4" />
            )}
            <span>
              {onlineRoom
                ? `ONLINE: ${onlineRoom.roomCode} (${onlineParticipants.length} HS)`
                : 'NHẬN ĐÁP ÁN ONLINE'}
            </span>
          </button>

          {onlineRoom && (
            <button
              type="button"
              onClick={() => {
                setStatsModalTab('cards');
                setShowOnlineStatsModal(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-blue-950 hover:bg-blue-900 text-sky-200 border border-blue-400/40 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              title="Xem thẻ học sinh, xếp hạng tốc độ và bảng tổng hợp điểm"
            >
              <BarChart3 className="w-4 h-4 text-sky-300" />
              <span className="hidden md:inline">Thống kê &amp; Bảng HS</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowPhoneConnectModal(true)}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer shadow-md"
            title="Quét mã QR để mở camera quét thẻ trên điện thoại của giáo viên"
          >
            <Smartphone className="w-4 h-4" />
            <span className="hidden lg:inline">KẾT NỐI ĐT QUÉT THẺ</span>
            <span className="lg:hidden">QUÉT ĐT</span>
          </button>

          {onOpenScanner && (
            <button
              type="button"
              onClick={onOpenScanner}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-teal-300 border border-teal-500/30 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
              title="Mở camera quét thẻ trên thiết bị này"
            >
              <Camera className="w-4 h-4 text-teal-400" />
              <span className="hidden xl:inline">Mở Camera Quét</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
            title="Toàn màn hình trình chiếu (Phím F)"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-rose-900 text-slate-300 hover:text-white transition-colors cursor-pointer"
            title="Thoát trình chiếu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Presentation Stage */}
      <div className="flex-1 p-6 sm:p-10 flex flex-col justify-center max-w-6xl mx-auto w-full overflow-y-auto space-y-8">
        
        {/* Question Prompt */}
        <div className="space-y-4">
          <div className="text-2xl sm:text-3xl lg:text-4xl font-black text-slate-50 leading-snug tracking-tight">
            <MathRenderer content={currentQ.prompt} />
          </div>

          {currentQ.imageUrl && (
            <div className="max-h-72 rounded-2xl overflow-hidden bg-slate-900 border-2 border-slate-800 flex items-center justify-center p-3 shadow-xl">
              <img src={currentQ.imageUrl} alt="Hình minh họa" className="max-h-64 object-contain mx-auto" />
            </div>
          )}
        </div>

        {/* 4 Choices Grid (A, B, C, D) with large legible typography */}
        {currentQ.options && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            {(['A', 'B', 'C', 'D'] as const).map(opt => {
              const text = currentQ.options?.[opt];
              if (!text) return null;

              const isCorrectOption = currentQ.correctOption === opt;
              const optCount = tally[opt] || 0;
              const optPct = answeredCount > 0 ? Math.round((optCount / answeredCount) * 100) : 0;

              let cardStyle = 'bg-slate-900/90 border-slate-700 text-slate-100 hover:border-slate-500';
              let badgeStyle = 'bg-slate-800 text-teal-300 border-slate-700';

              if (revealAnswer) {
                if (isCorrectOption) {
                  cardStyle = 'bg-emerald-950/80 border-emerald-500 text-emerald-100 ring-4 ring-emerald-500/40 shadow-lg shadow-emerald-950/50';
                  badgeStyle = 'bg-emerald-600 text-white border-emerald-400';
                } else {
                  cardStyle = 'bg-slate-900/40 border-slate-800 text-slate-400 opacity-70';
                  badgeStyle = 'bg-slate-800 text-slate-500 border-slate-800';
                }
              }

              return (
                <div
                  key={opt}
                  className={`p-5 sm:p-6 rounded-3xl border-2 transition-all flex items-start gap-4 relative overflow-hidden ${cardStyle}`}
                >
                  {/* Option Letter Badge */}
                  <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center font-black text-xl shrink-0 shadow-md ${badgeStyle}`}>
                    {opt}
                  </div>

                  {/* Option Content Text */}
                  <div className="flex-1 text-lg sm:text-xl font-bold leading-snug pt-1">
                    <MathRenderer content={text} />
                  </div>

                  {/* Percentage bar under option in reveal mode */}
                  {revealAnswer && (
                    <div className="absolute bottom-0 inset-x-0 h-2 bg-slate-800 overflow-hidden">
                      <div 
                        className={`h-full ${isCorrectOption ? 'bg-emerald-500' : 'bg-slate-600'}`}
                        style={{ width: `${optPct}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

      </div>

      {/* Bottom Live Response Bar & Controller */}
      <div className="px-6 py-4 bg-slate-900/95 border-t border-slate-800 backdrop-blur-md flex flex-col sm:flex-row items-center justify-between gap-4 shrink-0">
        
        {/* Left: Live Response Counter & Progress Bar */}
        <div className="flex items-center gap-4 w-full sm:w-auto">
          <div className="w-12 h-12 rounded-2xl bg-teal-500/20 text-teal-400 border border-teal-500/40 flex items-center justify-center font-black text-lg shrink-0">
            {answeredCount}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-white">
                {answeredCount} / {totalStudents} học sinh đã trả lời
                {onlineRoom && currentOnlineResponses.length > 0 && (
                  <span className="text-sky-300 font-semibold ml-1">
                    (Online: {currentOnlineResponses.length})
                  </span>
                )}
              </span>
              <span className="text-xs font-mono font-bold text-teal-400">
                ({percentAnswered}%)
              </span>
            </div>
            <div className="w-56 sm:w-64 h-2 bg-slate-800 rounded-full mt-1.5 overflow-hidden">
              <div 
                className="h-full bg-gradient-to-r from-teal-500 to-emerald-400 transition-all duration-300"
                style={{ width: `${percentAnswered}%` }}
              />
            </div>
          </div>
        </div>

        {/* Center: Real-time Option Distribution Bars */}
        {showChart && (
          <div className="flex items-center gap-3">
            {(['A', 'B', 'C', 'D'] as const).map(opt => {
              const count = tally[opt] || 0;
              const isCorrect = currentQ?.correctOption === opt;
              const pct = answeredCount > 0 ? Math.round((count / answeredCount) * 100) : 0;

              return (
                <div key={opt} className="text-center">
                  <div className="h-10 w-8 sm:w-9 bg-slate-800 rounded-lg flex flex-col justify-end p-0.5 relative overflow-hidden">
                    <div 
                      className={`w-full rounded-md transition-all duration-300 ${
                        revealAnswer && isCorrect ? 'bg-emerald-500' : 'bg-teal-500'
                      }`}
                      style={{ height: `${Math.max(10, pct)}%` }}
                    />
                  </div>
                  <span className={`text-[11px] font-bold block mt-1 ${
                    revealAnswer && isCorrect ? 'text-emerald-400 font-black' : 'text-slate-400'
                  }`}>
                    {opt}: {count}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Right: Reveal Answer & Pagination Controls */}
        <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
          {/* Reveal Answer Button */}
          <button
            type="button"
            onClick={handleToggleRevealAnswer}
            className={`px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-black flex items-center gap-2 transition-all cursor-pointer shadow-md ${
              revealAnswer 
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white ring-2 ring-emerald-400' 
                : 'bg-slate-800 hover:bg-slate-700 text-teal-300 border border-teal-500/40'
            }`}
            title="Hiện hoặc ẩn đáp án đúng trên màn chiếu (Phím Cách hoặc R)"
          >
            {revealAnswer ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            <span>{revealAnswer ? 'Ẩn Đáp Án Đúng' : 'Hiện Đáp Án Đúng'}</span>
          </button>

          {/* Previous / Next Question Buttons */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleNavigateQuestion(currentQuestionIndex - 1)}
              disabled={currentQuestionIndex === 0}
              className="p-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white disabled:opacity-30 transition-all cursor-pointer"
              title="Câu hỏi trước (Mũi tên trái)"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => handleNavigateQuestion(currentQuestionIndex + 1)}
              disabled={currentQuestionIndex >= questions.length - 1}
              className="p-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white disabled:opacity-30 transition-all cursor-pointer"
              title="Câu hỏi tiếp theo (Mũi tên phải)"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>

      </div>

      {/* MODAL: KẾT NỐI ĐIỆN THOẠI QUÉT THẺ */}
      {showPhoneConnectModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-md w-full p-6 text-white shadow-2xl space-y-5 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">Kết Nối Điện Thoại Quét Thẻ</h3>
                  <p className="text-[11px] text-slate-400">Đồng bộ hai chiều với máy chiếu qua Firestore</p>
                </div>
              </div>
              <button
                onClick={() => setShowPhoneConnectModal(false)}
                className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* QR Code Container */}
            <div className="bg-white p-4 rounded-2xl flex flex-col items-center justify-center shadow-inner mx-auto max-w-[260px]">
              {connectQrUrl ? (
                <img
                  src={connectQrUrl}
                  alt="Mã QR kết nối điện thoại quét thẻ"
                  className="w-56 h-56 object-contain"
                />
              ) : (
                <div className="w-56 h-56 flex items-center justify-center text-slate-400 text-xs">
                  Đang khởi tạo mã QR...
                </div>
              )}
              <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mt-2">
                Quét bằng Camera điện thoại hoặc Zalo
              </span>
            </div>

            {/* Step-by-step Instructions */}
            <div className="space-y-2 bg-slate-800/60 p-3.5 rounded-2xl border border-slate-700/60 text-xs">
              <div className="flex items-start gap-2">
                <span className="w-4 h-4 rounded-full bg-amber-500 text-slate-950 font-black flex items-center justify-center text-[10px] shrink-0 mt-0.5">1</span>
                <span className="text-slate-300">Dùng điện thoại quét mã QR phía trên để mở trang quét thẻ.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="w-4 h-4 rounded-full bg-amber-500 text-slate-950 font-black flex items-center justify-center text-[10px] shrink-0 mt-0.5">2</span>
                <span className="text-slate-300">Điện thoại sẽ tự động kết nối vào phiên thi <span className="text-amber-400 font-mono font-bold">Lớp {classes.find(c => c.id === selectedClassId)?.name || selectedClassId}</span>.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="w-4 h-4 rounded-full bg-amber-500 text-slate-950 font-black flex items-center justify-center text-[10px] shrink-0 mt-0.5">3</span>
                <span className="text-slate-300">Khi bạn cầm điện thoại quét thẻ học sinh, kết quả sẽ nhảy trực tiếp lên màn hình máy chiếu này ngay lập tức!</span>
              </div>
            </div>

            {/* Direct Link Copy */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={typeof window !== 'undefined' ? `${window.location.origin}/?tab=plickers-live&session=${activeSession?.id}&classId=${selectedClassId}` : ''}
                className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-slate-300 select-all"
              />
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    const mobileUrl = `${window.location.origin}/?tab=plickers-live&session=${activeSession?.id}&classId=${selectedClassId}`;
                    navigator.clipboard?.writeText(mobileUrl).catch(() => {
                      const el = document.createElement('textarea');
                      el.value = mobileUrl;
                      document.body.appendChild(el);
                      el.select();
                      try { document.execCommand('copy'); } catch {}
                      document.body.removeChild(el);
                    });
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 2500);
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs flex items-center gap-1.5 shrink-0"
              >
                {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedLink ? 'Đã chép' : 'Sao chép'}</span>
              </button>
            </div>

            {/* Status Live Pulse */}
            <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-800 text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                <span>Trạng thái máy chủ: Sẵn sàng</span>
              </span>
              <span className="font-mono text-[11px] text-slate-500">ID: {activeSession?.id}</span>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CHIA SẺ LINK & MÃ QR CHO HỌC SINH LÀM TRỰC TIẾP (PLICKERS ONLINE) */}
      {showOnlineShareModal && onlineRoom && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 select-text">
          <div className="bg-white text-slate-900 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 border-2 border-blue-200">
            <div className="flex items-center justify-between pb-3 border-b border-blue-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center">
                  <MonitorPlay className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    Link Chia Sẻ Plickers Online
                  </h3>
                  <p className="text-xs text-slate-500">
                    Học sinh mở link hoặc nhập mã phòng để trả lời ngay trên màn chiếu này.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowOnlineShareModal(false)}
                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-center py-2 px-4 rounded-2xl bg-blue-50 border border-blue-200">
              <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                Mã phòng tham gia
              </div>
              <div className="text-4xl font-black tracking-[0.2em] text-blue-800 mt-0.5">
                {onlineRoom.roomCode}
              </div>
            </div>

            <div className="bg-white p-3 rounded-2xl border border-slate-200 flex flex-col items-center justify-center mx-auto max-w-[230px]">
              {onlineQrUrl ? (
                <img
                  src={onlineQrUrl}
                  alt="Mã QR vào phòng Plickers Online"
                  className="w-48 h-48 object-contain"
                />
              ) : (
                <div className="w-48 h-48 flex items-center justify-center text-slate-400 text-xs">
                  Đang tạo mã QR...
                </div>
              )}
              <span className="text-[10px] font-bold uppercase text-slate-500 mt-1">
                Học sinh quét QR để vào làm ngay
              </span>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={
                  typeof window !== 'undefined'
                    ? `${window.location.origin}/plickers-online?room=${onlineRoom.roomCode}`
                    : ''
                }
                className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-700 select-all"
              />
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    const url = `${window.location.origin}/plickers-online?room=${onlineRoom.roomCode}`;
                    navigator.clipboard?.writeText(url).catch(() => {});
                    setCopiedOnlineLink(true);
                    setTimeout(() => setCopiedOnlineLink(false), 2000);
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copiedOnlineLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedOnlineLink ? 'Đã chép' : 'Sao chép'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 text-slate-600">
              <span className="font-bold text-emerald-700">
                Đã vào phòng: {onlineParticipants.length} học sinh
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowOnlineShareModal(false);
                  setStatsModalTab('cards');
                  setShowOnlineStatsModal(true);
                }}
                className="text-blue-700 font-bold hover:underline cursor-pointer"
              >
                Xem danh sách HS →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: THỐNG KÊ, THẺ HỌC SINH & BẢNG TỔNG HỢP ONLINE TRÊN MÀN CHIẾU */}
      {showOnlineStatsModal && onlineRoom && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 select-text">
          <div className="bg-slate-50 text-slate-900 rounded-3xl max-w-5xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden border-2 border-blue-200">
            <div className="px-5 py-3.5 bg-blue-700 text-white flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <BarChart3 className="w-5 h-5" />
                <div>
                  <h3 className="text-sm sm:text-base font-black">
                    Thống Kê Plickers Online — Phòng {onlineRoom.roomCode}
                  </h3>
                  <p className="text-xs text-blue-100">
                    Câu {currentQuestionIndex + 1}/{questions.length} · {currentOnlineResponses.length}/{onlineParticipants.length} HS đã trả lời
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-xl bg-blue-900/60 p-0.5">
                  <button
                    type="button"
                    onClick={() => setStatsModalTab('cards')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      statsModalTab === 'cards' ? 'bg-white text-blue-800' : 'text-blue-100'
                    }`}
                  >
                    Thẻ HS &amp; Tốc độ
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatsModalTab('summary')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer inline-flex items-center gap-1 ${
                      statsModalTab === 'summary' ? 'bg-white text-blue-800' : 'text-blue-100'
                    }`}
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    Bảng Tổng Hợp
                  </button>
                </div>

                {onlineRoom.status !== 'ended' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await endRoomAndFinalizeGrades(onlineRoom.roomCode);
                      setStatsModalTab('summary');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-white" />
                    Kết thúc &amp; Chốt điểm
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowOnlineStatsModal(false)}
                  className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {statsModalTab === 'summary' ? (
                <PlickersOnlineSummaryTable
                  room={onlineRoom}
                  participants={onlineParticipants}
                />
              ) : (
                <>
                  {/* Speed Leaderboard */}
                  <div className="bg-white rounded-2xl border border-blue-200 p-4 space-y-2">
                    <div className="flex items-center gap-1.5 text-sm font-black text-slate-900">
                      <Zap className="w-4 h-4 text-amber-500 fill-amber-400" />
                      <span>Xếp hạng tốc độ câu {currentQuestionIndex + 1}</span>
                    </div>
                    {currentOnlineResponses.length === 0 ? (
                      <p className="text-xs text-slate-500">Chưa có học sinh nào gửi đáp án.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {[...currentOnlineResponses]
                          .sort((a, b) => a.responseTimeMs - b.responseTimeMs)
                          .slice(0, 8)
                          .map((r, idx) => (
                            <div
                              key={r.id}
                              className="px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-200 text-xs font-bold flex items-center gap-1.5"
                            >
                              <span className="w-5 h-5 rounded-md bg-blue-600 text-white text-[10px] font-black flex items-center justify-center">
                                {idx + 1}
                              </span>
                              <span>{r.studentName}</span>
                              <span className="text-blue-700">
                                ({OPTION_LETTERS[r.selectedOption]} · {formatResponseTime(r.responseTimeMs)})
                              </span>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>

                  {/* Student Cards Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                    {onlineParticipants.map((p) => {
                      const resp = currentOnlineResponses.find((r) => r.studentId === p.studentId);
                      const orderIdx = currentOnlineResponses.findIndex((r) => r.studentId === p.studentId);
                      const letter = resp ? OPTION_LETTERS[resp.selectedOption] : null;
                      const isCorrect = revealAnswer && letter && letter === currentQ?.correctOption;
                      const isWrong = revealAnswer && letter && letter !== currentQ?.correctOption;

                      return (
                        <div
                          key={p.studentId}
                          className={`p-2.5 rounded-xl border text-xs space-y-1 ${
                            isCorrect
                              ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                              : isWrong
                              ? 'bg-rose-50 border-rose-400 text-rose-950'
                              : resp
                              ? 'bg-blue-50 border-blue-400 text-blue-950'
                              : 'bg-white border-slate-200 text-slate-600'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold truncate">{p.displayName}</span>
                            {orderIdx >= 0 && (
                              <span className="text-[10px] font-black text-blue-700 bg-white px-1 rounded border border-blue-200">
                                #{orderIdx + 1}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-1">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                isCorrect
                                  ? 'bg-emerald-600 text-white'
                                  : isWrong
                                  ? 'bg-rose-600 text-white'
                                  : resp
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {isCorrect
                                ? `Đúng (${letter})`
                                : isWrong
                                ? `Sai (${letter})`
                                : resp
                                ? `Chọn ${letter}`
                                : 'Đang chờ'}
                            </span>
                            {resp && (
                              <span className="text-[10px] opacity-80">
                                {formatResponseTime(resp.responseTimeMs)}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {onlineError && (
        <div className="fixed bottom-24 right-6 z-50 px-4 py-3 rounded-2xl bg-rose-600 text-white text-xs font-bold shadow-xl flex items-center gap-2">
          <span>{onlineError}</span>
          <button
            type="button"
            onClick={() => setOnlineError(null)}
            className="underline cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

    </div>
  );
};
