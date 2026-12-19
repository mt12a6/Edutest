import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Grid3X3,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { SchoolClass } from '../../types';
import { AI_CLASSROOM_SCHEMA_VERSION, SeatPositionRecord } from '../../types/aiClassroom';
import { generateQRCodeDataUrl } from '../../utils/qrEncoder';
import {
  deleteSeatPosition,
  generateSeatQrToken,
  saveSeatPosition,
  addIntegrationLog,
} from '../../services/aiClassroomService';
import {
  exportSeatMapToExcel,
  parseSeatMapExcelFile,
  syncRosterToSeatPositions,
} from '../../services/edutestConnector';

interface SeatMapManagerProps {
  selectedClass: SchoolClass;
  seats: SeatPositionRecord[];
  teacherId: string;
  teacherName: string;
  onSeatsUpdated: (nextSeats: SeatPositionRecord[]) => void;
  onSelectStudentForScan?: (seat: SeatPositionRecord) => void;
}

export const SeatMapManager: React.FC<SeatMapManagerProps> = ({
  selectedClass,
  seats,
  teacherId,
  teacherName,
  onSeatsUpdated,
  onSelectStudentForScan,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [colsPerRow, setColsPerRow] = useState<number>(6);
  const [isSyncing, setIsSyncing] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [editingSeat, setEditingSeat] = useState<SeatPositionRecord | null>(null);
  const [qrPreview, setQrPreview] = useState<{ seat: SeatPositionRecord; url: string } | null>(null);

  const maxRow = useMemo(
    () => Math.max(4, ...seats.map((s) => s.row || 1)),
    [seats]
  );
  const maxCol = useMemo(
    () => Math.max(colsPerRow, ...seats.map((s) => s.col || 1)),
    [seats, colsPerRow]
  );

  const seatLookup = useMemo(() => {
    const map = new Map<string, SeatPositionRecord>();
    for (const s of seats) map.set(`${s.row}-${s.col}`, s);
    return map;
  }, [seats]);

  const showMsg = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 4000);
  };

  const handleSyncRoster = async () => {
    setIsSyncing(true);
    try {
      const next = await syncRosterToSeatPositions(selectedClass.id, colsPerRow, teacherName);
      onSeatsUpdated(next);
      showMsg('ok', `Đã đồng bộ ${next.length} học sinh từ danh sách lớp ${selectedClass.name} vào sơ đồ ghế.`);
    } catch (err: any) {
      showMsg('err', err?.message || 'Không thể đồng bộ danh sách lớp.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsSyncing(true);
    try {
      const imported = await parseSeatMapExcelFile(file, selectedClass.id);
      if (!imported.length) {
        showMsg('err', 'File Excel không có dòng học sinh hợp lệ.');
        return;
      }
      for (const s of imported) {
        await saveSeatPosition({ ...s, updatedBy: teacherName });
      }
      await addIntegrationLog({
        classId: selectedClass.id,
        action: 'IMPORT_STUDENTS_EXCEL',
        status: 'SUCCESS',
        actorId: teacherId,
        actorName: teacherName,
        summary: `Nhập ${imported.length} học sinh & vị trí ghế từ Excel (${file.name})`,
        recordCount: imported.length,
      });
      onSeatsUpdated(imported);
      showMsg('ok', `Đã nhập ${imported.length} vị trí ghế từ Excel.`);
    } catch (err: any) {
      showMsg('err', err?.message || 'Lỗi đọc file Excel.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleOpenCell = (row: number, col: number) => {
    const existing = seatLookup.get(`${row}-${col}`);
    if (existing) {
      setEditingSeat({ ...existing });
    } else {
      const rowLetter = String.fromCharCode(64 + Math.min(26, row));
      const code = `HS${String(seats.length + 1).padStart(2, '0')}`;
      setEditingSeat({
        id: `${selectedClass.id}_st_${Date.now()}`,
        schemaVersion: AI_CLASSROOM_SCHEMA_VERSION,
        kind: 'aic_seat_position',
        classId: selectedClass.id,
        studentId: `st_${selectedClass.id}_${Date.now()}`,
        studentCode: code,
        studentName: '',
        seatLabel: `${rowLetter}${col}`,
        row,
        col,
        qrToken: generateSeatQrToken(selectedClass.id, code),
        isParticipating: true,
        updatedAt: Date.now(),
        updatedBy: teacherName,
      });
    }
  };

  const handleSaveSeat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSeat || !editingSeat.studentName.trim() || !editingSeat.studentCode.trim()) {
      showMsg('err', 'Vui lòng nhập đầy đủ mã học sinh và họ tên.');
      return;
    }
    try {
      const saved = await saveSeatPosition({
        ...editingSeat,
        studentName: editingSeat.studentName.trim(),
        studentCode: editingSeat.studentCode.trim(),
        qrToken: generateSeatQrToken(selectedClass.id, editingSeat.studentCode.trim()),
        updatedBy: teacherName,
      });
      const next = [...seats.filter((s) => s.studentId !== saved.studentId), saved].sort(
        (a, b) => a.row - b.row || a.col - b.col
      );
      onSeatsUpdated(next);
      setEditingSeat(null);
      showMsg('ok', `Đã lưu vị trí ghế ${saved.seatLabel} — ${saved.studentName}.`);
    } catch (err: any) {
      showMsg('err', err?.message || 'Lỗi lưu vị trí ghế.');
    }
  };

  const handleDeleteSeat = async (seat: SeatPositionRecord) => {
    try {
      await deleteSeatPosition(selectedClass.id, seat.studentId);
      onSeatsUpdated(seats.filter((s) => s.studentId !== seat.studentId));
      setEditingSeat(null);
      showMsg('ok', `Đã gỡ ghế ${seat.seatLabel}.`);
    } catch (err: any) {
      showMsg('err', err?.message || 'Lỗi xóa ghế.');
    }
  };

  const handleShowQr = async (seat: SeatPositionRecord) => {
    try {
      const url = await generateQRCodeDataUrl(seat.qrToken);
      setQrPreview({ seat, url });
    } catch {
      showMsg('err', 'Không thể tạo mã QR định danh.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
            <Grid3X3 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Sơ đồ chỗ ngồi lớp {selectedClass.name}</span>
          </div>
          <span className="text-[11px] px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 font-semibold">
            {seats.filter((s) => s.isParticipating).length}/{seats.length} đang tham gia
          </span>
          <label className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <span>Số cột:</span>
            <select
              value={colsPerRow}
              onChange={(e) => setColsPerRow(Number(e.target.value))}
              className="text-xs px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
            >
              {[4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>{n} cột</option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleSyncRoster}
            disabled={isSyncing}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/90 hover:bg-emerald-600 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 dark:text-emerald-300 dark:border dark:border-emerald-500/30 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>Đồng bộ từ DS lớp</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={handleImportExcel}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Nhập Excel</span>
          </button>

          <button
            type="button"
            onClick={() => exportSeatMapToExcel(selectedClass.name, seats)}
            disabled={seats.length === 0}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất Excel</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold border ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/70 dark:border-emerald-500/30 dark:text-emerald-200'
              : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/70 dark:border-rose-500/30 dark:text-rose-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Teacher Podium / Front Board */}
      <div className="w-full max-w-md mx-auto py-1.5 px-4 rounded-xl bg-slate-200/80 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-center text-[11px] font-bold uppercase tracking-widest text-slate-600 dark:text-slate-300">
        Bục giảng / Bảng lớp (Hàng 1 gần nhất)
      </div>

      {/* Seat Grid */}
      <div className="overflow-x-auto pb-2">
        <div
          className="grid gap-2.5 min-w-[560px]"
          style={{ gridTemplateColumns: `repeat(${maxCol}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: maxRow }, (_, rIdx) => {
            const row = rIdx + 1;
            return Array.from({ length: maxCol }, (_, cIdx) => {
              const col = cIdx + 1;
              const seat = seatLookup.get(`${row}-${col}`);
              const rowLetter = String.fromCharCode(64 + Math.min(26, row));

              if (!seat) {
                return (
                  <button
                    key={`${row}-${col}`}
                    type="button"
                    onClick={() => handleOpenCell(row, col)}
                    className="h-20 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 hover:border-emerald-500/50 hover:bg-emerald-50/40 dark:hover:bg-emerald-500/10 flex flex-col items-center justify-center gap-1 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-300 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span className="text-[10px] font-semibold">{rowLetter}{col}</span>
                  </button>
                );
              }

              return (
                <div
                  key={`${row}-${col}`}
                  className={`p-2 rounded-xl border transition-colors flex flex-col justify-between gap-1.5 min-h-[82px] ${
                    seat.isParticipating
                      ? 'bg-white dark:bg-slate-900/90 border-slate-200 dark:border-slate-700/80 hover:border-emerald-500/50'
                      : 'bg-slate-100/70 dark:bg-slate-900/30 border-slate-200 dark:border-slate-800 opacity-60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {seat.seatLabel}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleShowQr(seat)}
                        className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-blue-500 cursor-pointer"
                        title="Xem mã QR định danh"
                      >
                        <QrCode className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenCell(row, col)}
                        className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-emerald-500 cursor-pointer"
                        title="Sửa thông tin ghế"
                      >
                        {seat.isParticipating ? (
                          <UserCheck className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <UserX className="w-3 h-3 text-slate-400" />
                        )}
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onSelectStudentForScan ? onSelectStudentForScan(seat) : handleOpenCell(row, col)
                    }
                    className="text-left cursor-pointer"
                  >
                    <p className="text-[11px] font-bold text-slate-900 dark:text-slate-100 leading-tight line-clamp-1">
                      {seat.studentName}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
                      {seat.studentCode}{seat.cardId ? ` · #${seat.cardId}` : ''}
                    </p>
                  </button>
                </div>
              );
            });
          })}
        </div>
      </div>

      {/* Note about privacy */}
      <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
        <span>
          Hệ thống định danh học sinh bằng <strong>Mã học sinh, QR và vị trí ghế</strong> — tuyệt đối không sử dụng nhận diện khuôn mặt.
        </span>
      </p>

      {/* Edit Seat Modal */}
      {editingSeat && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveSeat}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Cấu hình vị trí ghế {editingSeat.seatLabel}
              </h4>
              <button
                type="button"
                onClick={() => setEditingSeat(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Mã học sinh</span>
                <input
                  type="text"
                  value={editingSeat.studentCode}
                  onChange={(e) => setEditingSeat({ ...editingSeat, studentCode: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  required
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Nhãn ghế</span>
                <input
                  type="text"
                  value={editingSeat.seatLabel}
                  onChange={(e) => setEditingSeat({ ...editingSeat, seatLabel: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  required
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-600 dark:text-slate-300">Họ và tên học sinh</span>
              <input
                type="text"
                value={editingSeat.studentName}
                onChange={(e) => setEditingSeat({ ...editingSeat, studentName: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                required
              />
            </label>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Hàng</span>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={editingSeat.row}
                  onChange={(e) => setEditingSeat({ ...editingSeat, row: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Cột</span>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={editingSeat.col}
                  onChange={(e) => setEditingSeat({ ...editingSeat, col: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-600 dark:text-slate-300">ID thẻ QR</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={editingSeat.cardId ?? ''}
                  onChange={(e) =>
                    setEditingSeat({
                      ...editingSeat,
                      cardId: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={editingSeat.isParticipating}
                onChange={(e) => setEditingSeat({ ...editingSeat, isParticipating: e.target.checked })}
                className="rounded border-slate-300"
              />
              <span>Học sinh đang tham gia phiên học này</span>
            </label>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
              {seats.some((s) => s.studentId === editingSeat.studentId) ? (
                <button
                  type="button"
                  onClick={() => handleDeleteSeat(editingSeat)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Gỡ ghế</span>
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingSeat(null)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Lưu</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* QR Token Preview Modal */}
      {qrPreview && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-xs rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 text-center space-y-3 shadow-2xl">
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {qrPreview.seat.studentName} ({qrPreview.seat.seatLabel})
            </h4>
            <img
              src={qrPreview.url}
              alt={qrPreview.seat.qrToken}
              className="w-44 h-44 mx-auto rounded-xl bg-white p-2 border border-slate-200"
            />
            <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
              {qrPreview.seat.qrToken}
            </p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Quét mã này khi gọi học sinh hoặc gắn tại bàn (không lưu ảnh khuôn mặt).
            </p>
            <button
              type="button"
              onClick={() => setQrPreview(null)}
              className="w-full py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-800 dark:hover:bg-slate-700 cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
