import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { jsPDF } from 'jspdf';
import { Exam, Question } from '../types';
import { OMRTemplateConfig, OMRTemplatePresetId } from '../types/omr';
import { createDefaultOMRTemplate, buildVariantKeyFromExam } from './omrSheetSpec';
import { createTemplateFromLibraryPreset } from './omrTemplateLibrary';
import { OMRSheetSvg } from '../components/omr/OMRSheetSvg';
import {
  exportOMRSheetToDocx,
  renderSvgMarkupToPngDataUrl,
} from './omrSheetExportUtils';
import {
  buildMultiCodeBundleWordBlob,
  exportExamToWord,
} from './docxExportUtils';
import { latexToUnicodeMath, stripCommentsAndHtml } from './mathConverter';
import {
  getCachedSchoolConfig,
  getDefaultPointsForQuestionType,
} from '../services/schoolSettingsService';
import {
  AnswerSheetAttachmentMode,
  buildRegularAnswerSheetStructure,
  RegularSheetColumns,
  resolveOrderedExamQuestionsByCode,
} from './regularAnswerSheetUtils';

export type ExamBundleMode =
  | 'exam'
  | 'omr_only'
  | 'exam_with_omr'
  | 'bundle_codes'
  | 'answers';

function sanitizeSlug(text: string): string {
  return (text || 'De_thi_EduTest')
    .replace(/[^a-zA-Z0-9à-ỹÀ-Ỹ\s-_]/g, '')
    .trim()
    .replace(/\s+/g, '_');
}

export function deterministicShuffleQuestions(list: Question[], seedNum: number): Question[] {
  if (list.length <= 1) return [...list];
  const copy = [...list];
  let m = copy.length;
  let s = seedNum;
  while (m) {
    s = (s * 9301 + 49297) % 233280;
    const i = Math.floor((s / 233280) * m--);
    const tmp = copy[m];
    copy[m] = copy[i];
    copy[i] = tmp;
  }
  return copy;
}

export function getQuestionsForExamCode(
  exam: Exam,
  questions: Question[],
  code: string
): { p1: Question[]; p2: Question[]; p3: Question[]; p4: Question[] } {
  return resolveOrderedExamQuestionsByCode(exam, questions, code);
}

/**
 * Builds an OMR template tailored either directly to the exam (auto-hiding unused sections)
 * or from a selected 2026 Library Preset (e.g. Official 2026 THPT Reference CV 1257).
 */
export function buildExamPrintOMRTemplate(
  exam: Exam,
  questions: Question[],
  options: {
    presetId?: 'auto' | OMRTemplatePresetId;
    schoolName?: string;
    paperSize?: 'A4' | 'A5';
    fontFamily?: 'Arial' | 'Times New Roman';
    codes?: string[];
  } = {}
): OMRTemplateConfig {
  const schoolCfg = getCachedSchoolConfig();
  const fontFamily = options.fontFamily || schoolCfg.defaultFontFamily || 'Arial';
  const schoolUpper = (options.schoolName || schoolCfg.schoolName).toUpperCase();

  if (options.presetId && options.presetId !== 'auto' && options.presetId !== 'custom') {
    const base = createTemplateFromLibraryPreset(options.presetId);
    const codeList =
      options.codes && options.codes.length > 0
        ? options.codes
        : [exam.examCode || '101', '102', '103', '104'].filter((v, i, a) => a.indexOf(v) === i);

    return {
      ...base,
      linkedExamId: exam.id,
      fontFamily,
      schoolName: schoolUpper,
      subjectName: exam.subjectName || base.subjectName,
      grade: exam.grade || base.grade,
      title: exam.title || base.title,
      examCodes: codeList.map((c) => buildVariantKeyFromExam(exam, questions, c)),
      sheetLayout: {
        ...(base.sheetLayout || {}),
        paperSize: base.isOfficialReference ? 'A4' : options.paperSize || base.sheetLayout?.paperSize || 'A4',
      },
    };
  }

  const autoTpl = createDefaultOMRTemplate(exam, questions);
  return {
    ...autoTpl,
    schoolName: schoolUpper,
    fontFamily,
    title: exam.title || autoTpl.title,
    sheetLayout: {
      ...(autoTpl.sheetLayout || {}),
      paperSize: options.paperSize || autoTpl.sheetLayout?.paperSize || 'A4',
    },
  };
}

interface TextPageRenderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  y: number;
}

const PDF_W = 1240; // ~150 DPI A4
const PDF_H = 1754;
const MARGIN_L = 88;
const MARGIN_R = 80;
const CONTENT_W = PDF_W - MARGIN_L - MARGIN_R;
const BOTTOM_Y = PDF_H - 86;

function createBlankPage(): TextPageRenderer {
  const canvas = document.createElement('canvas');
  canvas.width = PDF_W;
  canvas.height = PDF_H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PDF_W, PDF_H);
  return { canvas, ctx, y: 76 };
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = String(text || '').split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

function renderExamPagesToDataUrls(params: {
  exam: Exam;
  questions: Question[];
  code: string;
  schoolName: string;
  departmentName: string;
  examHeaderTitle: string;
  fontFamily: 'Arial' | 'Times New Roman';
  includeRegularSheet?: boolean;
  regularSheetCols?: RegularSheetColumns;
  includeEssayOnRegularSheet?: boolean;
}): string[] {
  const {
    exam,
    questions,
    code,
    schoolName,
    departmentName,
    examHeaderTitle,
    fontFamily,
    includeRegularSheet = false,
    regularSheetCols = 3,
    includeEssayOnRegularSheet = true,
  } = params;
  const { p1, p2, p3, p4 } = getQuestionsForExamCode(exam, questions, code);
  const pages: TextPageRenderer[] = [createBlankPage()];
  let pg = pages[0];
  const fontCss =
    fontFamily === 'Times New Roman'
      ? '"Times New Roman", Times, serif'
      : 'Arial, Helvetica, sans-serif';

  const ensureSpace = (neededH: number) => {
    if (pg.y + neededH > BOTTOM_Y) {
      pg = createBlankPage();
      pages.push(pg);
    }
  };

  const drawWrapped = (
    text: string,
    opts: {
      size?: number;
      bold?: boolean;
      italic?: boolean;
      color?: string;
      indent?: number;
      lineGap?: number;
    } = {}
  ) => {
    const size = opts.size ?? 22;
    const indent = opts.indent ?? 0;
    const lineGap = opts.lineGap ?? Math.round(size * 1.42);
    const weight = opts.bold ? '700' : '400';
    const style = opts.italic ? 'italic' : 'normal';
    pg.ctx.font = `${style} ${weight} ${size}px ${fontCss}`;
    pg.ctx.fillStyle = opts.color ?? '#0f172a';
    pg.ctx.textAlign = 'left';

    const lines = wrapTextLines(pg.ctx, text, CONTENT_W - indent);
    for (const line of lines) {
      ensureSpace(lineGap + 4);
      pg.ctx.font = `${style} ${weight} ${size}px ${fontCss}`;
      pg.ctx.fillStyle = opts.color ?? '#0f172a';
      pg.ctx.fillText(line, MARGIN_L + indent, pg.y);
      pg.y += lineGap;
    }
  };

  // Header
  const halfW = CONTENT_W / 2;
  pg.ctx.textAlign = 'center';
  pg.ctx.fillStyle = '#0f172a';
  pg.ctx.font = `700 20px ${fontCss}`;
  pg.ctx.fillText(departmentName.toUpperCase(), MARGIN_L + halfW * 0.5, pg.y);
  pg.ctx.fillText(examHeaderTitle.toUpperCase(), MARGIN_L + halfW * 1.5, pg.y);
  pg.y += 28;

  pg.ctx.font = `700 21px ${fontCss}`;
  pg.ctx.fillText(schoolName.toUpperCase(), MARGIN_L + halfW * 0.5, pg.y);
  pg.ctx.fillText(
    `MÔN: ${(exam.subjectName || 'CHUNG').toUpperCase()} – KHỐI ${exam.grade || '10'}`,
    MARGIN_L + halfW * 1.5,
    pg.y
  );
  pg.y += 26;

  pg.ctx.font = `italic 19px ${fontCss}`;
  pg.ctx.fillText(`Mã đề thi: ${code}`, MARGIN_L + halfW * 0.5, pg.y);
  pg.ctx.fillText(
    `Thời gian làm bài: ${exam.durationMinutes || 45} phút (không kể phát đề)`,
    MARGIN_L + halfW * 1.5,
    pg.y
  );
  pg.y += 18;

  pg.ctx.strokeStyle = '#0f172a';
  pg.ctx.lineWidth = 2.5;
  pg.ctx.beginPath();
  pg.ctx.moveTo(MARGIN_L, pg.y);
  pg.ctx.lineTo(PDF_W - MARGIN_R, pg.y);
  pg.ctx.stroke();
  pg.y += 28;

  // Student info box
  pg.ctx.strokeStyle = '#94a3b8';
  pg.ctx.lineWidth = 1.5;
  pg.ctx.strokeRect(MARGIN_L, pg.y, CONTENT_W, 56);
  pg.ctx.textAlign = 'left';
  pg.ctx.font = `400 20px ${fontCss}`;
  pg.ctx.fillStyle = '#1e293b';
  pg.ctx.fillText(
    'Họ và tên thí sinh: ....................................................   Lớp: ..............   SBD: ................',
    MARGIN_L + 16,
    pg.y + 35
  );
  pg.y += 82;

  // Title
  pg.ctx.textAlign = 'center';
  pg.ctx.font = `700 26px ${fontCss}`;
  pg.ctx.fillStyle = '#0f172a';
  pg.ctx.fillText(exam.title.toUpperCase(), PDF_W / 2, pg.y);
  pg.y += 38;
  pg.ctx.textAlign = 'left';

  const drawSectionBanner = (title: string) => {
    ensureSpace(56);
    pg.ctx.fillStyle = '#f1f5f9';
    pg.ctx.fillRect(MARGIN_L, pg.y - 22, CONTENT_W, 34);
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.fillRect(MARGIN_L, pg.y - 22, 5, 34);
    pg.ctx.font = `700 21px ${fontCss}`;
    pg.ctx.fillText(title, MARGIN_L + 14, pg.y + 2);
    pg.y += 28;
  };

  if (p1.length > 0) {
    drawSectionBanner(`PHẦN I. Trắc nghiệm nhiều phương án lựa chọn (Câu 1 – Câu ${p1.length})`);
    p1.forEach((q, idx) => {
      ensureSpace(72);
      drawWrapped(`Câu ${idx + 1}: ${latexToUnicodeMath(q.prompt)}`, {
        size: 21,
        bold: true,
        lineGap: 29,
      });
      if (q.options) {
        (['A', 'B', 'C', 'D'] as const).forEach((k) => {
          drawWrapped(`${k}. ${latexToUnicodeMath(q.options?.[k] || '')}`, {
            size: 20,
            indent: 24,
            lineGap: 27,
          });
        });
      }
      pg.y += 8;
    });
  }

  if (p2.length > 0) {
    drawSectionBanner(`PHẦN II. Câu trắc nghiệm đúng / sai (Câu 1 – Câu ${p2.length})`);
    p2.forEach((q, idx) => {
      ensureSpace(84);
      drawWrapped(`Câu ${idx + 1}: ${latexToUnicodeMath(q.prompt)}`, {
        size: 21,
        bold: true,
        lineGap: 29,
      });
      (q.subQuestions || []).forEach((sub) => {
        drawWrapped(`${sub.key}) ${latexToUnicodeMath(sub.text)}`, {
          size: 20,
          indent: 24,
          lineGap: 27,
        });
      });
      pg.y += 8;
    });
  }

  if (p3.length > 0) {
    drawSectionBanner(`PHẦN III. Câu trả lời ngắn (Câu 1 – Câu ${p3.length})`);
    p3.forEach((q, idx) => {
      ensureSpace(64);
      drawWrapped(`Câu ${idx + 1}: ${latexToUnicodeMath(q.prompt)}`, {
        size: 21,
        bold: true,
        lineGap: 29,
      });
      drawWrapped('Trả lời (ghi và tô vào phiếu OMR): ........................................', {
        size: 19,
        italic: true,
        indent: 24,
        color: '#475569',
      });
      pg.y += 8;
    });
  }

  if (p4.length > 0) {
    const essayLabel = p3.length > 0 ? 'PHẦN IV' : 'PHẦN III';
    drawSectionBanner(`${essayLabel}. Tự luận`);
    p4.forEach((q, idx) => {
      ensureSpace(72);
      const pts = q.points ?? getDefaultPointsForQuestionType('essay');
      drawWrapped(`Câu ${idx + 1} (${pts} điểm): ${latexToUnicodeMath(q.prompt)}`, {
        size: 21,
        bold: true,
        lineGap: 29,
      });
      pg.y += 10;
    });
  }

  ensureSpace(44);
  pg.ctx.textAlign = 'center';
  pg.ctx.font = `700 20px ${fontCss}`;
  pg.ctx.fillStyle = '#475569';
  pg.ctx.fillText(`---------- HẾT (Mã đề ${code}) ----------`, PDF_W / 2, pg.y + 18);
  pg.y += 42;
  pg.ctx.textAlign = 'left';

  // Mode A: Integrated compact Regular Answer Sheet (no OMR corner fiducials)
  if (includeRegularSheet) {
    const structure = buildRegularAnswerSheetStructure(
      exam,
      questions,
      code,
      regularSheetCols
    );
    if (structure.totalQuestionCount > 0) {
      ensureSpace(190);
      // Dashed separator
      pg.ctx.save();
      pg.ctx.setLineDash([8, 6]);
      pg.ctx.strokeStyle = '#334155';
      pg.ctx.lineWidth = 1.5;
      pg.ctx.beginPath();
      pg.ctx.moveTo(MARGIN_L, pg.y);
      pg.ctx.lineTo(PDF_W - MARGIN_R, pg.y);
      pg.ctx.stroke();
      pg.ctx.restore();
      pg.y += 18;

      // Header Banner + Student Strip
      pg.ctx.fillStyle = '#f1f5f9';
      pg.ctx.fillRect(MARGIN_L, pg.y, CONTENT_W, 44);
      pg.ctx.strokeStyle = '#0f172a';
      pg.ctx.lineWidth = 1.8;
      pg.ctx.strokeRect(MARGIN_L, pg.y, CONTENT_W, 82);
      pg.ctx.beginPath();
      pg.ctx.moveTo(MARGIN_L, pg.y + 44);
      pg.ctx.lineTo(PDF_W - MARGIN_R, pg.y + 44);
      pg.ctx.stroke();

      pg.ctx.fillStyle = '#0f172a';
      pg.ctx.font = `700 19px ${fontCss}`;
      pg.ctx.fillText(
        `PHIẾU TRẢ LỜI (DẠNG THÔNG THƯỜNG)  ·  MÃ ĐỀ: ${structure.examCode}`,
        MARGIN_L + 12,
        pg.y + 28
      );
      pg.ctx.textAlign = 'right';
      pg.ctx.font = `700 17px ${fontCss}`;
      pg.ctx.fillText('ĐIỂM: ................', PDF_W - MARGIN_R - 12, pg.y + 28);
      pg.ctx.textAlign = 'left';

      pg.ctx.font = `400 17px ${fontCss}`;
      pg.ctx.fillStyle = '#1e293b';
      pg.ctx.fillText(
        'Họ và tên: ..................................................   Lớp: ................   SBD/STT: ................',
        MARGIN_L + 12,
        pg.y + 68
      );
      pg.y += 100;

      // Part I: 2-3 compact columns with A B C D circles
      if (structure.part1Items.length > 0) {
        ensureSpace(72);
        pg.ctx.font = `700 18px ${fontCss}`;
        pg.ctx.fillStyle = '#0f172a';
        pg.ctx.fillText(
          `Phần I. Trắc nghiệm (${structure.part1Items.length} câu — tô hoặc khoanh A, B, C, D)`,
          MARGIN_L,
          pg.y
        );
        pg.y += 12;

        const colGroups = structure.part1Columns;
        const effectiveCols = Math.max(1, colGroups.length);
        const colGap = 14;
        const colW = (CONTENT_W - colGap * (effectiveCols - 1)) / effectiveCols;
        const rowH = 30;
        const maxRows = Math.max(...colGroups.map((g) => g.length));

        for (let r = 0; r < maxRows; r++) {
          ensureSpace(rowH + 6);
          colGroups.forEach((group, cIdx) => {
            const item = group[r];
            if (!item) return;
            const boxX = MARGIN_L + cIdx * (colW + colGap);
            pg.ctx.strokeStyle = '#94a3b8';
            pg.ctx.lineWidth = 1;
            pg.ctx.strokeRect(boxX, pg.y, colW, rowH);

            pg.ctx.fillStyle = '#0f172a';
            pg.ctx.font = `700 15px ${fontCss}`;
            pg.ctx.textAlign = 'left';
            pg.ctx.fillText(`C.${item.questionNumber}`, boxX + 8, pg.y + 20);

            const circleAreaStart = boxX + 64;
            const circleAreaW = colW - 72;
            const stepX = circleAreaW / 4;
            (['A', 'B', 'C', 'D'] as const).forEach((letter, lIdx) => {
              const cx = circleAreaStart + stepX * (lIdx + 0.5);
              const cy = pg.y + rowH / 2;
              pg.ctx.strokeStyle = '#334155';
              pg.ctx.lineWidth = 1.2;
              pg.ctx.beginPath();
              pg.ctx.arc(cx, cy, 9.5, 0, Math.PI * 2);
              pg.ctx.stroke();
              pg.ctx.textAlign = 'center';
              pg.ctx.font = `700 12px ${fontCss}`;
              pg.ctx.fillStyle = '#0f172a';
              pg.ctx.fillText(letter, cx, cy + 4);
            });
            pg.ctx.textAlign = 'left';
          });
          pg.y += rowH;
        }
        pg.y += 18;
      }

      // Part II: True / False 2-col cards
      if (structure.part2Items.length > 0) {
        ensureSpace(72);
        pg.ctx.font = `700 18px ${fontCss}`;
        pg.ctx.fillStyle = '#0f172a';
        pg.ctx.fillText(
          `Phần II. Đúng / Sai (${structure.part2Items.length} câu — mỗi ý a, b, c, d chọn Đ hoặc S)`,
          MARGIN_L,
          pg.y
        );
        pg.y += 12;

        const pairGap = 14;
        const cardW = (CONTENT_W - pairGap) / 2;
        const cardH = 38;
        for (let i = 0; i < structure.part2Items.length; i += 2) {
          ensureSpace(cardH + 8);
          [structure.part2Items[i], structure.part2Items[i + 1]].forEach((item, subIdx) => {
            if (!item) return;
            const cxStart = MARGIN_L + subIdx * (cardW + pairGap);
            pg.ctx.strokeStyle = '#64748b';
            pg.ctx.lineWidth = 1;
            pg.ctx.strokeRect(cxStart, pg.y, cardW, cardH);

            pg.ctx.fillStyle = '#0f172a';
            pg.ctx.font = `700 15px ${fontCss}`;
            pg.ctx.fillText(`Câu ${item.questionNumber}:`, cxStart + 8, pg.y + 24);

            const slotStart = cxStart + 76;
            const slotW = (cardW - 84) / 4;
            item.subKeys.forEach((sk, sIdx) => {
              const sx = slotStart + sIdx * slotW;
              pg.ctx.font = `700 13px ${fontCss}`;
              pg.ctx.fillStyle = '#0f172a';
              pg.ctx.fillText(`${sk})`, sx, pg.y + 24);
              ['Đ', 'S'].forEach((ds, dIdx) => {
                const bx = sx + 28 + dIdx * 24;
                const by = pg.y + 19;
                pg.ctx.strokeStyle = '#334155';
                pg.ctx.beginPath();
                pg.ctx.arc(bx, by, 8.5, 0, Math.PI * 2);
                pg.ctx.stroke();
                pg.ctx.textAlign = 'center';
                pg.ctx.font = `700 11px ${fontCss}`;
                pg.ctx.fillText(ds, bx, by + 4);
                pg.ctx.textAlign = 'left';
              });
            });
          });
          pg.y += cardH + 6;
        }
        pg.y += 12;
      }

      // Part III: Short Answer
      if (structure.part3ShortItems.length > 0) {
        ensureSpace(72);
        pg.ctx.font = `700 18px ${fontCss}`;
        pg.ctx.fillStyle = '#0f172a';
        pg.ctx.fillText(
          `Phần III. Trả lời ngắn (${structure.part3ShortItems.length} câu — ghi kết quả vào ô)`,
          MARGIN_L,
          pg.y
        );
        pg.y += 12;

        const shortCols = 3;
        const shortGap = 12;
        const sW = (CONTENT_W - shortGap * (shortCols - 1)) / shortCols;
        const sH = 38;
        for (let i = 0; i < structure.part3ShortItems.length; i += shortCols) {
          ensureSpace(sH + 8);
          for (let c = 0; c < shortCols; c++) {
            const item = structure.part3ShortItems[i + c];
            if (!item) continue;
            const sx = MARGIN_L + c * (sW + shortGap);
            pg.ctx.strokeStyle = '#64748b';
            pg.ctx.lineWidth = 1;
            pg.ctx.strokeRect(sx, pg.y, sW, sH);
            pg.ctx.font = `700 15px ${fontCss}`;
            pg.ctx.fillStyle = '#0f172a';
            pg.ctx.fillText(`Câu ${item.questionNumber}:`, sx + 10, pg.y + 24);
          }
          pg.y += sH + 8;
        }
        pg.y += 10;
      }

      // Part IV / III: Essay Answer Area
      if (includeEssayOnRegularSheet && structure.part4EssayItems.length > 0) {
        ensureSpace(80);
        pg.ctx.font = `700 18px ${fontCss}`;
        pg.ctx.fillStyle = '#0f172a';
        pg.ctx.fillText(
          `${structure.essaySectionLabel}. Vùng làm bài Tự luận (${structure.part4EssayItems.length} câu)`,
          MARGIN_L,
          pg.y
        );
        pg.y += 12;

        for (const item of structure.part4EssayItems) {
          const boxH = 148;
          ensureSpace(boxH + 10);
          pg.ctx.strokeStyle = '#64748b';
          pg.ctx.lineWidth = 1.2;
          pg.ctx.strokeRect(MARGIN_L, pg.y, CONTENT_W, boxH);
          pg.ctx.font = `700 15px ${fontCss}`;
          pg.ctx.fillStyle = '#334155';
          pg.ctx.fillText(
            `Bài làm Câu ${item.questionNumber} (${item.points} điểm):`,
            MARGIN_L + 10,
            pg.y + 22
          );
          pg.ctx.strokeStyle = '#cbd5e1';
          pg.ctx.lineWidth = 1;
          for (let l = 1; l <= 4; l++) {
            const ly = pg.y + 24 + l * 28;
            pg.ctx.beginPath();
            pg.ctx.moveTo(MARGIN_L + 10, ly);
            pg.ctx.lineTo(PDF_W - MARGIN_R - 10, ly);
            pg.ctx.stroke();
          }
          pg.y += boxH + 10;
        }
      }
    }
  }

  return pages.map((p) => {
    const url = p.canvas.toDataURL('image/jpeg', 0.92);
    p.canvas.width = 0;
    p.canvas.height = 0;
    return url;
  });
}

function renderAnswerPagesToDataUrls(params: {
  exam: Exam;
  questions: Question[];
  code: string;
  schoolName: string;
  teacherName: string;
  fontFamily: 'Arial' | 'Times New Roman';
}): string[] {
  const { exam, questions, code, schoolName, teacherName, fontFamily } = params;
  const { p1, p2, p3, p4 } = getQuestionsForExamCode(exam, questions, code);
  const pages: TextPageRenderer[] = [createBlankPage()];
  let pg = pages[0];
  const fontCss =
    fontFamily === 'Times New Roman'
      ? '"Times New Roman", Times, serif'
      : 'Arial, Helvetica, sans-serif';

  const ensureSpace = (neededH: number) => {
    if (pg.y + neededH > BOTTOM_Y) {
      pg = createBlankPage();
      pages.push(pg);
    }
  };

  pg.ctx.textAlign = 'center';
  pg.ctx.fillStyle = '#0f172a';
  pg.ctx.font = `700 24px ${fontCss}`;
  pg.ctx.fillText('ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM CHÍNH THỨC', PDF_W / 2, pg.y);
  pg.y += 30;
  pg.ctx.font = `700 20px ${fontCss}`;
  pg.ctx.fillText(
    `${schoolName.toUpperCase()} · ${exam.title.toUpperCase()} · MÃ ĐỀ ${code}`,
    PDF_W / 2,
    pg.y
  );
  pg.y += 38;
  pg.ctx.textAlign = 'left';

  if (p1.length > 0) {
    ensureSpace(64);
    pg.ctx.font = `700 21px ${fontCss}`;
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.fillText('1. PHẦN I (TRẮC NGHIỆM A/B/C/D):', MARGIN_L, pg.y);
    pg.y += 28;
    const cols = 10;
    const cellW = CONTENT_W / cols;
    for (let i = 0; i < p1.length; i += cols) {
      ensureSpace(66);
      const chunk = p1.slice(i, i + cols);
      chunk.forEach((q, cIdx) => {
        const x = MARGIN_L + cIdx * cellW;
        pg.ctx.strokeStyle = '#334155';
        pg.ctx.strokeRect(x, pg.y, cellW, 56);
        pg.ctx.textAlign = 'center';
        pg.ctx.font = `700 17px ${fontCss}`;
        pg.ctx.fillStyle = '#475569';
        pg.ctx.fillText(`C${i + cIdx + 1}`, x + cellW / 2, pg.y + 20);
        pg.ctx.font = `700 21px ${fontCss}`;
        pg.ctx.fillStyle = q.correctOption ? '#047857' : '#94a3b8';
        pg.ctx.fillText(q.correctOption || '---', x + cellW / 2, pg.y + 45);
      });
      pg.y += 62;
    }
    pg.ctx.textAlign = 'left';
    pg.y += 14;
  }

  if (p2.length > 0) {
    ensureSpace(64);
    pg.ctx.font = `700 21px ${fontCss}`;
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.fillText('2. PHẦN II (ĐÚNG / SAI):', MARGIN_L, pg.y);
    pg.y += 28;
    p2.forEach((q, idx) => {
      ensureSpace(34);
      const subMap = (q.subQuestions || []).reduce((acc, s) => {
        acc[s.key] = s.correct ? 'Đ' : 'S';
        return acc;
      }, {} as Record<string, string>);
      pg.ctx.font = `600 19px ${fontCss}`;
      pg.ctx.fillStyle = '#1e293b';
      pg.ctx.fillText(
        `Câu ${idx + 1}:   a) ${subMap.a || '-'}   b) ${subMap.b || '-'}   c) ${subMap.c || '-'}   d) ${subMap.d || '-'}`,
        MARGIN_L + 16,
        pg.y
      );
      pg.y += 28;
    });
    pg.y += 12;
  }

  if (p3.length > 0) {
    ensureSpace(64);
    pg.ctx.font = `700 21px ${fontCss}`;
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.fillText('3. PHẦN III (TRẢ LỜI NGẮN):', MARGIN_L, pg.y);
    pg.y += 28;
    p3.forEach((q, idx) => {
      ensureSpace(34);
      const ans =
        q.acceptableAnswers && q.acceptableAnswers.length > 0
          ? q.acceptableAnswers.join(' hoặc ')
          : q.correctOption || q.sampleAnswer || 'Chưa thiết lập';
      pg.ctx.font = `600 19px ${fontCss}`;
      pg.ctx.fillStyle = '#047857';
      pg.ctx.fillText(`Câu ${idx + 1}: ${ans}`, MARGIN_L + 16, pg.y);
      pg.y += 28;
    });
    pg.y += 12;
  }

  if (p4.length > 0) {
    ensureSpace(64);
    pg.ctx.font = `700 21px ${fontCss}`;
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.fillText(
      `4. ${p3.length > 0 ? 'PHẦN IV' : 'PHẦN III'} (HƯỚNG DẪN CHẤM TỰ LUẬN):`,
      MARGIN_L,
      pg.y
    );
    pg.y += 28;
    p4.forEach((q, idx) => {
      const pts = q.points ?? getDefaultPointsForQuestionType('essay');
      const lines = wrapTextLines(
        pg.ctx,
        `Câu ${idx + 1} (${pts} đ): ${stripCommentsAndHtml(q.sampleAnswer || q.rubric || q.prompt)}`,
        CONTENT_W - 20
      );
      pg.ctx.font = `400 18px ${fontCss}`;
      pg.ctx.fillStyle = '#334155';
      for (const ln of lines) {
        ensureSpace(28);
        pg.ctx.fillText(ln, MARGIN_L + 16, pg.y);
        pg.y += 25;
      }
      pg.y += 8;
    });
  }

  ensureSpace(40);
  pg.ctx.textAlign = 'right';
  pg.ctx.font = `italic 18px ${fontCss}`;
  pg.ctx.fillStyle = '#475569';
  pg.ctx.fillText(`Người lập hướng dẫn chấm: ${teacherName}`, PDF_W - MARGIN_R, pg.y + 18);

  return pages.map((p) => {
    const url = p.canvas.toDataURL('image/jpeg', 0.92);
    p.canvas.width = 0;
    p.canvas.height = 0;
    return url;
  });
}

function resolveBundleSheetMode(
  mode: ExamBundleMode,
  explicitSheetMode?: AnswerSheetAttachmentMode
): AnswerSheetAttachmentMode {
  if (explicitSheetMode) return explicitSheetMode;
  if (mode === 'exam_with_omr' || mode === 'bundle_codes') return 'omr_attached';
  return 'none';
}

export async function exportExamBundleToPdf(params: {
  exam: Exam;
  questions: Question[];
  mode: ExamBundleMode;
  sheetMode?: AnswerSheetAttachmentMode;
  regularSheetCols?: RegularSheetColumns;
  includeEssayOnRegularSheet?: boolean;
  codes: string[];
  schoolName: string;
  departmentName?: string;
  examHeaderTitle: string;
  teacherName: string;
  fontFamily: 'Arial' | 'Times New Roman';
  omrTemplate: OMRTemplateConfig;
  preFillExamCodeBubbles: boolean;
  includeAnswerKeyAtEnd: boolean;
  onProgress?: (label: string) => void;
}): Promise<void> {
  const {
    exam,
    questions,
    mode,
    sheetMode,
    regularSheetCols = 3,
    includeEssayOnRegularSheet = true,
    codes,
    schoolName,
    departmentName,
    examHeaderTitle,
    teacherName,
    fontFamily,
    omrTemplate,
    preFillExamCodeBubbles,
    includeAnswerKeyAtEnd,
    onProgress,
  } = params;

  const schoolCfg = getCachedSchoolConfig();
  const resolvedDept = departmentName || schoolCfg.departmentName;
  const targetCodes = codes.length > 0 ? codes : [exam.examCode || '101'];
  const effectiveSheetMode = resolveBundleSheetMode(mode, sheetMode);
  const paperSize = omrTemplate.sheetLayout?.paperSize || 'A4';
  const omrFormat = paperSize === 'A5' ? 'a5' : 'a4';
  const omrW = paperSize === 'A5' ? 148 : 210;
  const omrH = paperSize === 'A5' ? 210 : 297;
  const omrRenderW = paperSize === 'A5' ? 1480 : 2100;
  const omrRenderH = paperSize === 'A5' ? 2100 : 2970;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: mode === 'omr_only' ? omrFormat : 'a4',
    compress: true,
  });

  let hasWrittenFirstPage = false;
  const appendA4Jpeg = (dataUrl: string) => {
    if (hasWrittenFirstPage) pdf.addPage('a4', 'portrait');
    pdf.addImage(dataUrl, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    hasWrittenFirstPage = true;
  };
  const appendOmrSheet = async (code: string) => {
    onProgress?.(`Đang kết xuất Phiếu OMR Mã đề ${code}...`);
    const svgMarkup = renderToStaticMarkup(
      React.createElement(OMRSheetSvg, {
        template: { ...omrTemplate, fontFamily },
        prefill: { examCode: code, preFillExamCodeBubbles },
      })
    );
    const pngDataUrl = await renderSvgMarkupToPngDataUrl(svgMarkup, omrRenderW, omrRenderH);
    if (hasWrittenFirstPage) pdf.addPage(omrFormat, 'portrait');
    pdf.addImage(pngDataUrl, 'PNG', 0, 0, omrW, omrH, undefined, 'FAST');
    hasWrittenFirstPage = true;
  };

  if (mode === 'omr_only') {
    for (const code of targetCodes) {
      await appendOmrSheet(code);
    }
  } else if (mode === 'answers') {
    for (const code of targetCodes) {
      onProgress?.(`Đang tạo Đáp án Mã ${code}...`);
      const ansImgs = renderAnswerPagesToDataUrls({
        exam,
        questions,
        code,
        schoolName,
        teacherName,
        fontFamily,
      });
      ansImgs.forEach(appendA4Jpeg);
    }
  } else if (effectiveSheetMode === 'omr_separate') {
    // Bộ 1: Toàn bộ Đề thi trước
    for (const code of targetCodes) {
      onProgress?.(`Đang tạo Đề thi Mã ${code}...`);
      const examImgs = renderExamPagesToDataUrls({
        exam,
        questions,
        code,
        schoolName,
        departmentName: resolvedDept,
        examHeaderTitle,
        fontFamily,
        includeRegularSheet: false,
      });
      examImgs.forEach(appendA4Jpeg);
    }
    // Bộ 2: Toàn bộ Phiếu OMR 1:1 thành bộ riêng
    for (const code of targetCodes) {
      await appendOmrSheet(code);
    }
  } else {
    // Interleaved / attached per code
    for (const code of targetCodes) {
      onProgress?.(`Đang tạo Đề thi Mã ${code}...`);
      const examImgs = renderExamPagesToDataUrls({
        exam,
        questions,
        code,
        schoolName,
        departmentName: resolvedDept,
        examHeaderTitle,
        fontFamily,
        includeRegularSheet: effectiveSheetMode === 'regular',
        regularSheetCols,
        includeEssayOnRegularSheet,
      });
      examImgs.forEach(appendA4Jpeg);

      if (effectiveSheetMode === 'omr_attached') {
        await appendOmrSheet(code);
      }
    }
  }

  if (includeAnswerKeyAtEnd && mode !== 'answers' && mode !== 'omr_only') {
    for (const code of targetCodes) {
      onProgress?.(`Đang thêm Đáp án Mã ${code}...`);
      const ansImgs = renderAnswerPagesToDataUrls({
        exam,
        questions,
        code,
        schoolName,
        teacherName,
        fontFamily,
      });
      ansImgs.forEach(appendA4Jpeg);
    }
  }

  const slug = sanitizeSlug(exam.title);
  const modeSuffix =
    mode === 'omr_only'
      ? 'Phieu_OMR'
      : mode === 'answers'
      ? 'Dap_an'
      : effectiveSheetMode === 'regular'
      ? 'De_thi_kem_Phieu_thuong'
      : effectiveSheetMode === 'omr_separate'
      ? 'Bo_de_va_OMR_rieng'
      : effectiveSheetMode === 'omr_attached'
      ? 'De_thi_kem_OMR'
      : 'De_thi';
  pdf.save(`${modeSuffix}_${slug}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function exportExamBundleToWord(params: {
  exam: Exam;
  questions: Question[];
  mode: ExamBundleMode;
  sheetMode?: AnswerSheetAttachmentMode;
  regularSheetCols?: RegularSheetColumns;
  includeEssayOnRegularSheet?: boolean;
  codes: string[];
  schoolName: string;
  departmentName?: string;
  fontFamily: 'Arial' | 'Times New Roman';
  omrTemplate: OMRTemplateConfig;
  preFillExamCodeBubbles: boolean;
  includeAnswerKeyAtEnd: boolean;
}): Promise<void> {
  const {
    exam,
    questions,
    mode,
    sheetMode,
    regularSheetCols = 3,
    includeEssayOnRegularSheet = true,
    codes,
    schoolName,
    departmentName,
    fontFamily,
    omrTemplate,
    preFillExamCodeBubbles,
    includeAnswerKeyAtEnd,
  } = params;

  const targetCodes = codes.length > 0 ? codes : [exam.examCode || '101'];
  const effectiveSheetMode = resolveBundleSheetMode(mode, sheetMode);

  if (mode === 'omr_only') {
    await exportOMRSheetToDocx(
      { ...omrTemplate, fontFamily },
      { examCode: targetCodes[0], preFillExamCodeBubbles }
    );
    return;
  }

  if (mode === 'answers') {
    const { p1, p2, p3, p4 } = getQuestionsForExamCode(exam, questions, targetCodes[0]);
    await exportExamToWord(exam, [...p1, ...p2, ...p3, ...p4], 'answers_only', {
      schoolName,
      departmentName,
      fontFamily,
      examCode: targetCodes[0],
    });
    return;
  }

  if (targetCodes.length === 1 && effectiveSheetMode !== 'omr_separate') {
    const code = targetCodes[0];
    const { p1, p2, p3, p4 } = getQuestionsForExamCode(exam, questions, code);
    const orderedQs = [...p1, ...p2, ...p3, ...p4];
    await exportExamToWord(
      exam,
      orderedQs,
      includeAnswerKeyAtEnd ? 'full_combined' : 'exam_only',
      {
        schoolName,
        departmentName,
        fontFamily,
        examCode: code,
        answerSheetMode: effectiveSheetMode,
        regularSheetCols,
        includeEssayArea: includeEssayOnRegularSheet,
        includeOMRSheet: effectiveSheetMode === 'omr_attached',
        omrTemplate: { ...omrTemplate, fontFamily },
        preFillExamCodeBubbles,
      }
    );
    return;
  }

  // Multi-code bundle OR separate OMR set -> unified multi-section .docx download
  const { blob, fileName } = await buildMultiCodeBundleWordBlob({
    exam,
    questions,
    codes: targetCodes,
    sheetMode: effectiveSheetMode,
    regularSheetCols,
    includeEssayArea: includeEssayOnRegularSheet,
    includeAnswerKeyAtEnd,
    schoolName,
    departmentName,
    fontFamily,
    omrTemplate: { ...omrTemplate, fontFamily },
    preFillExamCodeBubbles,
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}
