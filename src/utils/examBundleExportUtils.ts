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
  AI_SHEET_CONTENT_W_DXA,
  AI_SHEET_DIVIDER_TEXT,
  AI_SHEET_GRID_COL_WIDTHS,
  AI_SHEET_GUIDE_TEXT,
  AI_SHEET_INFO_COL_WIDTHS,
  AISheetHeaderOptions,
  AnswerSheetAttachmentMode,
  AnswerSheetPosition,
  buildAISheetGridBlocks,
  buildAISheetHeaderLine,
  buildRegularAnswerSheetStructure,
  DEFAULT_ESSAY_SPACE_CONFIG,
  EssaySpaceConfig,
  extractExamContentBlocks,
  RegularSheetColumns,
  resolveEssayLinesForQuestion,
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
 * Always synchronizes examCodes with the active code list so OMR scanning matches 100%.
 */
export function buildExamPrintOMRTemplate(
  exam: Exam,
  questions: Question[],
  options: {
    presetId?: 'auto' | OMRTemplatePresetId;
    schoolName?: string;
    examSessionLabel?: string;
    paperSize?: 'A4' | 'A5';
    fontFamily?: 'Arial' | 'Times New Roman';
    codes?: string[];
  } = {}
): OMRTemplateConfig {
  const schoolCfg = getCachedSchoolConfig();
  const fontFamily = options.fontFamily || schoolCfg.defaultFontFamily || 'Arial';
  const schoolUpper = (options.schoolName || schoolCfg.schoolName).toUpperCase();
  const trimmedExamCode = (exam.examCode || '').trim();
  const defaultFirstCode = /^\d{3}$/.test(trimmedExamCode) ? trimmedExamCode : '101';
  const codeList =
    options.codes && options.codes.length > 0
      ? options.codes
      : [defaultFirstCode, '101', '102', '103', '104'].filter((v, i, a) => a.indexOf(v) === i);
  const syncedVariants = codeList.map((c) => buildVariantKeyFromExam(exam, questions, c));

  if (options.presetId && options.presetId !== 'auto' && options.presetId !== 'custom') {
    const base = createTemplateFromLibraryPreset(options.presetId);
    return {
      ...base,
      linkedExamId: exam.id,
      fontFamily,
      schoolName: schoolUpper,
      subjectName: exam.subjectName || base.subjectName,
      grade: exam.grade || base.grade,
      durationMinutes: exam.durationMinutes,
      examSessionLabel: options.examSessionLabel || exam.title,
      title: exam.title || base.title,
      examCodes: syncedVariants,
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
    durationMinutes: exam.durationMinutes,
    examSessionLabel: options.examSessionLabel || exam.title,
    title: exam.title || autoTpl.title,
    examCodes: syncedVariants.length > 0 ? syncedVariants : autoTpl.examCodes,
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

const PDF_W = 1240; // ~150 DPI A4 (21.0 cm)
const PDF_H = 1754; // ~150 DPI A4 (29.7 cm)
const MARGIN_L = 89; // 1.5 cm
const MARGIN_R = 89; // 1.5 cm
const CONTENT_W = PDF_W - MARGIN_L - MARGIN_R; // 1062 px = 18.0 cm
const TOP_Y = 89; // 1.5 cm
const BOTTOM_Y = PDF_H - 89; // 1.5 cm

function createBlankPage(): TextPageRenderer {
  const canvas = document.createElement('canvas');
  canvas.width = PDF_W;
  canvas.height = PDF_H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PDF_W, PDF_H);
  return { canvas, ctx, y: TOP_Y };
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

async function loadImageForCanvas(src: string): Promise<HTMLImageElement | null> {
  if (!src || typeof Image === 'undefined') return null;
  return new Promise((resolve) => {
    let settled = false;
    const img = new Image();
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, 3500);
    img.onload = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(img.naturalWidth > 0 ? img : null);
      }
    };
    img.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    };
    img.src = src;
  });
}

async function renderExamPagesToDataUrls(params: {
  exam: Exam;
  questions: Question[];
  code: string;
  schoolName: string;
  departmentName: string;
  examHeaderTitle: string;
  fontFamily: 'Arial' | 'Times New Roman';
  includeRegularSheet?: boolean;
  sheetPosition?: AnswerSheetPosition;
  regularSheetCols?: RegularSheetColumns;
  includeEssayOnRegularSheet?: boolean;
  essaySpaceConfig?: EssaySpaceConfig;
  aiSheetHeaderOptions?: Partial<AISheetHeaderOptions>;
}): Promise<string[]> {
  const {
    exam,
    questions,
    code,
    schoolName,
    departmentName,
    examHeaderTitle,
    fontFamily,
    includeRegularSheet = false,
    sheetPosition = 'top',
    regularSheetCols = 3,
    includeEssayOnRegularSheet = true,
    essaySpaceConfig = DEFAULT_ESSAY_SPACE_CONFIG,
    aiSheetHeaderOptions,
  } = params;
  const { p1, p2, p3, p4 } = getQuestionsForExamCode(exam, questions, code);
  const pages: TextPageRenderer[] = [createBlankPage()];
  let pg = pages[0];
  const fontCss =
    fontFamily === 'Arial'
      ? 'Arial, "Segoe UI Symbol", "DejaVu Sans", Helvetica, sans-serif'
      : '"Times New Roman", "Segoe UI Symbol", "DejaVu Sans", Times, serif';

  // Preload all unique images cleanly in parallel before layout measurement
  const imageUrls = new Set<string>();
  const collectImages = (q: Question) => {
    if (q.imageUrl) imageUrls.add(q.imageUrl);
    if (q.optionImages) {
      Object.values(q.optionImages).forEach((u) => {
        if (u) imageUrls.add(u);
      });
    }
    extractExamContentBlocks(q.prompt).forEach((b) => {
      if (b.type === 'image' && b.imageSrc) imageUrls.add(b.imageSrc);
    });
  };
  [...p1, ...p2, ...p3, ...p4].forEach(collectImages);

  const loadedImages = new Map<string, HTMLImageElement>();
  if (imageUrls.size > 0) {
    const entries = await Promise.all(
      Array.from(imageUrls).map(async (u) => [u, await loadImageForCanvas(u)] as const)
    );
    entries.forEach(([u, img]) => {
      if (img) loadedImages.set(u, img);
    });
  }

  const ensureSpace = (neededH: number) => {
    if (pg.y + neededH > BOTTOM_Y) {
      pg = createBlankPage();
      pages.push(pg);
    }
  };

  const measureWrappedHeight = (
    text: string,
    opts: { size?: number; bold?: boolean; italic?: boolean; indent?: number; lineGap?: number } = {}
  ): number => {
    const size = opts.size ?? 21;
    const indent = opts.indent ?? 0;
    const lineGap = opts.lineGap ?? Math.round(size * 1.4);
    const weight = opts.bold ? '700' : '400';
    const style = opts.italic ? 'italic' : 'normal';
    pg.ctx.font = `${style} ${weight} ${size}px ${fontCss}`;
    const lines = wrapTextLines(pg.ctx, text, CONTENT_W - indent);
    return lines.length * lineGap;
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

  const measureTableHeight = (rows: string[][], indent = 0): number => {
    if (rows.length === 0) return 0;
    const colCount = Math.max(...rows.map((r) => r.length), 1);
    const tableW = CONTENT_W - indent;
    const colW = tableW / colCount;
    pg.ctx.font = `400 18px ${fontCss}`;
    let totalH = 12;
    for (const r of rows) {
      let maxLines = 1;
      for (const cell of r) {
        const lines = wrapTextLines(pg.ctx, latexToUnicodeMath(cell || ''), colW - 14);
        maxLines = Math.max(maxLines, lines.length);
      }
      totalH += maxLines * 24 + 12;
    }
    return totalH;
  };

  const drawTable = (rows: string[][], indent = 0) => {
    if (rows.length === 0) return;
    const colCount = Math.max(...rows.map((r) => r.length), 1);
    const tableW = CONTENT_W - indent;
    const colW = tableW / colCount;
    const startX = MARGIN_L + indent;

    rows.forEach((row, rIdx) => {
      pg.ctx.font = `${rIdx === 0 ? '700' : '400'} 18px ${fontCss}`;
      const wrappedCells = Array.from({ length: colCount }).map((_, cIdx) =>
        wrapTextLines(pg.ctx, latexToUnicodeMath(row[cIdx] || ''), colW - 14)
      );
      const maxLines = Math.max(...wrappedCells.map((l) => l.length), 1);
      const rowH = maxLines * 24 + 12;
      ensureSpace(rowH + 6);

      if (rIdx === 0) {
        pg.ctx.fillStyle = '#f1f5f9';
        pg.ctx.fillRect(startX, pg.y, tableW, rowH);
      }
      pg.ctx.strokeStyle = '#64748b';
      pg.ctx.lineWidth = 1;
      for (let cIdx = 0; cIdx < colCount; cIdx++) {
        const cx = startX + cIdx * colW;
        pg.ctx.strokeRect(cx, pg.y, colW, rowH);
        pg.ctx.fillStyle = '#0f172a';
        pg.ctx.font = `${rIdx === 0 ? '700' : '400'} 18px ${fontCss}`;
        wrappedCells[cIdx].forEach((ln, lIdx) => {
          pg.ctx.fillText(ln, cx + 7, pg.y + 22 + lIdx * 24);
        });
      }
      pg.y += rowH;
    });
    pg.y += 10;
  };

  const getScaledImageSize = (src: string, maxW = 520, maxH = 240): { w: number; h: number } | null => {
    const img = loadedImages.get(src);
    if (!img) return null;
    const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
    return {
      w: Math.max(40, Math.round(img.naturalWidth * scale)),
      h: Math.max(30, Math.round(img.naturalHeight * scale)),
    };
  };

  const drawImageOnCanvas = (src: string, indent = 24, maxW = 520, maxH = 240) => {
    const img = loadedImages.get(src);
    const sz = getScaledImageSize(src, maxW, maxH);
    if (!img || !sz) return;
    ensureSpace(sz.h + 16);
    pg.ctx.drawImage(img, MARGIN_L + indent, pg.y, sz.w, sz.h);
    pg.ctx.strokeStyle = '#cbd5e1';
    pg.ctx.lineWidth = 1;
    pg.ctx.strokeRect(MARGIN_L + indent, pg.y, sz.w, sz.h);
    pg.y += sz.h + 12;
  };

  const drawAISheetPage1OnCanvas = () => {
    const scaleX = (dxa: number) => (dxa / AI_SHEET_CONTENT_W_DXA) * CONTENT_W;
    const mcLetters = ['A', 'B', 'C', 'D'] as const;
    const mcCircles = ['Ⓐ', 'Ⓑ', 'Ⓒ', 'Ⓓ'] as const;
    const tfHeaders = ['Ý a', 'Ý b', 'Ý c', 'Ý d'] as const;
    const blocks = buildAISheetGridBlocks(p1.length, p2.length);

    const compactHeaderLine = buildAISheetHeaderLine(exam, aiSheetHeaderOptions);
    if (compactHeaderLine) {
      ensureSpace(24);
      pg.ctx.textAlign = 'center';
      pg.ctx.fillStyle = '#0f172a';
      pg.ctx.font = `700 16px ${fontCss}`;
      pg.ctx.fillText(compactHeaderLine, PDF_W / 2, pg.y + 12, CONTENT_W);
      pg.ctx.textAlign = 'left';
      pg.y += 20;
    }

    // 1. Table 1: Info & Score Box (5900 + 2600 + 1700 = 10200 dxa)
    const infoH = 66;
    ensureSpace(infoH + 10);
    const w1 = Math.round(scaleX(AI_SHEET_INFO_COL_WIDTHS[0]));
    const w2 = Math.round(scaleX(AI_SHEET_INFO_COL_WIDTHS[1]));
    const w3 = CONTENT_W - w1 - w2;
    const x1 = MARGIN_L;
    const x2 = x1 + w1;
    const x3 = x2 + w2;

    pg.ctx.strokeStyle = '#0f172a';
    pg.ctx.lineWidth = 2;
    pg.ctx.strokeRect(x1, pg.y, CONTENT_W, infoH);
    pg.ctx.lineWidth = 1.2;
    pg.ctx.beginPath();
    pg.ctx.moveTo(x2, pg.y);
    pg.ctx.lineTo(x2, pg.y + infoH);
    pg.ctx.moveTo(x3, pg.y);
    pg.ctx.lineTo(x3, pg.y + infoH);
    pg.ctx.stroke();

    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.textAlign = 'left';
    pg.ctx.font = `400 17px ${fontCss}`;
    pg.ctx.fillText('Họ và tên: ............................................................', x1 + 12, pg.y + 25);
    pg.ctx.fillText(
      `Lớp: .............   SBD: .............   Mã đề: [ ${code || '...'} ]`,
      x1 + 12,
      pg.y + 51
    );

    pg.ctx.textAlign = 'center';
    pg.ctx.font = `700 16px ${fontCss}`;
    pg.ctx.fillText('ĐIỂM THÀNH PHẦN', x2 + w2 / 2, pg.y + 25);
    pg.ctx.fillText('TN: ........  |  TL: ........', x2 + w2 / 2, pg.y + 51);
    pg.ctx.fillText('TỔNG ĐIỂM', x3 + w3 / 2, pg.y + 25);
    pg.ctx.textAlign = 'left';
    pg.y += infoH + 6;

    // 2. Table 2: Guide Bar (#F4F6F8, height 0.52 cm ~ 31px)
    const guideH = 31;
    ensureSpace(guideH + 8);
    pg.ctx.fillStyle = '#F4F6F8';
    pg.ctx.fillRect(MARGIN_L, pg.y, CONTENT_W, guideH);
    pg.ctx.strokeStyle = '#1e293b';
    pg.ctx.lineWidth = 1.5;
    pg.ctx.strokeRect(MARGIN_L, pg.y, CONTENT_W, guideH);
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.font = `400 15.5px ${fontCss}`;
    pg.ctx.textAlign = 'center';
    pg.ctx.fillText(AI_SHEET_GUIDE_TEXT, MARGIN_L + CONTENT_W / 2, pg.y + 21);
    pg.ctx.textAlign = 'left';
    pg.y += guideH + 6;

    // 3. Table 3: Merged 19-Column Grid (5 rows x 19 cols, height 0.50 cm ~ 30px/row)
    const colWidthsPx = AI_SHEET_GRID_COL_WIDTHS.map((w) => scaleX(w));
    const colXs: number[] = [];
    let curX = MARGIN_L;
    for (const cw of colWidthsPx) {
      colXs.push(curX);
      curX += cw;
    }
    const rowH = 30;
    const blockH = rowH * 5;
    const leftBlockW = colXs[13] - colXs[0];
    const rightBlockX = colXs[14];
    const rightBlockW = MARGIN_L + CONTENT_W - rightBlockX;

    blocks.forEach((blk) => {
      ensureSpace(blockH + 10);
      const topY = pg.y;

      // Backgrounds: Row 0 header (#E8ECEF) and label columns (#F5F7F9)
      pg.ctx.fillStyle = '#E8ECEF';
      pg.ctx.fillRect(MARGIN_L, topY, leftBlockW, rowH);
      pg.ctx.fillRect(rightBlockX, topY, rightBlockW, rowH);
      pg.ctx.fillStyle = '#F5F7F9';
      pg.ctx.fillRect(colXs[0], topY + rowH, colWidthsPx[0], rowH * 4);
      pg.ctx.fillRect(colXs[14], topY + rowH, colWidthsPx[14], rowH * 4);

      // Thin inner grid lines (skipping spacer col 13)
      pg.ctx.strokeStyle = '#64748b';
      pg.ctx.lineWidth = 0.85;
      for (let r = 1; r < 5; r++) {
        const ry = topY + r * rowH;
        pg.ctx.beginPath();
        pg.ctx.moveTo(MARGIN_L, ry);
        pg.ctx.lineTo(MARGIN_L + leftBlockW, ry);
        pg.ctx.moveTo(rightBlockX, ry);
        pg.ctx.lineTo(rightBlockX + rightBlockW, ry);
        pg.ctx.stroke();
      }
      // Header bottom divider slightly bolder
      pg.ctx.strokeStyle = '#1e293b';
      pg.ctx.lineWidth = 1.3;
      pg.ctx.beginPath();
      pg.ctx.moveTo(MARGIN_L, topY + rowH);
      pg.ctx.lineTo(MARGIN_L + leftBlockW, topY + rowH);
      pg.ctx.moveTo(rightBlockX, topY + rowH);
      pg.ctx.lineTo(rightBlockX + rightBlockW, topY + rowH);
      pg.ctx.stroke();

      // Inner vertical lines
      pg.ctx.strokeStyle = '#64748b';
      pg.ctx.lineWidth = 0.85;
      for (let c = 1; c < 13; c++) {
        pg.ctx.beginPath();
        pg.ctx.moveTo(colXs[c], topY);
        pg.ctx.lineTo(colXs[c], topY + blockH);
        pg.ctx.stroke();
      }
      for (let c = 15; c < 19; c++) {
        pg.ctx.beginPath();
        pg.ctx.moveTo(colXs[c], topY);
        pg.ctx.lineTo(colXs[c], topY + blockH);
        pg.ctx.stroke();
      }

      // Bold outer borders on Left block (cols 0..12) & Right block (cols 14..18)
      pg.ctx.strokeStyle = '#0f172a';
      pg.ctx.lineWidth = 2;
      pg.ctx.strokeRect(MARGIN_L, topY, leftBlockW, blockH);
      pg.ctx.strokeRect(rightBlockX, topY, rightBlockW, blockH);

      // Cell text
      pg.ctx.textAlign = 'center';
      pg.ctx.fillStyle = '#0f172a';
      // Row 0
      const r0CenterY = topY + 20;
      pg.ctx.font = `700 15.5px ${fontCss}`;
      pg.ctx.fillText('Câu', colXs[0] + colWidthsPx[0] / 2, r0CenterY);
      blk.mcSlots.forEach((slot, i) => {
        if (slot.questionNumber) {
          pg.ctx.fillText(
            String(slot.questionNumber),
            colXs[1 + i] + colWidthsPx[1 + i] / 2,
            r0CenterY
          );
        }
      });
      pg.ctx.fillText('Câu', colXs[14] + colWidthsPx[14] / 2, r0CenterY);
      tfHeaders.forEach((hdr, i) => {
        pg.ctx.fillText(hdr, colXs[15 + i] + colWidthsPx[15 + i] / 2, r0CenterY);
      });

      // Rows 1..4
      for (let r = 0; r < 4; r++) {
        const cy = topY + (r + 1) * rowH + 20;
        const tfSlot = blk.tfSlots[r];
        pg.ctx.font = `700 15.5px ${fontCss}`;
        pg.ctx.fillText(mcLetters[r], colXs[0] + colWidthsPx[0] / 2, cy);
        pg.ctx.font = `400 17px ${fontCss}`;
        blk.mcSlots.forEach((slot, cIdx) => {
          if (slot.questionNumber) {
            pg.ctx.fillText(mcCircles[r], colXs[1 + cIdx] + colWidthsPx[1 + cIdx] / 2, cy);
          }
        });
        pg.ctx.font = `700 14.5px ${fontCss}`;
        if (tfSlot?.questionNumber) {
          pg.ctx.fillText(`Câu ${tfSlot.questionNumber}`, colXs[14] + colWidthsPx[14] / 2, cy);
          pg.ctx.font = `400 16px ${fontCss}`;
          for (let t = 0; t < 4; t++) {
            pg.ctx.fillText('Ⓓ  Ⓢ', colXs[15 + t] + colWidthsPx[15 + t] / 2, cy);
          }
        }
      }
      pg.ctx.textAlign = 'left';
      pg.y += blockH + 6;
    });

    if (p3.length > 0) {
      const p3Start = p1.length + p2.length + 1;
      const cols = Math.min(4, p3.length);
      const cellW = CONTENT_W / cols;
      const sRowH = 28;
      for (let i = 0; i < p3.length; i += cols) {
        ensureSpace(sRowH + 6);
        for (let c = 0; c < cols; c++) {
          const item = p3[i + c];
          const sx = MARGIN_L + c * cellW;
          pg.ctx.strokeStyle = '#334155';
          pg.ctx.lineWidth = 1;
          pg.ctx.strokeRect(sx, pg.y, cellW, sRowH);
          if (item) {
            pg.ctx.font = `700 14.5px ${fontCss}`;
            pg.ctx.fillStyle = '#0f172a';
            pg.ctx.fillText(`Câu ${p3Start + i + c}: ...................`, sx + 8, pg.y + 19);
          }
        }
        pg.y += sRowH;
      }
      pg.y += 6;
    }

    // Centered bold divider text + compact exam subtitle
    ensureSpace(56);
    pg.ctx.textAlign = 'center';
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.font = `700 16px ${fontCss}`;
    pg.ctx.fillText(AI_SHEET_DIVIDER_TEXT, PDF_W / 2, pg.y + 16);
    pg.y += 34;
    pg.ctx.font = `700 19px ${fontCss}`;
    pg.ctx.fillText(
      `${exam.title.toUpperCase()} — Môn: ${exam.subjectName || 'Chung'} — Thời gian: ${exam.durationMinutes || 45} phút`,
      PDF_W / 2,
      pg.y + 4
    );
    pg.y += 28;
    pg.ctx.textAlign = 'left';
  };

  const drawRegularAnswerSheetSection = (isTopPlacement: boolean) => {
    if (isTopPlacement) {
      drawAISheetPage1OnCanvas();
      return;
    }
    const structure = buildRegularAnswerSheetStructure(
      exam,
      questions,
      code,
      regularSheetCols,
      essaySpaceConfig
    );
    if (structure.totalQuestionCount === 0) return;

    const shouldRenderEssayInSheet = includeEssayOnRegularSheet && !isTopPlacement;

    if (!isTopPlacement) {
      ensureSpace(190);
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
    }

    // Complete 8-field Header + Student Info Strip
    ensureSpace(165);
    const headerH = 128;
    pg.ctx.fillStyle = '#f1f5f9';
    pg.ctx.fillRect(MARGIN_L, pg.y, CONTENT_W, 74);
    pg.ctx.strokeStyle = '#0f172a';
    pg.ctx.lineWidth = 2;
    pg.ctx.strokeRect(MARGIN_L, pg.y, CONTENT_W, headerH);
    pg.ctx.beginPath();
    pg.ctx.moveTo(MARGIN_L, pg.y + 74);
    pg.ctx.lineTo(PDF_W - MARGIN_R, pg.y + 74);
    pg.ctx.stroke();

    pg.ctx.fillStyle = '#334155';
    pg.ctx.font = `700 15px ${fontCss}`;
    pg.ctx.fillText(schoolName.toUpperCase(), MARGIN_L + 14, pg.y + 21);

    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.font = `700 20px ${fontCss}`;
    pg.ctx.fillText(
      isTopPlacement
        ? 'PHẦN A. PHIẾU TRẢ LỜI TRẮC NGHIỆM'
        : `PHIẾU TRẢ LỜI (DẠNG THÔNG THƯỜNG)  ·  MÃ ĐỀ: ${structure.examCode}`,
      MARGIN_L + 14,
      pg.y + 46
    );
    pg.ctx.font = `600 15px ${fontCss}`;
    pg.ctx.fillStyle = '#1e293b';
    pg.ctx.fillText(
      `Kỳ thi: ${examHeaderTitle.toUpperCase()} · Môn: ${exam.subjectName || 'Chung'} · Thời gian: ${exam.durationMinutes || 45} phút`,
      MARGIN_L + 14,
      pg.y + 66
    );

    pg.ctx.textAlign = 'right';
    pg.ctx.font = `700 18px ${fontCss}`;
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.fillText(`MÃ ĐỀ: ${structure.examCode}`, PDF_W - MARGIN_R - 14, pg.y + 28);
    pg.ctx.font = `700 16px ${fontCss}`;
    pg.ctx.fillText('ĐIỂM: ................', PDF_W - MARGIN_R - 14, pg.y + 54);
    pg.ctx.textAlign = 'left';

    pg.ctx.font = `400 17px ${fontCss}`;
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.fillText(
      'Họ và tên học sinh: .........................................................   Lớp: ...............   SBD: ...............',
      MARGIN_L + 14,
      pg.y + 106
    );
    pg.y += headerH + 16;

    // Part I: 2-3 compact columns with A B C D circles
    if (structure.part1Items.length > 0) {
      ensureSpace(72);
      pg.ctx.font = `700 18px ${fontCss}`;
      pg.ctx.fillStyle = '#0f172a';
      pg.ctx.fillText(
        `1. Trắc nghiệm một lựa chọn (${structure.part1Items.length} câu — tô kín hoặc khoanh A, B, C, D)`,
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
          pg.ctx.strokeStyle = '#64748b';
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
            pg.ctx.strokeStyle = '#1e293b';
            pg.ctx.lineWidth = 1.25;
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

    // Part II: Separate True/False table with ample spacing for a, b, c, d -> Đúng / Sai
    if (structure.part2Items.length > 0) {
      ensureSpace(90);
      pg.ctx.font = `700 18px ${fontCss}`;
      pg.ctx.fillStyle = '#0f172a';
      pg.ctx.fillText(
        `2. Trắc nghiệm Đúng / Sai (${structure.part2Items.length} câu — mỗi ý a, b, c, d tô chọn Đ hoặc S)`,
        MARGIN_L,
        pg.y
      );
      pg.y += 12;

      const pairGap = 18;
      const cardW = (CONTENT_W - pairGap) / 2;
      const hdrH = 26;
      const subRowH = 27;
      const cardH = hdrH + subRowH * 4;

      for (let i = 0; i < structure.part2Items.length; i += 2) {
        ensureSpace(cardH + 10);
        [structure.part2Items[i], structure.part2Items[i + 1]].forEach((item, subIdx) => {
          if (!item) return;
          const cxStart = MARGIN_L + subIdx * (cardW + pairGap);
          pg.ctx.fillStyle = '#f1f5f9';
          pg.ctx.fillRect(cxStart, pg.y, cardW, hdrH);
          pg.ctx.strokeStyle = '#475569';
          pg.ctx.lineWidth = 1.2;
          pg.ctx.strokeRect(cxStart, pg.y, cardW, cardH);

          pg.ctx.fillStyle = '#0f172a';
          pg.ctx.font = `700 14.5px ${fontCss}`;
          pg.ctx.fillText(`Câu ${item.questionNumber}`, cxStart + 10, pg.y + 18);
          pg.ctx.textAlign = 'center';
          pg.ctx.fillText('Đúng', cxStart + cardW * 0.52, pg.y + 18);
          pg.ctx.fillText('Sai', cxStart + cardW * 0.80, pg.y + 18);
          pg.ctx.textAlign = 'left';

          item.subKeys.forEach((sk, sIdx) => {
            const ry = pg.y + hdrH + sIdx * subRowH;
            pg.ctx.strokeStyle = '#cbd5e1';
            pg.ctx.lineWidth = 1;
            pg.ctx.beginPath();
            pg.ctx.moveTo(cxStart, ry);
            pg.ctx.lineTo(cxStart + cardW, ry);
            pg.ctx.stroke();

            pg.ctx.fillStyle = '#0f172a';
            pg.ctx.font = `700 14px ${fontCss}`;
            pg.ctx.fillText(`Ý ${sk})`, cxStart + 16, ry + 18);

            const cxTrue = cxStart + cardW * 0.52;
            const cxFalse = cxStart + cardW * 0.80;
            const cy = ry + subRowH / 2;
            [
              { lbl: 'Đ', cx: cxTrue },
              { lbl: 'S', cx: cxFalse },
            ].forEach(({ lbl, cx }) => {
              pg.ctx.strokeStyle = '#1e293b';
              pg.ctx.lineWidth = 1.2;
              pg.ctx.beginPath();
              pg.ctx.arc(cx, cy, 9.5, 0, Math.PI * 2);
              pg.ctx.stroke();
              pg.ctx.textAlign = 'center';
              pg.ctx.font = `700 11.5px ${fontCss}`;
              pg.ctx.fillText(lbl, cx, cy + 4);
              pg.ctx.textAlign = 'left';
            });
          });
        });
        pg.y += cardH + 10;
      }
      pg.y += 10;
    }

    // Part III: Short Answer
    if (structure.part3ShortItems.length > 0) {
      ensureSpace(72);
      pg.ctx.font = `700 18px ${fontCss}`;
      pg.ctx.fillStyle = '#0f172a';
      pg.ctx.fillText(
        `3. Trả lời ngắn (${structure.part3ShortItems.length} câu — ghi kết quả vào ô)`,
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

    // Trailing Essay Response Area (only when sheet is placed at bottom)
    if (shouldRenderEssayInSheet && structure.part4EssayItems.length > 0) {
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
        const linesCount = item.writingLines;
        const boxH = 36 + linesCount * 28;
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
        for (let l = 1; l <= linesCount; l++) {
          const ly = pg.y + 24 + l * 28;
          pg.ctx.beginPath();
          pg.ctx.moveTo(MARGIN_L + 10, ly);
          pg.ctx.lineTo(PDF_W - MARGIN_R - 10, ly);
          pg.ctx.stroke();
        }
        pg.y += boxH + 10;
      }
    }

    if (isTopPlacement) {
      pg.y += 6;
      pg.ctx.save();
      pg.ctx.setLineDash([8, 6]);
      pg.ctx.strokeStyle = '#334155';
      pg.ctx.lineWidth = 1.5;
      pg.ctx.beginPath();
      pg.ctx.moveTo(MARGIN_L, pg.y);
      pg.ctx.lineTo(PDF_W - MARGIN_R, pg.y);
      pg.ctx.stroke();
      pg.ctx.restore();
      pg.y += 28;
    }
  };

  const isTopAISheet = includeRegularSheet && sheetPosition === 'top';

  // Place PHẦN A (Phiếu trả lời) at very top when requested
  if (isTopAISheet) {
    drawRegularAnswerSheetSection(true);
  } else {
    // Header for standalone exam / OMR attached flow
    ensureSpace(190);
    if (includeRegularSheet && sheetPosition === 'top') {
      pg.ctx.fillStyle = '#0f172a';
      pg.ctx.font = `700 20px ${fontCss}`;
      pg.ctx.textAlign = 'left';
      pg.ctx.fillText('PHẦN B. NỘI DUNG ĐỀ THI', MARGIN_L, pg.y);
      pg.y += 28;
    }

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
    pg.y += 24;

    // Title
    pg.ctx.textAlign = 'center';
    pg.ctx.font = `700 25px ${fontCss}`;
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.fillText(exam.title.toUpperCase(), PDF_W / 2, pg.y + 8);
    pg.y += 38;
    pg.ctx.textAlign = 'left';
  }

  const drawSectionBanner = (title: string) => {
    ensureSpace(88);
    pg.ctx.fillStyle = '#f1f5f9';
    pg.ctx.fillRect(MARGIN_L, pg.y - 22, CONTENT_W, 34);
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.fillRect(MARGIN_L, pg.y - 22, 5, 34);
    pg.ctx.font = `700 21px ${fontCss}`;
    pg.ctx.fillText(title, MARGIN_L + 14, pg.y + 2);
    pg.y += 30;
  };

  const measurePromptBlocksHeight = (qLabel: string, prompt: string): number => {
    const blocks = extractExamContentBlocks(prompt);
    if (blocks.length === 0) {
      return measureWrappedHeight(`${qLabel}: ${latexToUnicodeMath(prompt)}`, {
        size: 21,
        bold: true,
        lineGap: 29,
      });
    }
    let h = 0;
    let usedLabel = false;
    for (const blk of blocks) {
      if (blk.type === 'text' && blk.text) {
        const prefix = !usedLabel ? `${qLabel}: ` : '';
        usedLabel = true;
        h += measureWrappedHeight(`${prefix}${latexToUnicodeMath(blk.text)}`, {
          size: 21,
          bold: prefix !== '',
          lineGap: 29,
        });
      } else if (blk.type === 'table' && blk.rows) {
        if (!usedLabel) {
          h += 30;
          usedLabel = true;
        }
        h += measureTableHeight(blk.rows, 16);
      } else if (blk.type === 'image' && blk.imageSrc) {
        if (!usedLabel) {
          h += 30;
          usedLabel = true;
        }
        const sz = getScaledImageSize(blk.imageSrc);
        if (sz) h += sz.h + 12;
      }
    }
    return h;
  };

  const drawPromptBlocks = (qLabel: string, prompt: string) => {
    const blocks = extractExamContentBlocks(prompt);
    if (blocks.length === 0) {
      drawWrapped(`${qLabel}: ${latexToUnicodeMath(prompt)}`, {
        size: 21,
        bold: true,
        lineGap: 29,
      });
      return;
    }
    let usedLabel = false;
    for (const blk of blocks) {
      if (blk.type === 'text' && blk.text) {
        const prefix = !usedLabel ? `${qLabel}: ` : '';
        const isFirst = !usedLabel;
        usedLabel = true;
        drawWrapped(`${prefix}${latexToUnicodeMath(blk.text)}`, {
          size: 21,
          bold: isFirst,
          lineGap: 29,
        });
      } else if (blk.type === 'table' && blk.rows) {
        if (!usedLabel) {
          drawWrapped(`${qLabel}:`, { size: 21, bold: true, lineGap: 29 });
          usedLabel = true;
        }
        drawTable(blk.rows, 16);
      } else if (blk.type === 'image' && blk.imageSrc) {
        if (!usedLabel) {
          drawWrapped(`${qLabel}:`, { size: 21, bold: true, lineGap: 29 });
          usedLabel = true;
        }
        drawImageOnCanvas(blk.imageSrc, 24);
      }
    }
  };

  if (p1.length > 0) {
    drawSectionBanner(
      isTopAISheet
        ? `PHẦN I. Trắc nghiệm nhiều phương án lựa chọn (Câu 1 đến Câu ${p1.length})`
        : `PHẦN I. Trắc nghiệm một lựa chọn (Câu 1 – Câu ${p1.length})`
    );
    p1.forEach((q, idx) => {
      const optKeys = ['A', 'B', 'C', 'D'] as const;
      const hasOptImgs = Boolean(q.optionImages && optKeys.some((k) => Boolean(q.optionImages?.[k])));
      const maxOptLen = q.options
        ? Math.max(...optKeys.map((k) => stripCommentsAndHtml(q.options?.[k] || '').trim().length))
        : 999;
      const layoutMode: 4 | 2 | 1 =
        !hasOptImgs && maxOptLen <= 18 ? 4 : !hasOptImgs && maxOptLen <= 42 ? 2 : 1;

      let blockH = measurePromptBlocksHeight(`Câu ${idx + 1}`, q.prompt);
      if (q.imageUrl) {
        const sz = getScaledImageSize(q.imageUrl);
        if (sz) blockH += sz.h + 14;
      }
      if (q.options) {
        if (layoutMode === 4) {
          blockH += 30;
        } else if (layoutMode === 2) {
          blockH += 60;
        } else {
          optKeys.forEach((k) => {
            blockH += measureWrappedHeight(`${k}. ${latexToUnicodeMath(q.options?.[k] || '')}`, {
              size: 20,
              indent: 24,
              lineGap: 27,
            });
            const optImg = q.optionImages?.[k];
            if (optImg) {
              const sz = getScaledImageSize(optImg, 240, 120);
              if (sz) blockH += sz.h + 10;
            }
          });
        }
      }
      if (blockH <= BOTTOM_Y - TOP_Y - 20) ensureSpace(blockH + 12);

      drawPromptBlocks(`Câu ${idx + 1}`, q.prompt);
      if (q.imageUrl) drawImageOnCanvas(q.imageUrl, 24);
      if (q.options) {
        if (layoutMode === 4) {
          ensureSpace(30);
          pg.ctx.font = `400 19.5px ${fontCss}`;
          pg.ctx.fillStyle = '#0f172a';
          const colW = (CONTENT_W - 24) / 4;
          optKeys.forEach((k, cIdx) => {
            const txt = `${k}. ${latexToUnicodeMath(q.options?.[k] || '')}`;
            pg.ctx.fillText(txt, MARGIN_L + 24 + cIdx * colW, pg.y);
          });
          pg.y += 28;
        } else if (layoutMode === 2) {
          const colW = (CONTENT_W - 24) / 2;
          pg.ctx.font = `400 19.5px ${fontCss}`;
          pg.ctx.fillStyle = '#0f172a';
          ensureSpace(30);
          pg.ctx.fillText(`A. ${latexToUnicodeMath(q.options?.A || '')}`, MARGIN_L + 24, pg.y);
          pg.ctx.fillText(`B. ${latexToUnicodeMath(q.options?.B || '')}`, MARGIN_L + 24 + colW, pg.y);
          pg.y += 28;
          ensureSpace(30);
          pg.ctx.fillText(`C. ${latexToUnicodeMath(q.options?.C || '')}`, MARGIN_L + 24, pg.y);
          pg.ctx.fillText(`D. ${latexToUnicodeMath(q.options?.D || '')}`, MARGIN_L + 24 + colW, pg.y);
          pg.y += 28;
        } else {
          optKeys.forEach((k) => {
            drawWrapped(`${k}. ${latexToUnicodeMath(q.options?.[k] || '')}`, {
              size: 20,
              indent: 24,
              lineGap: 27,
            });
            const optImg = q.optionImages?.[k];
            if (optImg) drawImageOnCanvas(optImg, 44, 240, 120);
          });
        }
      }
      pg.y += 8;
    });
  }

  if (p2.length > 0) {
    const p2Start = isTopAISheet ? p1.length + 1 : 1;
    const p2End = p2Start + p2.length - 1;
    drawSectionBanner(
      isTopAISheet
        ? `PHẦN II. Trắc nghiệm Đúng / Sai (Câu ${p2Start} đến Câu ${p2End})`
        : `PHẦN II. Câu trắc nghiệm đúng / sai (Câu 1 – Câu ${p2.length})`
    );
    p2.forEach((q, idx) => {
      const qLabel = `Câu ${p2Start + idx}`;
      let blockH = measurePromptBlocksHeight(qLabel, q.prompt);
      if (q.imageUrl) {
        const sz = getScaledImageSize(q.imageUrl);
        if (sz) blockH += sz.h + 14;
      }
      (q.subQuestions || []).forEach((sub) => {
        blockH += measureWrappedHeight(`${sub.key}) ${latexToUnicodeMath(sub.text)}`, {
          size: 20,
          indent: 24,
          lineGap: 27,
        });
      });
      if (blockH <= BOTTOM_Y - TOP_Y - 20) ensureSpace(blockH + 12);

      drawPromptBlocks(qLabel, q.prompt);
      if (q.imageUrl) drawImageOnCanvas(q.imageUrl, 24);
      (q.subQuestions || []).forEach((sub) => {
        drawWrapped(`${sub.key}) ${latexToUnicodeMath(sub.text)}`, {
          size: 20,
          indent: 24,
          lineGap: 27,
        });
      });
      pg.y += 10;
    });
  }

  if (p3.length > 0) {
    const p3Start = isTopAISheet ? p1.length + p2.length + 1 : 1;
    const p3End = p3Start + p3.length - 1;
    drawSectionBanner(
      isTopAISheet
        ? `PHẦN III. Trắc nghiệm trả lời ngắn (Câu ${p3Start} đến Câu ${p3End})`
        : `PHẦN III. Câu trả lời ngắn (Câu 1 – Câu ${p3.length})`
    );
    p3.forEach((q, idx) => {
      const qLabel = `Câu ${p3Start + idx}`;
      let blockH = measurePromptBlocksHeight(qLabel, q.prompt) + 34;
      if (q.imageUrl) {
        const sz = getScaledImageSize(q.imageUrl);
        if (sz) blockH += sz.h + 14;
      }
      if (blockH <= BOTTOM_Y - TOP_Y - 20) ensureSpace(blockH + 10);

      drawPromptBlocks(qLabel, q.prompt);
      if (q.imageUrl) drawImageOnCanvas(q.imageUrl, 24);
      drawWrapped('Trả lời (ghi và tô vào phiếu trả lời): ........................................', {
        size: 19,
        italic: true,
        indent: 24,
        color: '#475569',
      });
      pg.y += 10;
    });
  }

  if (p4.length > 0) {
    const essayLabel = p3.length > 0 ? 'PHẦN IV' : 'PHẦN III';
    drawSectionBanner(
      isTopAISheet
        ? `${essayLabel}. Tự luận (Trình bày bài làm vào phần trống dưới đây)`
        : `${essayLabel}. Tự luận`
    );
    p4.forEach((q, idx) => {
      const pts = q.points ?? getDefaultPointsForQuestionType('essay');
      const linesCount = resolveEssayLinesForQuestion(q, idx, essaySpaceConfig);
      const lineSpacing = 30;
      const writingAreaH = linesCount * lineSpacing;

      let blockH = measurePromptBlocksHeight(`Câu ${idx + 1} (${pts} điểm)`, q.prompt) + writingAreaH + 14;
      if (q.imageUrl) {
        const sz = getScaledImageSize(q.imageUrl);
        if (sz) blockH += sz.h + 14;
      }
      if (blockH <= BOTTOM_Y - TOP_Y - 20) ensureSpace(blockH);

      drawPromptBlocks(`Câu ${idx + 1} (${pts} điểm)`, q.prompt);
      if (q.imageUrl) drawImageOnCanvas(q.imageUrl, 24);

      // Draw open dotted writing lines directly beneath each essay question (1.25x spacing, no heavy wrapper box)
      if (essaySpaceConfig.showGuides !== false) {
        pg.ctx.save();
        pg.ctx.setLineDash([2, 5]);
        pg.ctx.strokeStyle = '#64748b';
        pg.ctx.lineWidth = 1.1;
        for (let l = 1; l <= linesCount; l++) {
          ensureSpace(lineSpacing + 4);
          const ly = pg.y + 18;
          pg.ctx.beginPath();
          pg.ctx.moveTo(MARGIN_L, ly);
          pg.ctx.lineTo(PDF_W - MARGIN_R, ly);
          pg.ctx.stroke();
          pg.y += lineSpacing;
        }
        pg.ctx.restore();
      } else {
        pg.y += writingAreaH;
      }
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

  // Mode A: Integrated compact Regular Answer Sheet at bottom when sheetPosition === 'bottom'
  if (includeRegularSheet && sheetPosition === 'bottom') {
    drawRegularAnswerSheetSection(false);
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
    fontFamily === 'Arial'
      ? 'Arial, "Segoe UI Symbol", "DejaVu Sans", Helvetica, sans-serif'
      : '"Times New Roman", "Segoe UI Symbol", "DejaVu Sans", Times, serif';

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
  sheetPosition?: AnswerSheetPosition;
  regularSheetCols?: RegularSheetColumns;
  includeEssayOnRegularSheet?: boolean;
  essaySpaceConfig?: EssaySpaceConfig;
  aiSheetHeaderOptions?: Partial<AISheetHeaderOptions>;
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
    sheetPosition = 'top',
    regularSheetCols = 3,
    includeEssayOnRegularSheet = true,
    essaySpaceConfig = DEFAULT_ESSAY_SPACE_CONFIG,
    aiSheetHeaderOptions,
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
        template: {
          ...omrTemplate,
          fontFamily,
          durationMinutes: omrTemplate.durationMinutes ?? exam.durationMinutes,
          examSessionLabel: omrTemplate.examSessionLabel || examHeaderTitle,
        },
        prefill: {
          examCode: code,
          durationMinutes: exam.durationMinutes,
          examSessionLabel: examHeaderTitle,
          preFillExamCodeBubbles,
        },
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
    // Bộ 1 & Bộ 2 tách riêng: nếu sheetPosition === 'top' thì Phiếu OMR trước hoặc Đề thi trước
    if (sheetPosition === 'top') {
      for (const code of targetCodes) {
        await appendOmrSheet(code);
      }
      for (const code of targetCodes) {
        onProgress?.(`Đang tạo Đề thi Mã ${code}...`);
        const examImgs = await renderExamPagesToDataUrls({
          exam,
          questions,
          code,
          schoolName,
          departmentName: resolvedDept,
          examHeaderTitle,
          fontFamily,
          includeRegularSheet: false,
          essaySpaceConfig,
        });
        examImgs.forEach(appendA4Jpeg);
      }
    } else {
      for (const code of targetCodes) {
        onProgress?.(`Đang tạo Đề thi Mã ${code}...`);
        const examImgs = await renderExamPagesToDataUrls({
          exam,
          questions,
          code,
          schoolName,
          departmentName: resolvedDept,
          examHeaderTitle,
          fontFamily,
          includeRegularSheet: false,
          essaySpaceConfig,
        });
        examImgs.forEach(appendA4Jpeg);
      }
      for (const code of targetCodes) {
        await appendOmrSheet(code);
      }
    }
  } else {
    // Interleaved / attached per code
    for (const code of targetCodes) {
      if (effectiveSheetMode === 'omr_attached' && sheetPosition === 'top') {
        await appendOmrSheet(code);
      }

      onProgress?.(`Đang tạo Đề thi Mã ${code}...`);
      const examImgs = await renderExamPagesToDataUrls({
        exam,
        questions,
        code,
        schoolName,
        departmentName: resolvedDept,
        examHeaderTitle,
        fontFamily,
        includeRegularSheet: effectiveSheetMode === 'regular',
        sheetPosition,
        regularSheetCols,
        includeEssayOnRegularSheet,
        essaySpaceConfig,
        aiSheetHeaderOptions,
      });
      examImgs.forEach(appendA4Jpeg);

      if (effectiveSheetMode === 'omr_attached' && sheetPosition === 'bottom') {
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
  sheetPosition?: AnswerSheetPosition;
  regularSheetCols?: RegularSheetColumns;
  includeEssayOnRegularSheet?: boolean;
  essaySpaceConfig?: EssaySpaceConfig;
  aiSheetHeaderOptions?: Partial<AISheetHeaderOptions>;
  codes: string[];
  schoolName: string;
  departmentName?: string;
  examHeaderTitle?: string;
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
    sheetPosition = 'top',
    regularSheetCols = 3,
    includeEssayOnRegularSheet = true,
    essaySpaceConfig = DEFAULT_ESSAY_SPACE_CONFIG,
    aiSheetHeaderOptions,
    codes,
    schoolName,
    departmentName,
    examHeaderTitle,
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
        examHeaderTitle,
        fontFamily,
        examCode: code,
        answerSheetMode: effectiveSheetMode,
        sheetPosition,
        regularSheetCols,
        includeEssayArea: includeEssayOnRegularSheet,
        essaySpaceConfig,
        aiSheetHeaderOptions,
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
    sheetPosition,
    regularSheetCols,
    includeEssayArea: includeEssayOnRegularSheet,
    essaySpaceConfig,
    aiSheetHeaderOptions,
    includeAnswerKeyAtEnd,
    schoolName,
    departmentName,
    examHeaderTitle,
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

