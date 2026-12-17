import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  History,
  Image as ImageIcon,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  OMROptionLetter,
  OMRScanAnalysis,
  OMRSubKey,
  OMRTrueFalseValue,
} from '../../types/omr';
import { computeOMRScoreBreakdown } from '../../utils/omrSheetSpec';
import {
  classifySpecialRecognitionCase,
  getPart1RawReading,
  getPart2SubRawReading,
  getPart3ShortRawReading,
  getVerificationKeyPart1,
  getVerificationKeyPart2,
  getVerificationKeyPart3Short,
  mapGradeStatusToSemantic,
  OMR_COLOR_TOKENS,
  OMRChangeLogEntry,
  OMRSelectionTarget,
  OMRVerificationMap,
  UnifiedOMRStatistics,
} from '../../utils/omrGradingUIUtils';

interface OMRVerificationPanelProps {
  locked: boolean;
  analysis: OMRScanAnalysis | null;
  breakdown: ReturnType<typeof computeOMRScoreBreakdown>;
  stats: UnifiedOMRStatistics;
  verificationMap: OMRVerificationMap;
  changeLogs: OMRChangeLogEntry[];
  selectedTarget: OMRSelectionTarget | null;
  onSelectTarget: (target: OMRSelectionTarget) => void;
  onJumpToNextPending: () => void;
  onVerifyPart1: (q: number, value: OMROptionLetter | null, action: 'confirm' | 'edit') => void;
  onVerifyPart2Sub: (
    q: number,
    subKey: OMRSubKey,
    value: OMRTrueFalseValue | null,
    action: 'confirm' | 'edit'
  ) => void;
  onVerifyPart3Short: (q: number, value: string, action: 'confirm' | 'edit') => void;
  onSwitchSheetView?: (mode: 'overlay' | 'original') => void;
}

export const OMRColorLegendBar: React.FC = () => (
  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700">
    <span className="inline-flex items-center gap-1.5 font-semibold">
      <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 shrink-0" />
      <span>Đúng</span>
    </span>
    <span className="inline-flex items-center gap-1.5 font-semibold">
      <span className="w-2.5 h-2.5 rounded-full bg-rose-600 shrink-0" />
      <span>Sai</span>
    </span>
    <span className="inline-flex items-center gap-1.5 font-semibold">
      <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
      <span>Cần kiểm tra</span>
    </span>
    <span className="inline-flex items-center gap-1.5 font-semibold">
      <span className="w-2.5 h-2.5 rounded-full bg-slate-500 shrink-0" />
      <span>Bỏ trống</span>
    </span>
    <span className="inline-flex items-center gap-1.5 font-semibold">
      <span className="w-2.5 h-2.5 rounded-full border-2 border-blue-600 bg-white shrink-0" />
      <span className="text-blue-800">Đáp án chuẩn</span>
    </span>
  </div>
);

export const OMRVerificationPanel: React.FC<OMRVerificationPanelProps> = ({
  locked,
  analysis,
  breakdown,
  stats,
  verificationMap,
  changeLogs,
  selectedTarget,
  onSelectTarget,
  onJumpToNextPending,
  onVerifyPart1,
  onVerifyPart2Sub,
  onVerifyPart3Short,
  onSwitchSheetView,
}) => {
  const [showLogs, setShowLogs] = useState(false);

  const renderBubbleBars = (
    bubbles: Array<{ label: string; fillScore: number; coreDarkRatio: number }>,
    correctKey?: string,
    suggested?: string | null
  ) => {
    if (!bubbles || bubbles.length === 0) return null;
    return (
      <div className="space-y-1 pt-1">
        <div className="text-[11px] font-semibold text-slate-600">
          Độ đậm các ô phần mềm đo được trên phiếu:
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {bubbles.map((b) => {
            const pct = Math.round(b.fillScore * 100);
            const isKey = correctKey === b.label;
            const isSug = suggested === b.label;
            return (
              <div
                key={`bar-${b.label}`}
                className={`px-2 py-1 rounded-lg border text-[11px] flex items-center justify-between gap-1 ${
                  isSug
                    ? 'bg-amber-50 border-amber-300 text-amber-950 font-bold'
                    : 'bg-white border-slate-200 text-slate-700'
                }`}
              >
                <span className="font-mono font-bold">
                  {b.label}
                  {isKey ? ' ★' : ''}
                </span>
                <span className="tabular-nums">{pct}%</span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // Render inspector content for the currently selected question/sub-item
  const renderSelectedInspector = () => {
    if (!selectedTarget) {
      if (stats.hasPendingVerification) {
        const warnCodes = analysis?.warningCodes?.filter(Boolean) || [];
        return (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <span>
                  Có <strong>{stats.needsReviewCount}</strong> mục đánh dấu vàng chờ giáo viên kiểm tra &amp; xác nhận (chưa tính sai).
                </span>
                {warnCodes.length > 0 && (
                  <div className="mt-1 font-bold text-amber-900">
                    Danh sách cảnh báo: {warnCodes.join(', ')}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onJumpToNextPending}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Kiểm tra câu vàng</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      }
      return null;
    }

    if (selectedTarget.section === 'part1') {
      const res = breakdown.part1Results.find(
        (r) => r.questionNumber === selectedTarget.questionNumber
      );
      if (!res) return null;
      const raw = getPart1RawReading(analysis, res);
      const vEntry = verificationMap[getVerificationKeyPart1(res.questionNumber)];
      const diag = classifySpecialRecognitionCase({
        reading: raw,
        gradeStatus: res.status,
        quality: analysis?.quality,
        verificationEntry: vEntry,
      });

      const currentStudentDisp = res.selectedOption || 'Trống';
      const candStr = raw.candidates.length > 0 ? raw.candidates.join(', ') : null;

      return (
        <div
          className={`p-3.5 rounded-2xl border space-y-2.5 text-xs ${
            OMR_COLOR_TOKENS[diag.semantic].cardClass
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-extrabold text-sm text-slate-900">
                Kiểm tra: Phần I · Câu {res.questionNumber}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                  OMR_COLOR_TOKENS[diag.semantic].badgeClass
                }`}
              >
                {diag.caseLabel}
              </span>
              <span className="text-[11px] font-semibold text-slate-600">
                {vEntry
                  ? vEntry.source === 'teacher_edited'
                    ? '· GV đã chỉnh sửa'
                    : '· GV đã xác nhận'
                  : '· Tự động nhận diện'}
              </span>
            </div>

            {onSwitchSheetView && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSwitchSheetView('original')}
                  className="px-2 py-1 rounded-lg bg-white/90 hover:bg-white border border-slate-300 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <ImageIcon className="w-3 h-3" />
                  <span>Ảnh gốc</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchSheetView('overlay')}
                  className="px-2 py-1 rounded-lg bg-white/90 hover:bg-white border border-slate-300 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Eye className="w-3 h-3" />
                  <span>Vùng nhận diện</span>
                </button>
              </div>
            )}
          </div>

          {/* 4 Separated Fields: Student Answer, Correct Answer, Confidence, Grading Status */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-white/80 rounded-xl p-2 border border-slate-200/80">
            <div>
              <div className="text-[10px] text-slate-500 font-semibold">HS thực tế tô</div>
              <div className="font-mono font-extrabold text-slate-900 text-sm">
                {currentStudentDisp}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-blue-700 font-semibold">Đáp án chuẩn</div>
              <div className="font-mono font-extrabold text-blue-700 text-sm">
                {res.correctOption || '--'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 font-semibold">Độ tin cậy</div>
              <div className="font-bold text-slate-900 tabular-nums text-sm">
                {diag.confidencePercent}%
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 font-semibold">Phần mềm nghi ngờ</div>
              <div className="font-mono font-bold text-amber-800 text-sm">
                {candStr || 'Không có'}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-700 leading-relaxed">{diag.explanation}</p>

          {renderBubbleBars(diag.sortedBubbles, res.correctOption, diag.suggestedAnswer)}

          {locked && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['A', 'B', 'C', 'D'] as OMROptionLetter[]).map((opt) => {
                  const isActive = res.selectedOption === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => onVerifyPart1(res.questionNumber, opt, 'edit')}
                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-extrabold border cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      Chọn {opt}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => onVerifyPart1(res.questionNumber, null, 'edit')}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                    res.selectedOption === null && res.status === 'blank'
                      ? 'bg-slate-700 border-slate-700 text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Bỏ trống
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {diag.semantic === 'needs_review' && diag.suggestedAnswer && (
                  <button
                    type="button"
                    onClick={() =>
                      onVerifyPart1(
                        res.questionNumber,
                        diag.suggestedAnswer as OMROptionLetter,
                        'confirm'
                      )
                    }
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Chốt theo gợi ý ({diag.suggestedAnswer})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onVerifyPart1(res.questionNumber, res.selectedOption, 'confirm')}
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Xác nhận</span>
                </button>

                {stats.hasPendingVerification && (
                  <button
                    type="button"
                    onClick={onJumpToNextPending}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Câu KT tiếp</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      );
    }

    if (selectedTarget.section === 'part2') {
      const blk = breakdown.part2Results.find(
        (b) => b.questionNumber === selectedTarget.questionNumber
      );
      if (!blk) return null;
      const sk: OMRSubKey = selectedTarget.subKey || 'a';
      const sub = blk.items[sk];
      const raw = getPart2SubRawReading(analysis, blk, sk);
      const vEntry = verificationMap[getVerificationKeyPart2(blk.questionNumber, sk)];
      const diag = classifySpecialRecognitionCase({
        reading: raw,
        gradeStatus: sub.status,
        quality: analysis?.quality,
        verificationEntry: vEntry,
      });

      return (
        <div
          className={`p-3.5 rounded-2xl border space-y-2.5 text-xs ${
            OMR_COLOR_TOKENS[diag.semantic].cardClass
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-extrabold text-sm text-slate-900">
                Kiểm tra: Phần II · Câu {blk.questionNumber} ý {sk}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                  OMR_COLOR_TOKENS[diag.semantic].badgeClass
                }`}
              >
                {diag.caseLabel}
              </span>
              <span className="text-[11px] font-semibold text-slate-600">
                {vEntry
                  ? vEntry.source === 'teacher_edited'
                    ? '· GV đã chỉnh sửa'
                    : '· GV đã xác nhận'
                  : '· Tự động nhận diện'}
              </span>
            </div>

            <div className="flex items-center gap-1">
              {(['a', 'b', 'c', 'd'] as OMRSubKey[]).map((subK) => (
                <button
                  key={subK}
                  type="button"
                  onClick={() =>
                    onSelectTarget({
                      section: 'part2',
                      questionNumber: blk.questionNumber,
                      subKey: subK,
                    })
                  }
                  className={`px-2 py-1 rounded-md text-[11px] font-bold border cursor-pointer ${
                    sk === subK
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  ý {subK}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-white/80 rounded-xl p-2 border border-slate-200/80">
            <div>
              <div className="text-[10px] text-slate-500 font-semibold">HS thực tế tô</div>
              <div className="font-mono font-extrabold text-slate-900 text-sm">
                {sub.selectedValue || 'Trống'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-blue-700 font-semibold">Đáp án chuẩn</div>
              <div className="font-mono font-extrabold text-blue-700 text-sm">
                {sub.correctValue || '--'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 font-semibold">Độ tin cậy</div>
              <div className="font-bold text-slate-900 tabular-nums text-sm">
                {diag.confidencePercent}%
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 font-semibold">Phần mềm nghi ngờ</div>
              <div className="font-mono font-bold text-amber-800 text-sm">
                {raw.candidates.length > 0 ? raw.candidates.join(', ') : 'Không có'}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-700">{diag.explanation}</p>
          {renderBubbleBars(diag.sortedBubbles, sub.correctValue, diag.suggestedAnswer)}

          {locked && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['Đ', 'S'] as OMRTrueFalseValue[]).map((val) => {
                  const isActive = sub.selectedValue === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onVerifyPart2Sub(blk.questionNumber, sk, val, 'edit')}
                      className={`min-h-[34px] px-3.5 py-1 rounded-lg text-xs font-extrabold border cursor-pointer ${
                        isActive
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {val === 'Đ' ? 'Đúng (Đ)' : 'Sai (S)'}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => onVerifyPart2Sub(blk.questionNumber, sk, null, 'edit')}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                    sub.selectedValue === null && sub.status === 'blank'
                      ? 'bg-slate-700 border-slate-700 text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Bỏ trống
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {diag.semantic === 'needs_review' && diag.suggestedAnswer && (
                  <button
                    type="button"
                    onClick={() =>
                      onVerifyPart2Sub(
                        blk.questionNumber,
                        sk,
                        diag.suggestedAnswer as OMRTrueFalseValue,
                        'confirm'
                      )
                    }
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Chốt gợi ý ({diag.suggestedAnswer})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onVerifyPart2Sub(blk.questionNumber, sk, sub.selectedValue, 'confirm')}
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Xác nhận</span>
                </button>
              </div>
            </div>
          )}
        </div>
      );
    }

    // Part III Short Answer inspector
    const sr = breakdown.part3ShortResults.find(
      (r) => r.questionNumber === selectedTarget.questionNumber
    );
    if (!sr) return null;
    const raw = getPart3ShortRawReading(analysis, sr);
    const vEntry = verificationMap[getVerificationKeyPart3Short(sr.questionNumber)];
    const sem = mapGradeStatusToSemantic(sr.status);

    return (
      <div
        className={`p-3.5 rounded-2xl border space-y-2.5 text-xs ${
          OMR_COLOR_TOKENS[sem].cardClass
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-extrabold text-sm text-slate-900">
              Kiểm tra: Phần III (Trả lời ngắn) · Câu {sr.questionNumber}
            </span>
            <span
              className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                OMR_COLOR_TOKENS[sem].badgeClass
              }`}
            >
              {OMR_COLOR_TOKENS[sem].label}
            </span>
          </div>
          <span className="text-[11px] font-semibold text-slate-600">
            {vEntry ? 'GV đã xác nhận' : 'Tự động nhận diện'} · Tin cậy{' '}
            {Math.round((raw.confidence || 0) * 100)}%
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-white/80 rounded-xl p-2 border border-slate-200/80">
          <div>
            <div className="text-[10px] text-slate-500 font-semibold">Giá trị HS tô</div>
            <div className="font-mono font-extrabold text-slate-900 text-sm">
              {sr.enteredAnswer || 'Trống'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-blue-700 font-semibold">Đáp án chuẩn</div>
            <div className="font-mono font-extrabold text-blue-700 text-sm">
              {sr.acceptableAnswers.join(' ; ') || 'GV chấm'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 font-semibold">Ghi chú nhận diện</div>
            <div className="font-medium text-slate-700 truncate">
              {raw.reason || (sr.status === 'blank' ? 'Để trống' : 'Bình thường')}
            </div>
          </div>
        </div>

        {locked && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => onVerifyPart3Short(sr.questionNumber, '', 'edit')}
              className="min-h-[34px] px-3 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
            >
              Xác nhận bỏ trống
            </button>
            <button
              type="button"
              onClick={() => onVerifyPart3Short(sr.questionNumber, sr.enteredAnswer, 'confirm')}
              className="min-h-[34px] px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Xác nhận câu trả lời</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-2.5">
      {/* Unified Legend */}
      <OMRColorLegendBar />

      {/* Teacher Verification Status & Provisional vs Confirmed Score Banner */}
      {stats.hasPendingVerification ? (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5 text-amber-950">
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Chờ xác nhận {stats.needsReviewCount} mục chưa rõ — Điểm tạm tính:{' '}
                <strong className="tabular-nums">{stats.provisionalScore}</strong>/{stats.maxScore}đ
                {' · '}
                Đã xác nhận:{' '}
                <strong className="tabular-nums">{stats.confirmedScore}</strong>đ
                {stats.potentialMaxScore > stats.provisionalScore && (
                  <span className="text-amber-800">
                    {' '}
                    (nếu khớp gợi ý: ~{stats.potentialMaxScore}đ)
                  </span>
                )}
              </span>
            </div>
            <div className="text-[11px] text-amber-800">
              Các câu vàng không bị tự động tính sai; giáo viên kiểm tra ảnh gốc rồi chọn xác nhận hoặc sửa đáp án.
            </div>
          </div>

          <button
            type="button"
            onClick={onJumpToNextPending}
            className="min-h-[34px] px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <span>Kiểm tra câu vàng ({stats.needsReviewCount})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        stats.verifiedByTeacherCount > 0 && (
          <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Tất cả câu đã được xác nhận ({stats.verifiedByTeacherCount} mục GV đã kiểm tra
                {stats.editedByTeacherCount > 0
                  ? `, ${stats.editedByTeacherCount} mục đã chỉnh sửa`
                  : ''}
                ).
              </span>
            </span>
          </div>
        )
      )}

      {/* Selected Question Detailed Verification Card */}
      {renderSelectedInspector()}

      {/* Collapsible Change History Log */}
      {changeLogs.length > 0 && (
        <div className="border border-slate-200 rounded-xl bg-slate-50/70 overflow-hidden text-xs">
          <button
            type="button"
            onClick={() => setShowLogs((s) => !s)}
            className="w-full px-3 py-2 flex items-center justify-between text-slate-700 font-bold hover:bg-slate-100 cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-slate-600" />
              <span>Lịch sử kiểm tra &amp; chỉnh sửa của giáo viên ({changeLogs.length})</span>
            </span>
            <span className="text-[11px] text-slate-500">{showLogs ? 'Thu gọn' : 'Xem chi tiết'}</span>
          </button>

          {showLogs && (
            <div className="px-3 pb-2.5 space-y-1 max-h-36 overflow-y-auto border-t border-slate-200 pt-2 bg-white">
              {changeLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 text-[11px] py-1 border-b border-slate-100 last:border-0"
                >
                  <div className="flex items-center gap-1.5">
                    {log.action === 'confirm' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    )}
                    <span className="font-bold text-slate-800">{log.targetLabel}:</span>
                    <span className="text-slate-500">{log.fromLabel}</span>
                    <span aria-hidden="true">→</span>
                    <span className="font-bold text-slate-900">{log.toLabel}</span>
                  </div>
                  <span className="text-[10px] text-slate-400 tabular-nums">{log.timestamp}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
