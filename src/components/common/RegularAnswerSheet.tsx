import React, { useMemo } from 'react';
import { Exam, Question } from '../../types';
import { getCachedSchoolConfig } from '../../services/schoolSettingsService';
import {
  AI_SHEET_CONTENT_W_DXA,
  AI_SHEET_DIVIDER_TEXT,
  AI_SHEET_GRID_COL_WIDTHS,
  AI_SHEET_GUIDE_TEXT,
  AI_SHEET_INFO_COL_WIDTHS,
  AISheetHeaderOptions,
  AnswerSheetPosition,
  buildAISheetGridBlocks,
  buildAISheetHeaderLine,
  buildRegularAnswerSheetStructure,
  EssaySpaceConfig,
  RegularSheetColumns,
} from '../../utils/regularAnswerSheetUtils';

interface RegularAnswerSheetProps {
  exam: Exam;
  questions: Question[];
  examCode: string;
  schoolName?: string;
  examHeaderTitle?: string;
  fontFamily?: 'Arial' | 'Times New Roman';
  columnCount?: RegularSheetColumns;
  position?: AnswerSheetPosition;
  includeEssayArea?: boolean;
  essaySpaceConfig?: Partial<EssaySpaceConfig>;
  aiSheetHeaderOptions?: Partial<AISheetHeaderOptions>;
  compact?: boolean;
  isForPrint?: boolean;
}

/**
 * Mode A: Phiếu trả lời tích hợp vào đề thi.
 * - Khi position === 'top': hiển thị Phiếu trả lời chấm bằng AI chuẩn 18.0 cm đầu trang 1
 *   gồm 3 bảng thẳng mép: Khung Thông tin/Điểm (3 cột), Thanh Hướng dẫn (#F4F6F8), Lưới 19 cột gộp.
 * - Khi position === 'bottom': giữ bố cục phiếu tô thông thường cuối đề.
 */
export const RegularAnswerSheet: React.FC<RegularAnswerSheetProps> = ({
  exam,
  questions,
  examCode,
  schoolName,
  examHeaderTitle,
  fontFamily = 'Times New Roman',
  columnCount = 3,
  position = 'bottom',
  includeEssayArea = true,
  essaySpaceConfig,
  aiSheetHeaderOptions,
  compact = true,
  isForPrint = false,
}) => {
  const structure = useMemo(
    () =>
      buildRegularAnswerSheetStructure(
        exam,
        questions,
        examCode,
        columnCount,
        essaySpaceConfig
      ),
    [exam, questions, examCode, columnCount, essaySpaceConfig]
  );

  const fontClass = fontFamily === 'Arial' ? 'font-sans' : 'font-serif';
  const resolvedSchool = (schoolName || getCachedSchoolConfig().schoolName).toUpperCase();
  const resolvedExamSession = (examHeaderTitle || exam.title || 'BÀI KIỂM TRA ĐỊNH KỲ').toUpperCase();
  const isTopPlacement = position === 'top';
  const shouldRenderEssayHere = includeEssayArea && !isTopPlacement;

  const gridBlocks = useMemo(
    () =>
      buildAISheetGridBlocks(
        structure.part1Items.length,
        structure.part2Items.length
      ),
    [structure.part1Items.length, structure.part2Items.length]
  );

  if (structure.totalQuestionCount === 0) {
    return null;
  }

  if (isTopPlacement) {
    const mcLetters = ['A', 'B', 'C', 'D'] as const;
    const mcCircles = ['Ⓐ', 'Ⓑ', 'Ⓒ', 'Ⓓ'] as const;
    const tfHeaders = ['Ý a', 'Ý b', 'Ý c', 'Ý d'] as const;
    const p3StartNum = structure.part1Items.length + structure.part2Items.length + 1;
    const compactHeaderLine = buildAISheetHeaderLine(exam, aiSheetHeaderOptions);

    return (
      <section
        className={`mb-3 text-slate-950 ${fontClass} ${isForPrint ? 'break-inside-avoid' : ''}`}
        data-testid="regular-answer-sheet"
        data-position="top"
      >
        <div className="space-y-1.5">
          {compactHeaderLine && (
            <div
              className="text-center font-bold text-[11px] leading-tight text-slate-950 truncate"
              data-testid="ai-sheet-compact-header"
            >
              {compactHeaderLine}
            </div>
          )}

          {/* 1. Bảng Thông tin & Điểm số (1 hàng x 3 cột = 5900 + 2600 + 1700 = 10200 dxa) */}
          <table className="w-full table-fixed border-collapse border-2 border-slate-900 bg-white text-[12px] leading-snug">
            <colgroup>
              {AI_SHEET_INFO_COL_WIDTHS.map((w, idx) => (
                <col
                  key={`info-col-${idx}`}
                  style={{ width: `${(w / AI_SHEET_CONTENT_W_DXA) * 100}%` }}
                />
              ))}
            </colgroup>
            <tbody>
              <tr>
                <td className="border-r border-slate-700 px-2.5 py-1.5 align-middle">
                  <div className="truncate">
                    Họ và tên: ............................................................
                  </div>
                  <div className="mt-1 truncate">
                    Lớp: ............. &nbsp;&nbsp;SBD: ............. &nbsp;&nbsp;Mã đề:{' '}
                    <strong className="font-mono">[ {structure.examCode || '...'} ]</strong>
                  </div>
                </td>
                <td className="border-r border-slate-700 px-1.5 py-1.5 text-center align-middle font-bold text-[11px]">
                  <div>ĐIỂM THÀNH PHẦN</div>
                  <div className="mt-1">TN: ........ &nbsp;|&nbsp; TL: ........</div>
                </td>
                <td className="px-1.5 py-1.5 text-center align-top font-bold text-[11px]">
                  <div>TỔNG ĐIỂM</div>
                  <div className="h-4" />
                </td>
              </tr>
            </tbody>
          </table>

          {/* 2. Thanh Hướng dẫn bằng ký tự (#F4F6F8) */}
          <table className="w-full table-fixed border-collapse border border-slate-800 bg-[#F4F6F8] text-[11px]">
            <tbody>
              <tr>
                <td className="px-2 py-1 text-center font-medium text-slate-950">
                  {AI_SHEET_GUIDE_TEXT}
                </td>
              </tr>
            </tbody>
          </table>

          {/* 3. Lưới Trả lời gộp 19 cột (5 hàng x 19 cột) */}
          {gridBlocks.map((blk, blkIdx) => (
            <table
              key={`ai-grid-${blkIdx}`}
              className="w-full table-fixed border-collapse bg-white text-center text-[11px] leading-none"
            >
              <colgroup>
                {AI_SHEET_GRID_COL_WIDTHS.map((w, cIdx) => (
                  <col
                    key={`gcol-${cIdx}`}
                    style={{ width: `${(w / AI_SHEET_CONTENT_W_DXA) * 100}%` }}
                  />
                ))}
              </colgroup>
              <tbody>
                {/* Row 1: Header (#E8ECEF) */}
                <tr className="h-[19px]">
                  <td className="border-t-2 border-l-2 border-b border-r border-slate-900 bg-[#E8ECEF] font-bold py-0.5">
                    Câu
                  </td>
                  {blk.mcSlots.map((slot, i) => (
                    <td
                      key={`hdr-mc-${i}`}
                      className={`border-t-2 border-b border-slate-900 bg-[#E8ECEF] font-bold py-0.5 tabular-nums ${
                        i === 11 ? 'border-r-2 border-r-slate-900' : 'border-r border-r-slate-500'
                      }`}
                    >
                      {slot.questionNumber ?? ''}
                    </td>
                  ))}
                  {/* Spacer column: no top or bottom border */}
                  <td className="border-t-0 border-b-0 bg-transparent" />
                  <td className="border-t-2 border-l-2 border-b border-r border-slate-900 bg-[#E8ECEF] font-bold py-0.5">
                    Câu
                  </td>
                  {tfHeaders.map((hdr, i) => (
                    <td
                      key={`hdr-tf-${i}`}
                      className={`border-t-2 border-b border-slate-900 bg-[#E8ECEF] font-bold py-0.5 ${
                        i === 3 ? 'border-r-2 border-r-slate-900' : 'border-r border-r-slate-500'
                      }`}
                    >
                      {hdr}
                    </td>
                  ))}
                </tr>

                {/* Rows 2-5: Data */}
                {mcLetters.map((letter, rIdx) => {
                  const tfSlot = blk.tfSlots[rIdx];
                  const isLast = rIdx === 3;
                  const bottomCls = isLast
                    ? 'border-b-2 border-b-slate-900'
                    : 'border-b border-b-slate-400';

                  return (
                    <tr key={`row-${letter}`} className="h-[19px]">
                      <td
                        className={`border-l-2 border-l-slate-900 border-r border-r-slate-600 ${bottomCls} bg-[#F5F7F9] font-bold py-0.5`}
                      >
                        {letter}
                      </td>
                      {blk.mcSlots.map((slot, cIdx) => (
                        <td
                          key={`mc-${letter}-${cIdx}`}
                          className={`${bottomCls} ${
                            cIdx === 11
                              ? 'border-r-2 border-r-slate-900'
                              : 'border-r border-r-slate-400'
                          } py-0.5 text-[12px]`}
                        >
                          {slot.questionNumber ? mcCircles[rIdx] : ''}
                        </td>
                      ))}
                      {/* Spacer column */}
                      <td className="border-t-0 border-b-0 bg-transparent" />
                      <td
                        className={`border-l-2 border-l-slate-900 border-r border-r-slate-600 ${bottomCls} bg-[#F5F7F9] font-bold py-0.5 text-[10.5px] whitespace-nowrap`}
                      >
                        {tfSlot?.questionNumber ? `Câu ${tfSlot.questionNumber}` : ''}
                      </td>
                      {tfHeaders.map((_, tIdx) => (
                        <td
                          key={`tf-${rIdx}-${tIdx}`}
                          className={`${bottomCls} ${
                            tIdx === 3
                              ? 'border-r-2 border-r-slate-900'
                              : 'border-r border-r-slate-400'
                          } py-0.5 text-[10.5px] whitespace-nowrap`}
                        >
                          {tfSlot?.questionNumber ? 'Ⓓ  Ⓢ' : ''}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ))}

          {/* Optional Part III Short Answer strip if exam contains fill_blank */}
          {structure.part3ShortItems.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 border border-slate-800 divide-x divide-y divide-slate-400 text-[11px]">
              {structure.part3ShortItems.map((item, idx) => (
                <div key={`ai-short-${item.questionId}`} className="px-2 py-1 font-bold">
                  Câu {p3StartNum + idx}: ........................
                </div>
              ))}
            </div>
          )}

          {/* Centered Bold Divider */}
          <div className="pt-2 pb-1 text-center font-bold text-[11px] tracking-tight text-slate-950 overflow-hidden whitespace-nowrap">
            {AI_SHEET_DIVIDER_TEXT}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      className="mt-5 pt-4 border-t-2 border-dashed border-slate-700 text-slate-950 font-sans"
      data-testid="regular-answer-sheet"
      data-position={position}
    >
      <div className={`border-2 border-slate-900 bg-white ${fontClass}`}>
        {/* Top Metadata Banner: School, Exam Name, Subject, Duration, Mã đề, ID đề */}
        <div className="border-b border-slate-900 bg-slate-100 px-3 py-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-0.5">
              <div className="text-[10px] font-bold uppercase tracking-wide text-slate-700">
                {resolvedSchool}
              </div>
              <h4 className="text-xs font-black uppercase tracking-wide text-slate-950">
                PHIẾU TRẢ LỜI TRẮC NGHIỆM (DẠNG THÔNG THƯỜNG)
              </h4>
              <p className="text-[10.5px] font-semibold text-slate-700">
                Kỳ thi: {resolvedExamSession} · Môn: {exam.subjectName || 'Chung'} (Khối {exam.grade}) · Thời gian:{' '}
                <strong>{exam.durationMinutes || 45} phút</strong>
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs shrink-0">
              <div className="border border-slate-900 bg-white px-2.5 py-0.5 font-mono font-black text-slate-950 text-center">
                MÃ ĐỀ: {structure.examCode}
              </div>
              <div className="border border-slate-900 bg-white px-2.5 py-0.5 text-[11px] font-bold">
                ĐIỂM: ............
              </div>
            </div>
          </div>
        </div>

        {/* Student Information Fields: Họ tên, Lớp, SBD, ID Đề */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 border-b border-slate-400 px-3 py-1.5 text-[11px] bg-white">
          <div className="col-span-2 sm:col-span-2">
            Họ và tên học sinh: .........................................................
          </div>
          <div>Lớp: .........................</div>
          <div className="flex items-center justify-between gap-1">
            <span>SBD: .................</span>
            <span className="text-[9px] font-mono text-slate-500">
              ID:{exam.id.slice(-6).toUpperCase()}
            </span>
          </div>
        </div>

        <div className="px-3 py-2.5 space-y-3">
          <p className="text-[10px] italic text-slate-600">
            Hướng dẫn: Học sinh tô kín hoặc đánh dấu rõ vào ô tương ứng với đáp án chọn.
          </p>

          {/* PART I: A/B/C/D IN 2 OR 3 COMPACT COLUMNS */}
          {structure.part1Items.length > 0 && (
            <div className="space-y-1.5 break-inside-avoid">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-900">
                <span>
                  1. Trắc nghiệm một lựa chọn ({structure.part1Items.length} câu — tô hoặc khoanh A, B, C, D)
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
                    className="w-full border-collapse border border-slate-500 text-[11px]"
                  >
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-500 text-slate-800">
                        <th className="py-0.5 px-1.5 text-center font-bold w-11 border-r border-slate-400">
                          Câu
                        </th>
                        <th className="py-0.5 px-1 text-center font-bold">A</th>
                        <th className="py-0.5 px-1 text-center font-bold">B</th>
                        <th className="py-0.5 px-1 text-center font-bold">C</th>
                        <th className="py-0.5 px-1 text-center font-bold">D</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-300">
                      {colItems.map((item) => (
                        <tr key={`reg-p1-q-${item.questionNumber}`}>
                          <td className="py-1 px-1.5 font-bold text-center tabular-nums border-r border-slate-400 bg-slate-50/70">
                            {item.questionNumber}
                          </td>
                          {(['A', 'B', 'C', 'D'] as const).map((letter) => (
                            <td key={letter} className="py-1 px-0.5 text-center">
                              <span
                                className={`inline-flex items-center justify-center rounded-full border border-slate-800 font-bold leading-none ${
                                  compact ? 'w-[18px] h-[18px] text-[10px]' : 'w-5 h-5 text-[11px]'
                                }`}
                              >
                                {letter}
                              </span>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ))}
              </div>
            </div>
          )}

          {/* PART II: SEPARATE TRUE / FALSE TABLE BY ITEM a, b, c, d WITH AMPLE SPACING */}
          {structure.part2Items.length > 0 && (
            <div className="space-y-1.5 break-inside-avoid">
              <div className="text-[11px] font-bold uppercase text-slate-900">
                2. Trắc nghiệm Đúng / Sai ({structure.part2Items.length} câu — mỗi ý a, b, c, d tô chọn Đúng hoặc Sai)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {structure.part2Items.map((item) => (
                  <table
                    key={`reg-p2-q-${item.questionNumber}`}
                    className="w-full border-collapse border border-slate-500 text-[11px]"
                  >
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-500 text-slate-900">
                        <th className="py-0.5 px-2 text-left font-black border-r border-slate-400 w-20">
                          Câu {item.questionNumber}
                        </th>
                        <th className="py-0.5 px-2 text-center font-bold border-r border-slate-300">
                          Đúng
                        </th>
                        <th className="py-0.5 px-2 text-center font-bold">
                          Sai
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-300">
                      {item.subKeys.map((sk) => (
                        <tr key={sk}>
                          <td className="py-1 px-2 font-bold border-r border-slate-400 bg-slate-50/70">
                            Ý {sk})
                          </td>
                          <td className="py-1 px-3 text-center border-r border-slate-300">
                            <span className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-full border border-slate-800 text-[9.5px] font-bold">
                              Đ
                            </span>
                          </td>
                          <td className="py-1 px-3 text-center">
                            <span className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-full border border-slate-800 text-[9.5px] font-bold">
                              S
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ))}
              </div>
            </div>
          )}

          {/* PART III: SHORT ANSWER BOXES (WHEN PRESENT) */}
          {structure.part3ShortItems.length > 0 && (
            <div className="space-y-1.5 break-inside-avoid">
              <div className="text-[11px] font-bold uppercase text-slate-900">
                3. Trả lời ngắn ({structure.part3ShortItems.length} câu — ghi kết quả vào ô)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {structure.part3ShortItems.map((item) => (
                  <div
                    key={`reg-p3s-q-${item.questionNumber}`}
                    className="border border-slate-500 px-2 py-1.5 flex items-center justify-between gap-2 text-[11px]"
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

          {/* OPTIONAL TRAILING ESSAY AREA WHEN PLACED AT BOTTOM */}
          {shouldRenderEssayHere && structure.part4EssayItems.length > 0 && (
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
                    {Array.from({ length: item.writingLines }).map((_, lineIdx) => (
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

