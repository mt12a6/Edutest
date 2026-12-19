import React, { useMemo, useState } from 'react';
import {
  Trophy,
  Download,
  ArrowUpDown,
  Zap,
  CheckCircle2,
  XCircle,
  Clock,
  Medal,
} from 'lucide-react';
import { PlickersOnlineParticipant, PlickersOnlineRoom } from '../../types/plickersOnline';
import {
  computeFinalSummaryRows,
  formatResponseTime,
} from '../../services/plickersOnlineService';

interface PlickersOnlineSummaryTableProps {
  room: PlickersOnlineRoom;
  participants: PlickersOnlineParticipant[];
}

export const PlickersOnlineSummaryTable: React.FC<PlickersOnlineSummaryTableProps> = ({
  room,
  participants,
}) => {
  const [sortBy, setSortBy] = useState<'score' | 'speed'>('score');

  const rows = useMemo(
    () => computeFinalSummaryRows(participants, sortBy),
    [participants, sortBy]
  );

  const handleExportCSV = () => {
    const headers = [
      'STT',
      'Họ tên học sinh',
      'Mã HS',
      'Lớp',
      'Tổng số câu đúng',
      'Tổng số câu sai',
      'Tổng điểm',
      'Thời gian trả lời trung bình (giây)',
      'Số lần trả lời nhanh nhất',
      'Thứ hạng',
    ];
    const body = rows.map((r, idx) => [
      idx + 1,
      `"${r.displayName.replace(/"/g, '""')}"`,
      `"${r.studentCode || ''}"`,
      `"${r.className || ''}"`,
      r.correctCount,
      r.wrongCount,
      r.totalScore,
      r.avgResponseTimeMs > 0 ? (r.avgResponseTimeMs / 1000).toFixed(2) : '',
      r.fastestCount,
      r.rank,
    ]);
    const csv = '\uFEFF' + [headers.join(','), ...body.map((b) => b.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Plickers_Online_${room.roomCode}_TongHop.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const getRankBadge = (rank: number) => {
    if (rank === 1) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800 border border-amber-300 font-black text-xs">
          <Trophy className="w-3.5 h-3.5 text-amber-600" />
          Hạng 1
        </span>
      );
    }
    if (rank === 2) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-800 border border-slate-300 font-bold text-xs">
          <Medal className="w-3.5 h-3.5 text-slate-500" />
          Hạng 2
        </span>
      );
    }
    if (rank === 3) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-orange-100 text-orange-800 border border-orange-300 font-bold text-xs">
          <Medal className="w-3.5 h-3.5 text-orange-600" />
          Hạng 3
        </span>
      );
    }
    return <span className="text-xs font-bold text-slate-600">#{rank}</span>;
  };

  return (
    <div className="bg-white rounded-2xl border border-blue-200 shadow-xs overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-3.5 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
            <Trophy className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black text-slate-900">
              Bảng Tổng Hợp Kết Quả — Phòng {room.roomCode}
            </h3>
            <p className="text-xs text-slate-600">
              {room.examTitle} · {rows.length} học sinh tham gia
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-xl bg-white border border-blue-200 p-0.5">
            <button
              type="button"
              onClick={() => setSortBy('score')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                sortBy === 'score'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-blue-50'
              }`}
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>Theo điểm</span>
            </button>
            <button
              type="button"
              onClick={() => setSortBy('speed')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                sortBy === 'speed'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-blue-50'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Theo tốc độ</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCSV}
            disabled={rows.length === 0}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất Excel (CSV)</span>
          </button>
        </div>
      </div>

      {/* Responsive Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-600">
              <th className="py-3 px-3 text-center w-12">STT</th>
              <th className="py-3 px-3">Họ tên học sinh</th>
              <th className="py-3 px-3 text-center">Tổng số câu đúng</th>
              <th className="py-3 px-3 text-center">Tổng số câu sai</th>
              <th className="py-3 px-3 text-center">Tổng điểm</th>
              <th className="py-3 px-3 text-center">Thời gian TB</th>
              <th className="py-3 px-3 text-center">Số lần nhanh nhất</th>
              <th className="py-3 px-3 text-center">Thứ hạng</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-xs text-slate-500">
                  Chưa có học sinh nào tham gia phòng kiểm tra này.
                </td>
              </tr>
            ) : (
              rows.map((r, idx) => (
                <tr
                  key={r.studentId}
                  className={
                    r.rank === 1
                      ? 'bg-amber-50/40 hover:bg-amber-50/70'
                      : 'hover:bg-blue-50/40'
                  }
                >
                  <td className="py-2.5 px-3 text-center text-xs font-bold text-slate-500">
                    {idx + 1}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-slate-900">{r.displayName}</div>
                    <div className="text-[11px] text-slate-500">
                      {r.className}
                      {r.studentCode ? ` · Mã: ${r.studentCode}` : ''}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 font-bold text-xs border border-emerald-200">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {r.correctCount}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-50 text-rose-700 font-bold text-xs border border-rose-200">
                      <XCircle className="w-3.5 h-3.5" />
                      {r.wrongCount}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <span className="text-base font-black text-blue-700">
                      {Number.isInteger(r.totalScore)
                        ? r.totalScore
                        : r.totalScore.toFixed(2)}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
                      <Clock className="w-3.5 h-3.5 text-blue-500" />
                      {formatResponseTime(r.avgResponseTimeMs)}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    {r.fastestCount > 0 ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 font-bold text-xs border border-blue-200">
                        <Zap className="w-3.5 h-3.5 fill-blue-500 text-blue-500" />
                        {r.fastestCount}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">0</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-center">{getRankBadge(r.rank)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
