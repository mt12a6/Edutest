import React, { useEffect, useState } from 'react';
import {
  MonitorPlay,
  Plus,
  Play,
  KeyRound,
  History,
  Trash2,
  Users,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Exam, SchoolClass } from '../../types';
import { PlickersOnlineRoom, StudentJoinDraft } from '../../types/plickersOnline';
import {
  deletePlickersOnlineRoom,
  getRoomByCode,
  listRecentRooms,
  loadStudentJoinDraft,
} from '../../services/plickersOnlineService';
import { PlickersOnlineSetupModal } from './PlickersOnlineSetupModal';
import { PlickersOnlineTeacherControl } from './PlickersOnlineTeacherControl';
import { PlickersOnlineStudentView } from './PlickersOnlineStudentView';

interface PlickersOnlineHubProps {
  exams: Exam[];
  classes: SchoolClass[];
}

export const PlickersOnlineHub: React.FC<PlickersOnlineHubProps> = ({
  exams,
  classes,
}) => {
  const { user, profile, activeRole, isTeacher, isAdmin } = useAuth();
  const canHost = Boolean(
    activeRole === 'teacher' ||
      activeRole === 'admin' ||
      isTeacher ||
      isAdmin ||
      profile?.role === 'teacher' ||
      profile?.role === 'admin'
  );

  // Active mode routing
  const [teacherRoomCode, setTeacherRoomCode] = useState<string | null>(null);
  const [studentRoomCode, setStudentRoomCode] = useState<string | null>(null);
  const [studentDraft, setStudentDraft] = useState<StudentJoinDraft | null>(() =>
    loadStudentJoinDraft()
  );

  // Student join input
  const [roomCodeInput, setRoomCodeInput] = useState<string>('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [checkingRoom, setCheckingRoom] = useState(false);

  // Teacher history & setup modal
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [recentRooms, setRecentRooms] = useState<PlickersOnlineRoom[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [deleteConfirmCode, setDeleteConfirmCode] = useState<string | null>(null);

  const loadRooms = async () => {
    setLoadingRooms(true);
    try {
      const list = await listRecentRooms(30);
      setRecentRooms(list);
    } catch {
      setJoinError('Không thể tải danh sách phòng gần đây. Vui lòng thử lại.');
    } finally {
      setLoadingRooms(false);
    }
  };

  useEffect(() => {
    // Auto-join from URL param ?room=XXXXXX
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlRoom = params.get('room');
      if (urlRoom && urlRoom.trim().length >= 4) {
        const clean = urlRoom.trim().toUpperCase();
        setRoomCodeInput(clean);
        if (!canHost) {
          setStudentRoomCode(clean);
        }
      }
    }
  }, [canHost]);

  useEffect(() => {
    if (canHost && !teacherRoomCode && !studentRoomCode) {
      loadRooms();
    }
  }, [canHost, teacherRoomCode, studentRoomCode]);

  const handleStudentEnterRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    const code = roomCodeInput.trim().toUpperCase();
    if (code.length < 4) {
      setJoinError('Vui lòng nhập mã phòng kiểm tra do giáo viên cung cấp.');
      return;
    }
    setCheckingRoom(true);
    try {
      const found = await getRoomByCode(code);
      if (!found) {
        setJoinError(`Không tìm thấy phòng "${code}". Vui lòng kiểm tra lại mã phòng.`);
        return;
      }
      setStudentRoomCode(code);
    } catch {
      setJoinError('Không thể kết nối máy chủ. Vui lòng thử lại.');
    } finally {
      setCheckingRoom(false);
    }
  };

  const handleDeleteRoom = async (code: string) => {
    try {
      await deletePlickersOnlineRoom(code);
      setDeleteConfirmCode(null);
      loadRooms();
    } catch {
      setJoinError(`Không thể xóa phòng "${code}". Vui lòng thử lại.`);
      setDeleteConfirmCode(null);
    }
  };

  // Active Teacher Control Screen
  if (teacherRoomCode) {
    return (
      <PlickersOnlineTeacherControl
        roomCode={teacherRoomCode}
        onBack={() => {
          setTeacherRoomCode(null);
          loadRooms();
        }}
      />
    );
  }

  // Active Student Screen
  if (studentRoomCode) {
    return (
      <PlickersOnlineStudentView
        roomCode={studentRoomCode}
        initialDraft={studentDraft}
        onExit={() => {
          setStudentRoomCode(null);
          setStudentDraft(null);
        }}
      />
    );
  }

  return (
    <div className="space-y-5 pb-12 max-w-6xl mx-auto">
      {/* Blue & White Hero Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-blue-600 via-blue-700 to-blue-900 text-white p-6 sm:p-7 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="space-y-2 max-w-2xl">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/15 border border-white/20 text-xs font-bold">
            <MonitorPlay className="w-4 h-4 text-sky-200" />
            <span>Plickers Online — Chế độ Phòng Máy</span>
          </span>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
            KIỂM TRA TRỰC TIẾP TRÊN MÁY TÍNH
          </h1>
          <p className="text-xs sm:text-sm text-blue-100 leading-relaxed">
            Học sinh chọn đáp án A/B/C/D trực tiếp trên máy tính cá nhân theo thời gian thực. Không cần thẻ giấy QR và không cần quét camera.
          </p>
        </div>

        {canHost && (
          <button
            type="button"
            onClick={() => setShowSetupModal(true)}
            className="self-start md:self-auto px-5 py-3.5 rounded-2xl bg-white hover:bg-blue-50 text-blue-800 text-sm font-black shadow-md inline-flex items-center gap-2 cursor-pointer shrink-0 active:scale-95 transition-transform"
          >
            <Plus className="w-5 h-5" />
            <span>Tạo phòng kiểm tra mới</span>
          </button>
        )}
      </div>

      {/* Student Join Card (Always visible so anyone with a code can join quickly) */}
      <div className="bg-white rounded-2xl border-2 border-blue-200 p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-blue-600" />
              <span>Học sinh vào phòng kiểm tra</span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Nhập mã phòng gồm 6 ký tự trên màn hình máy chiếu của giáo viên để bắt đầu làm bài.
            </p>
          </div>

          <form
            onSubmit={handleStudentEnterRoom}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full md:w-auto"
          >
            <input
              type="text"
              value={roomCodeInput}
              onChange={(e) => {
                setRoomCodeInput(e.target.value.toUpperCase());
                if (joinError) setJoinError(null);
              }}
              placeholder="Nhập mã phòng (VD: AB12CD)"
              maxLength={8}
              className="px-4 py-3 rounded-xl border-2 border-blue-200 bg-blue-50/40 text-sm font-black tracking-widest uppercase text-blue-900 placeholder:tracking-normal placeholder:font-medium placeholder:text-slate-400 focus:outline-none focus:border-blue-600 sm:w-64"
            />
            <button
              type="submit"
              disabled={checkingRoom}
              className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer shadow-xs disabled:opacity-60"
            >
              {checkingRoom ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4 fill-white" />
              )}
              <span>Vào làm bài</span>
            </button>
          </form>
        </div>

        {joinError && (
          <div className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{joinError}</span>
          </div>
        )}

        {studentDraft && !studentRoomCode && (
          <div className="mt-3 p-3 rounded-xl bg-blue-50 border border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-blue-900">
              Phiên gần nhất: <strong>{studentDraft.displayName}</strong> ở phòng{' '}
              <strong>{studentDraft.roomCode}</strong>
            </span>
            <button
              type="button"
              onClick={() => setStudentRoomCode(studentDraft.roomCode)}
              className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold cursor-pointer"
            >
              Kết nối lại
            </button>
          </div>
        )}
      </div>

      {/* Teacher Room History & Active Sessions */}
      {canHost && (
        <div className="bg-white rounded-2xl border border-blue-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-blue-50/70 border-b border-blue-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-blue-600" />
              <h3 className="text-sm sm:text-base font-black text-slate-900">
                Danh sách phòng &amp; Lịch sử kiểm tra ({recentRooms.length})
              </h3>
            </div>
            <button
              type="button"
              onClick={loadRooms}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-blue-50 border border-blue-200 text-xs font-bold text-blue-700 cursor-pointer"
            >
              Làm mới
            </button>
          </div>

          {loadingRooms ? (
            <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              <span>Đang tải lịch sử phòng...</span>
            </div>
          ) : recentRooms.length === 0 ? (
            <div className="p-10 text-center space-y-2 text-slate-500">
              <MonitorPlay className="w-9 h-9 text-blue-300 mx-auto" />
              <p className="text-sm font-bold text-slate-700">
                Chưa có phiên kiểm tra Plickers Online nào.
              </p>
              <p className="text-xs">
                Nhấn &ldquo;Tạo phòng kiểm tra mới&rdquo; ở trên để bắt đầu buổi kiểm tra phòng máy.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentRooms.map((r) => (
                <div
                  key={r.roomCode}
                  className="p-4 hover:bg-blue-50/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-lg bg-blue-600 text-white text-xs font-black tracking-widest">
                        {r.roomCode}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                          r.status === 'running'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : r.status === 'paused'
                            ? 'bg-amber-100 text-amber-800 border border-amber-200'
                            : r.status === 'ended'
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {r.status === 'running'
                          ? 'Đang diễn ra'
                          : r.status === 'paused'
                          ? 'Tạm dừng'
                          : r.status === 'ended'
                          ? 'Đã kết thúc'
                          : 'Đang chờ'}
                      </span>
                      <span className="text-[11px] font-bold text-slate-500">
                        {r.mode === 'sync' ? 'Làm đồng thời' : 'Tự làm hết'}
                      </span>
                    </div>
                    <h4 className="text-sm font-black text-slate-900 truncate">
                      {r.examTitle}
                    </h4>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-blue-500" />
                        Lớp: {r.className}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        {r.questions.length} câu
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {new Date(r.createdAt).toLocaleString('vi-VN')}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setTeacherRoomCode(r.roomCode)}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                    >
                      {r.status === 'ended' ? 'Xem bảng tổng hợp' : 'Mở điều khiển'}
                    </button>

                    {deleteConfirmCode === r.roomCode ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteRoom(r.roomCode)}
                          className="px-2.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Xóa
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmCode(null)}
                          className="px-2.5 py-2 rounded-xl bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmCode(r.roomCode)}
                        title="Xóa phòng"
                        className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create Room Setup Modal */}
      {canHost && (
        <PlickersOnlineSetupModal
          isOpen={showSetupModal}
          exams={exams}
          classes={classes}
          teacherId={user?.uid || 'teacher_local'}
          teacherName={profile?.displayName || user?.displayName || 'Giáo viên'}
          onClose={() => setShowSetupModal(false)}
          onRoomCreated={(room) => {
            setShowSetupModal(false);
            setTeacherRoomCode(room.roomCode);
          }}
        />
      )}
    </div>
  );
};
