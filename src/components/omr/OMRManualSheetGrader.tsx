import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardEdit,
  RotateCcw,
  Save,
  UserCheck,
  Zap,
} from 'lucide-react';
import { PlickersStudent, SchoolClass } from '../../types';
import {
  OMRGradedRecord,
  OMROptionLetter,
  OMRSubKey,
  OMRTemplateConfig,
  OMRTrueFalseValue,
} from '../../types/omr';
import {
  computeOMRScoreBreakdown,
  findMatchingExamCodeVariant,
  getObjectiveScoreSummary,
  getPart1ColumnLayout,
} from '../../utils/omrSheetSpec';
import { mapGradeStatusToSemantic, OMR_COLOR_TOKENS } from '../../utils/omrGradingUIUtils';
import { OMRColorLegendBar } from './OMRVerificationPanel';
import { getPlickersStudents } from '../../services/db';
import { findStudentBySbd } from '../../data/students2026Roster';

interface OMRManualSheetGraderProps {
  template: OMRTemplateConfig;
  classes: SchoolClass[];
  graderName: string;
  onSaveResult: (
    record: OMRGradedRecord,
    sheetImage: { dataUrl: string; width: number; height: number } | null
  ) => Promise<void>;
}

export const OMRManualSheetGrader: React.FC<OMRManualSheetGraderProps> = ({
  template,
  classes,
  graderName,
  onSaveResult,
}) => {
  const [selectedClass, setSelectedClass] = useState<string>(classes[0]?.name || 'Khác');
  const [classStudents, setClassStudents] = useState<PlickersStudent[]>([]);
  const [sbdInput, setSbdInput] = useState<string>('');
  const [studentNameInput, setStudentNameInput] = useState<string>('');
  const [examCodeInput, setExamCodeInput] = useState<string>(
    template.examCodes[0]?.code || '101'
  );
  const [part1Answers, setPart1Answers] = useState<Record<number, OMROptionLetter | null>>({});
  const [part2Answers, setPart2Answers] = useState<
    Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>>
  >({});
  const [part3ShortAnswers, setPart3ShortAnswers] = useState<Record<number, string>>({});
  const [part3EssayScore, setPart3EssayScore] = useState<number>(0);
  const [notesInput, setNotesInput] = useState<string>('');
  const [quickPasteAnswerStr, setQuickPasteAnswerStr] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);

  useEffect(() => {
    const validCodes = template.examCodes.map((c) => c.code);
    if (validCodes.length > 0 && !validCodes.includes(examCodeInput)) {
      setExamCodeInput(validCodes[0]);
    }
  }, [template.id, template.examCodes, examCodeInput]);

  useEffect(() => {
    const targetCls = classes.find((c) => c.name === selectedClass);
    if (!targetCls) {
      setClassStudents([]);
      return;
    }
    let mounted = true;
    getPlickersStudents(targetCls.id)
      .then((list) => {
        if (mounted) setClassStudents(list);
      })
      .catch(() => {
        if (mounted) setClassStudents([]);
      });
    return () => {
      mounted = false;
    };
  }, [selectedClass, classes]);

  const handleSelectRosterStudent = (studentId: string) => {
    const found = classStudents.find((s) => s.id === studentId);
    if (!found) return;
    setStudentNameInput(found.displayName);
    const codeVal = found.studentCode || (found.cardId ? String(found.cardId) : '');
    if (codeVal) {
      setSbdInput(codeVal.padStart(template.sbdDigits, '0'));
    }
  };

  const activeVariant = useMemo(
    () => findMatchingExamCodeVariant(template.examCodes, examCodeInput),
    [template.examCodes, examCodeInput]
  );

  const liveBreakdown = useMemo(
    () =>
      computeOMRScoreBreakdown({
        template,
        examCode: examCodeInput,
        part1Answers,
        part2Answers,
        part3ShortAnswers,
        part3EssayScore,
      }),
    [template, examCodeInput, part1Answers, part2Answers, part3ShortAnswers, part3EssayScore]
  );

  const handleApplyQuickStudentPart1 = () => {
    const tokens = quickPasteAnswerStr
      .toUpperCase()
      .replace(/[^ABCD\-_.]/g, '');
    if (!tokens) return;
    const next: Record<number, OMROptionLetter | null> = { ...part1Answers };
    for (let i = 0; i < Math.min(template.part1Count, tokens.length); i++) {
      const ch = tokens[i];
      next[i + 1] =
        ch === 'A' || ch === 'B' || ch === 'C' || ch === 'D'
          ? (ch as OMROptionLetter)
          : null;
    }
    setPart1Answers(next);
  };

  const handleResetStudent = () => {
    setSbdInput('');
    setStudentNameInput('');
    setPart1Answers({});
    setPart2Answers({});
    setPart3ShortAnswers({});
    setPart3EssayScore(0);
    setNotesInput('');
    setQuickPasteAnswerStr('');
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveBanner(null);
    try {
      const now = new Date().toISOString();
      const record: OMRGradedRecord = {
        id: `manual_${template.id}_${Date.now()}`,
        templateId: template.id,
        templateTitle: template.title,
        examId: template.linkedExamId,
        studentName: studentNameInput.trim() || `Thí sinh SBD ${sbdInput.trim() || '---'}`,
        sbd: sbdInput.trim(),
        className: selectedClass || 'Khác',
        examCode: examCodeInput || template.examCodes[0]?.code || '101',
        part1Results: liveBreakdown.part1Results,
        part2Results: liveBreakdown.part2Results,
        part3ShortResults: liveBreakdown.part3ShortResults,
        part1Score: liveBreakdown.part1Score,
        part1Max: liveBreakdown.part1Max,
        part2Score: liveBreakdown.part2Score,
        part2Max: liveBreakdown.part2Max,
        part3ShortScore: liveBreakdown.part3ShortScore,
        part3ShortMax: liveBreakdown.part3ShortMax,
        part3EssayScore: liveBreakdown.part3EssayScore,
        part3Max: liveBreakdown.part3Max,
        totalScore: liveBreakdown.totalScore,
        maxScore: liveBreakdown.maxScore,
        correctCount: liveBreakdown.correctCount,
        wrongCount: liveBreakdown.wrongCount,
        blankCount: liveBreakdown.blankCount,
        multipleCount: 0,
        ambiguousCount: 0,
        needsReview: false,
        hasImage: false,
        gradingMode: 'manual_sheet',
        gradedBy: graderName,
        notes: notesInput.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      };
      await onSaveResult(record, null);
      setSaveBanner(
        `Đã lưu bài làm của "${record.studentName}" (${record.totalScore}/${record.maxScore} điểm).`
      );
      handleResetStudent();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4 shadow-2xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ClipboardEdit className="w-4 h-4 text-indigo-600" />
              <span>Chấm thủ công / Nhập đáp án từ Phiếu tô thông thường</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Sử dụng chung cấu trúc đề, mã đề và thang điểm chuẩn ({template.part1Count} TN ·{' '}
              {template.part2Count} Đ/S · {template.part3ShortCount || 0} TL ngắn
              {template.includePart3Essay ? ' · Tự luận' : ''}).
            </p>
          </div>

          <div className="flex items-center gap-4 text-xs">
            <div className="text-right">
              <div className="text-[11px] text-slate-500">Tổng điểm tạm tính</div>
              <div className="text-lg font-extrabold text-emerald-700 tabular-nums">
                {liveBreakdown.totalScore} / {liveBreakdown.maxScore} điểm
              </div>
            </div>
            <button
              type="button"
              onClick={handleResetStudent}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Nhập bài mới</span>
            </button>
          </div>
        </div>

        <OMRColorLegendBar />

        {saveBanner && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{saveBanner}</span>
          </div>
        )}

        {/* Student & Exam Code Identification */}
        <div className="grid grid-cols-12 gap-2.5 text-xs">
          <div className="col-span-4 sm:col-span-2 lg:col-span-1">
            <label className="block font-semibold text-slate-600 mb-1">Lớp:</label>
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="w-full min-h-[40px] px-2 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
            >
              {classes.length > 0 ? (
                classes.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))
              ) : (
                <option value="Khác">Khác</option>
              )}
              <option value="Khác">Khác / Tự nhập</option>
            </select>
          </div>

          <div className="col-span-8 sm:col-span-5 lg:col-span-3">
            <label className="block font-semibold text-slate-600 mb-1">Chọn nhanh từ DS lớp:</label>
            <div className="relative">
              <select
                value=""
                onChange={(e) => handleSelectRosterStudent(e.target.value)}
                className="w-full min-h-[40px] px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium"
                disabled={classStudents.length === 0}
              >
                <option value="">
                  {classStudents.length > 0
                    ? `-- Chọn HS (${classStudents.length}) --`
                    : '-- Chưa có DS lớp --'}
                </option>
                {classStudents.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.studentCode ? `[${st.studentCode}] ` : st.cardId ? `[#${st.cardId}] ` : ''}
                    {st.displayName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="col-span-12 sm:col-span-5 lg:col-span-4">
            <label className="block font-semibold text-slate-600 mb-1">Họ và tên thí sinh:</label>
            <input
              type="text"
              value={studentNameInput}
              onChange={(e) => setStudentNameInput(e.target.value)}
              placeholder="VD: Nguyễn Thị Phương Thảo"
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
            />
          </div>

          <div className="col-span-7 sm:col-span-6 lg:col-span-2">
            <label className="block font-semibold text-slate-600 mb-1">Số báo danh:</label>
            <input
              type="text"
              inputMode="numeric"
              value={sbdInput}
              onChange={(e) => {
                const val = e.target.value;
                setSbdInput(val);
                const hit = findStudentBySbd(val);
                if (hit) {
                  setStudentNameInput(hit.fullName);
                  if (hit.className && classes.some((c) => c.name === hit.className)) {
                    setSelectedClass(hit.className);
                  }
                }
              }}
              placeholder="6101"
              className={`w-full min-h-[40px] px-2.5 py-2 rounded-xl border font-mono font-bold ${
                sbdInput.trim() && !findStudentBySbd(sbdInput)
                  ? 'border-rose-400 bg-rose-50 text-rose-900'
                  : 'border-slate-200 bg-white'
              }`}
            />
            {sbdInput.trim() && !findStudentBySbd(sbdInput) && (
              <p className="text-[10px] font-bold text-rose-700 mt-1">
                ⚠️ SBD không có trong DS 358 HS
              </p>
            )}
          </div>

          <div className="col-span-5 sm:col-span-6 lg:col-span-2">
            <label className="block font-semibold text-slate-600 mb-1">Mã đề thi:</label>
            <select
              value={examCodeInput}
              onChange={(e) => setExamCodeInput(e.target.value)}
              className="w-full min-h-[40px] px-2 py-2 rounded-xl border border-indigo-200 bg-indigo-50/60 font-mono font-bold text-center text-indigo-900"
            >
              {template.examCodes.map((v) => (
                <option key={v.code} value={v.code}>
                  {v.code}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Live Breakdown Bar — Instant MC Total First, Essay Optional */}
        {(() => {
          const obj = getObjectiveScoreSummary(liveBreakdown);
          return (
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs pt-1">
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-300">
                <span className="text-emerald-800 block text-[11px] font-bold">Tổng Trắc nghiệm</span>
                <strong className="text-emerald-700 text-sm font-black tabular-nums">
                  {obj.objectiveScore} / {obj.objectiveMax}đ
                </strong>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block text-[11px]">Phần I (TN)</span>
                <strong className="text-slate-900 tabular-nums">
                  {liveBreakdown.part1Score} / {liveBreakdown.part1Max}đ
                </strong>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block text-[11px]">Phần II (Đ/S)</span>
                <strong className="text-slate-900 tabular-nums">
                  {liveBreakdown.part2Score} / {liveBreakdown.part2Max}đ
                </strong>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block text-[11px]">Phần III (TL ngắn)</span>
                <strong className="text-slate-900 tabular-nums">
                  {liveBreakdown.part3ShortScore} / {liveBreakdown.part3ShortMax}đ
                </strong>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200">
                <span className="text-amber-800 block text-[11px]">Tự luận (nhập sau)</span>
                <strong className="text-amber-900 tabular-nums">
                  {liveBreakdown.part3EssayScore} / {liveBreakdown.part3Max}đ
                </strong>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900 text-white">
                <span className="text-slate-300 block text-[11px]">Đúng / Sai / Trống</span>
                <strong className="text-emerald-300 tabular-nums">
                  {liveBreakdown.correctCount} / {liveBreakdown.wrongCount} / {liveBreakdown.blankCount}
                </strong>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Part I Entry */}
      {template.part1Count > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-900">
              Phần I. Trắc nghiệm 4 lựa chọn ({template.part1Count} câu) — Mã đề {examCodeInput}
            </h4>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={quickPasteAnswerStr}
                onChange={(e) => setQuickPasteAnswerStr(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleApplyQuickStudentPart1();
                  }
                }}
                placeholder="Gõ nhanh chuỗi HS tô (VD: ABCD-AB...)"
                className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 w-60"
              />
              <button
                type="button"
                onClick={handleApplyQuickStudentPart1}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                <span>Điền nhanh</span>
              </button>
            </div>
          </div>

          {(() => {
            const colLayout = getPart1ColumnLayout(template);
            const byQ = new Map(liveBreakdown.part1Results.map((r) => [r.questionNumber, r]));
            return (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-emerald-800">
                  Bố cục chia đúng {colLayout.activeCols} cột × {colLayout.rowsPerCol} câu khớp với phiếu in:
                </div>
                <div
                  className={`grid gap-2.5 ${
                    colLayout.activeCols >= 5
                      ? 'grid-cols-2 sm:grid-cols-5'
                      : colLayout.activeCols === 4
                      ? 'grid-cols-2 sm:grid-cols-4'
                      : 'grid-cols-1 sm:grid-cols-2'
                  }`}
                >
                  {colLayout.columns.map((col) => (
                    <div
                      key={`man-col-${col.colIndex}`}
                      className="space-y-2 bg-slate-50/80 border border-slate-200 rounded-xl p-2"
                    >
                      <div className="text-[11px] font-extrabold text-slate-700 text-center py-0.5 bg-white rounded-lg border border-slate-200/80">
                        Cột {col.colIndex + 1} (C{col.startQ}–{col.endQ})
                      </div>
                      {col.questionNumbers.map((qNum) => {
                        const res = byQ.get(qNum);
                        if (!res) return null;
                        const selected = part1Answers[qNum] ?? null;
                        const correctKey = activeVariant?.part1Keys?.[qNum];
                        const sem = mapGradeStatusToSemantic(res.status);
                        return (
                          <div
                            key={`man-p1-${qNum}`}
                            className={`p-2 rounded-xl border text-xs space-y-1.5 ${OMR_COLOR_TOKENS[sem].cardClass}`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-bold tabular-nums text-slate-900">Câu {qNum}</span>
                              <span className="text-[10px] font-bold text-blue-700">
                                {correctKey ? `ĐA: ${correctKey}` : 'Chưa ĐA'}
                              </span>
                            </div>
                            <div className="grid grid-cols-4 gap-1">
                              {(['A', 'B', 'C', 'D'] as OMROptionLetter[]).map((opt) => {
                                const isChosen = selected === opt;
                                return (
                                  <button
                                    key={opt}
                                    type="button"
                                    onClick={() =>
                                      setPart1Answers((prev) => ({
                                        ...prev,
                                        [qNum]: prev[qNum] === opt ? null : opt,
                                      }))
                                    }
                                    className={`py-1 rounded font-bold cursor-pointer border transition-colors ${
                                      isChosen
                                        ? sem === 'correct'
                                          ? 'bg-emerald-600 text-white border-emerald-700'
                                          : sem === 'wrong'
                                          ? 'bg-rose-600 text-white border-rose-700'
                                          : 'bg-slate-900 text-white border-slate-900'
                                        : correctKey === opt
                                        ? 'bg-blue-50 text-blue-800 border-blue-300 hover:bg-blue-100'
                                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                    }`}
                                  >
                                    {opt}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Part II True/False Entry */}
      {template.part2Count > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xs">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-900">
            Phần II. Trắc nghiệm Đúng / Sai ({template.part2Count} câu — từng ý a, b, c, d)
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {liveBreakdown.part2Results.map((blk) => {
              const qNum = blk.questionNumber;
              return (
                <div
                  key={`man-p2-${qNum}`}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">Câu {qNum}</span>
                    <span className="font-bold text-emerald-700 tabular-nums">
                      {blk.earnedPoints} / {blk.maxPoints}đ
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {(['a', 'b', 'c', 'd'] as OMRSubKey[]).map((sk) => {
                      const item = blk.items[sk];
                      const chosen = part2Answers[qNum]?.[sk] ?? null;
                      const sem = mapGradeStatusToSemantic(item.status);
                      return (
                        <div
                          key={sk}
                          className={`p-1.5 rounded-lg border text-center space-y-1 ${OMR_COLOR_TOKENS[sem].cardClass}`}
                        >
                          <div className="flex items-center justify-between px-0.5 text-[10px] font-bold">
                            <span>{sk})</span>
                            {item.correctValue && (
                              <span className="text-blue-700">ĐA:{item.correctValue}</span>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            {(['Đ', 'S'] as OMRTrueFalseValue[]).map((val) => (
                              <button
                                key={val}
                                type="button"
                                onClick={() =>
                                  setPart2Answers((prev) => ({
                                    ...prev,
                                    [qNum]: {
                                      ...(prev[qNum] || { a: null, b: null, c: null, d: null }),
                                      [sk]: prev[qNum]?.[sk] === val ? null : val,
                                    },
                                  }))
                                }
                                className={`py-1 rounded font-bold cursor-pointer border text-[11px] ${
                                  chosen === val
                                    ? 'bg-slate-900 text-white border-slate-900'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {val}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Part III Short Answer Entry */}
      {(template.part3ShortCount || 0) > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xs">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-900">
            Phần III. Trả lời ngắn ({template.part3ShortCount} câu)
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
            {(liveBreakdown.part3ShortResults || []).map((sr) => {
              const sem = mapGradeStatusToSemantic(sr.status);
              return (
                <div
                  key={`man-p3s-${sr.questionNumber}`}
                  className={`p-3 rounded-xl border space-y-1.5 ${OMR_COLOR_TOKENS[sem].cardClass}`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span>Câu {sr.questionNumber}</span>
                    <span className="text-blue-700">
                      ĐA: {sr.acceptableAnswers.join(' / ') || 'Chưa thiết lập'}
                    </span>
                  </div>
                  <input
                    type="text"
                    value={part3ShortAnswers[sr.questionNumber] ?? ''}
                    onChange={(e) =>
                      setPart3ShortAnswers((prev) => ({
                        ...prev,
                        [sr.questionNumber]: e.target.value,
                      }))
                    }
                    placeholder="Nhập câu trả lời của học sinh..."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-slate-900"
                  />
                  <div className="text-[11px] font-semibold text-slate-600 tabular-nums">
                    Điểm câu: {sr.earnedPoints} / {sr.maxPoints}đ
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Part IV Essay & Notes + Save Button */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xs text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {template.includePart3Essay && (
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Điểm phần Tự luận (Tối đa {template.part3MaxScore} điểm):
              </label>
              <input
                type="number"
                step={0.25}
                min={0}
                max={template.part3MaxScore}
                value={part3EssayScore}
                onChange={(e) =>
                  setPart3EssayScore(
                    Math.max(0, Math.min(template.part3MaxScore, Number(e.target.value) || 0))
                  )
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold tabular-nums"
              />
            </div>
          )}

          <div className={template.includePart3Essay ? '' : 'sm:col-span-2'}>
            <label className="block font-bold text-slate-700 mb-1">Nhận xét / Ghi chú bài làm:</label>
            <input
              type="text"
              value={notesInput}
              onChange={(e) => setNotesInput(e.target.value)}
              placeholder="VD: Chấm từ phiếu tô thông thường cuối đề..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-2 text-slate-600">
            <UserCheck className="w-4 h-4 text-emerald-600" />
            <span>
              Giáo viên chấm: <strong>{graderName}</strong> · Đồng bộ tự động sang bảng điểm lớp
            </span>
          </div>

          <button
            type="button"
            disabled={isSaving}
            onClick={handleSave}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold flex items-center gap-2 cursor-pointer shadow-xs"
          >
            <Save className="w-4 h-4" />
            <span>
              {isSaving
                ? 'Đang lưu...'
                : `Lưu kết quả (${liveBreakdown.totalScore}/${liveBreakdown.maxScore}đ) & Nhập HS tiếp`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
