import React, { useMemo } from 'react';
import { Exam, Question } from '../../types';
import {
  buildRegularAnswerSheetStructure,
  RegularSheetColumns,
} from '../../utils/regularAnswerSheetUtils';

interface RegularAnswerSheetProps {
  exam: Exam;
  questions: Question[];
  examCode: string;
  fontFamily?: 'Arial' | 'Times New Roman';
  columnCount?: RegularSheetColumns;
  includeEssayArea?: boolean;
  compact?: boolean;
  isForPrint?: boolean;
}

/**
 * Mode A: Phiếu tô đáp án thông thường (Paper-saving, integrated into exam end).
 * - Synchronized 1:1 with Exam & Question[] via buildRegularAnswerSheetStructure.
 * - Supports A/B/C/D (2-3 columns), True/False (a,b,c,d), Short Answer, and Essay space.
 * - Intentionally omits OMR corner fiducials and SBD bubble matrices.
 */
export const RegularAnswerSheet: React.FC<RegularAnswerSheetProps> = ({
  exam,
  questions,
  examCode,
  fontFamily = 'Arial',
  columnCount = 3,
  includeEssayArea = true,
  compact = true,
  isForPrint = false,
}) => {
  const structure = useMemo(
    () => buildRegularAnswerSheetStructure(exam, questions, examCode, columnCount),
    [exam, questions, examCode, columnCount]
  );

  const fontClass = fontFamily === 'Times New Roman' ? 'font-serif' : 'font-sans';

  if (structure.totalQuestionCount === 0) {
    return null;
  }

  return (
    <section
      className={`mt-5 border-t-2 border-dashed border-slate-700 pt-4 text-slate-950 ${fontClass} ${
        isForPrint ? 'break-inside-avoid-page' : ''
      }`}
      data-testid="regular-answer-sheet"
    >
      {/* Compact Header & Student Info Strip */}
      <div className="border border-slate-900 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900 bg-slate-100 px-3 py-1.5">
          <div>
            <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-950">
              PHIẾU TRẢ LỜI (DẠNG THÔNG THƯỜNG)
            </h4>
            <p className="text-[10px] text-slate-600">
              Tô kín hoặc khoanh tròn rõ phương án chọn · Môn: {exam.subjectName} · Khối {exam.grade}
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <div className="border border-slate-900 bg-white px-2.5 py-0.5 font-mono font-black text-slate-950">
              MÃ ĐỀ: {structure.examCode}
            </div>
            <div className="border border-slate-900 bg-white px-2.5 py-0.5 text-[11px] font-bold">
              ĐIỂM: .................
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 border-b border-slate-300 px-3 py-1.5 text-[11px]">
          <div>Họ và tên: ....................................................</div>
          <div>Lớp: ..........................</div>
          <div>SBD / STT: ..........................</div>
        </div>

        <div className="p-3 space-y-3.5">
          {/* PART I: A/B/C/D IN 2 OR 3 COMPACT COLUMNS */}
          {structure.part1Items.length > 0 && (
            <div className="space-y-1.5 break-inside-avoid">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-900">
                <span>
                  Phần I. Trắc nghiệm ({structure.part1Items.length} câu — chọn A, B, C hoặc D)
                </span>
              </div>
              <div
                className={`grid gap-2.5 ${
                  structure.part1Columns.length === 1
                    ? 'grid-cols-1 max-w-xs'
                    : structure.part1Columns.length === 2
                    ? 'grid-cols-2'
                    : 'grid-cols-2 sm:grid-cols-3'
                }`}
              >
                {structure.part1Columns.map((colItems, colIdx) => (
                  <table
                    key={`reg-p1-col-${colIdx}`}
                    className="w-full border-collapse border border-slate-400 text-[11px]"
                  >
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-400 text-slate-700">
                        <th className="py-0.5 px-1.5 text-left font-bold w-12 border-r border-slate-300">
                          Câu
                        </th>
                        <th className="py-0.5 px-1 text-center font-bold">Phương án tô</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {colItems.map((item) => (
                        <tr key={`reg-p1-q-${item.questionNumber}`}>
                          <td className="py-1 px-1.5 font-bold tabular-nums border-r border-slate-300 bg-slate-50/70">
                            {item.questionNumber}
                          </td>
                          <td className="py-1 px-1.5">
                            <div className="flex items-center justify-around gap-1">
                              {(['A', 'B', 'C', 'D'] as const).map((letter) => (
                                <span
                                  key={letter}
                                  className={`inline-flex items-center justify-center rounded-full border border-slate-700 font-bold leading-none ${
                                    compact ? 'w-[18px] h-[18px] text-[10px]' : 'w-5 h-5 text-[11px]'
                                  }`}
                                >
                                  {letter}
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ))}
              </div>
            </div>
          )}

          {/* PART II: TRUE / FALSE BY ITEM a, b, c, d */}
          {structure.part2Items.length > 0 && (
            <div className="space-y-1.5 break-inside-avoid">
              <div className="text-[11px] font-bold uppercase text-slate-900">
                Phần II. Trắc nghiệm Đúng / Sai ({structure.part2Items.length} câu — mỗi ý a, b, c, d chọn Đ hoặc S)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {structure.part2Items.map((item) => (
                  <div
                    key={`reg-p2-q-${item.questionNumber}`}
                    className="border border-slate-400 px-2 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="font-bold tabular-nums shrink-0 w-12">
                      Câu {item.questionNumber}
                    </span>
                    <div className="grid grid-cols-4 gap-1.5 flex-1">
                      {item.subKeys.map((sk) => (
                        <div
                          key={sk}
                          className="flex items-center justify-center gap-0.5 border-l border-slate-200 first:border-l-0 pl-1"
                        >
                          <span className="font-bold mr-0.5">{sk})</span>
                          <span className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-slate-700 text-[9px] font-bold">
                            Đ
                          </span>
                          <span className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-slate-700 text-[9px] font-bold">
                            S
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* PART III: SHORT ANSWER BOXES */}
          {structure.part3ShortItems.length > 0 && (
            <div className="space-y-1.5 break-inside-avoid">
              <div className="text-[11px] font-bold uppercase text-slate-900">
                Phần III. Trả lời ngắn ({structure.part3ShortItems.length} câu — ghi kết quả vào ô)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {structure.part3ShortItems.map((item) => (
                  <div
                    key={`reg-p3s-q-${item.questionNumber}`}
                    className="border border-slate-400 px-2 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="font-bold tabular-nums shrink-0">
                      Câu {item.questionNumber}:
                    </span>
                    <div className="h-5 flex-1 border-b border-dotted border-slate-600" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* PART IV / III: ESSAY RESPONSE AREA */}
          {includeEssayArea && structure.part4EssayItems.length > 0 && (
            <div className="space-y-2 break-inside-avoid">
              <div className="text-[11px] font-bold uppercase text-slate-900">
                {structure.essaySectionLabel}. Vùng làm bài Tự luận ({structure.part4EssayItems.length} câu)
              </div>
              <div className="space-y-2">
                {structure.part4EssayItems.map((item) => (
                  <div
                    key={`reg-p4-q-${item.questionNumber}`}
                    className="border border-slate-400 p-2 space-y-2"
                  >
                    <div className="flex items-center justify-between text-[10px] font-bold text-slate-700">
                      <span>Bài làm Câu {item.questionNumber} ({item.points} điểm):</span>
                      <span>Điểm chấm: ............</span>
                    </div>
                    {Array.from({ length: compact ? 4 : 6 }).map((_, lineIdx) => (
                      <div
                        key={lineIdx}
                        className="h-4 border-b border-dotted border-slate-400 w-full"
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Compact Teacher Summary Footer */}
          <div className="pt-1 border-t border-slate-300 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-700">
            <span>
              Điểm thành phần: P.I: ....... {structure.part2Items.length > 0 ? '| P.II: .......' : ''}{' '}
              {structure.part3ShortItems.length > 0 ? '| TL ngắn: .......' : ''}{' '}
              {structure.part4EssayItems.length > 0 ? '| Tự luận: .......' : ''}
            </span>
            <span className="font-semibold">Chữ ký GK: ..........................</span>
          </div>
        </div>
      </div>
    </section>
  );
};
