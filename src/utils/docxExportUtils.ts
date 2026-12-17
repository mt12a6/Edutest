import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Document,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  AlignmentType,
  BorderStyle,
  HeadingLevel,
  Packer,
  PageBreak,
  ImageRun,
  TableLayoutType,
  HeightRule,
  ShadingType,
  VerticalAlignTable,
} from 'docx';
import { Exam, Question } from '../types';
import { OMRTemplateConfig } from '../types/omr';
import { getQuestionFourSection } from './grading';
import { parseTextToDocxRuns, stripCommentsAndHtml } from './mathConverter';
import { getCachedSchoolConfig, getDefaultPointsForQuestionType } from '../services/schoolSettingsService';
import { OMRSheetSvg } from '../components/omr/OMRSheetSvg';
import { renderSvgMarkupToPngDataUrl } from './omrSheetExportUtils';
import { createDefaultOMRTemplate } from './omrSheetSpec';
import {
  AI_SHEET_CONTENT_W_DXA,
  AI_SHEET_DIVIDER_TEXT,
  AI_SHEET_GRID_COL_WIDTHS,
  AI_SHEET_GRID_ROW_HEIGHT_DXA,
  AI_SHEET_GUIDE_HEIGHT_DXA,
  AI_SHEET_GUIDE_TEXT,
  AI_SHEET_INFO_COL_WIDTHS,
  AI_SHEET_MARGIN_LR_DXA,
  AI_SHEET_MARGIN_TB_DXA,
  AI_SHEET_PAGE_H_DXA,
  AI_SHEET_PAGE_W_DXA,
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

export type WordExportMode = 
  | 'exam_only'              // 1. Xuất đề thi không có đáp án
  | 'exam_with_key'          // 2. Xuất đề thi có đáp án (gạch chân / in đậm đáp án đúng)
  | 'exam_with_explanations'  // 3. Xuất đề thi có lời giải chi tiết
  | 'answers_only'           // 4. Xuất đáp án riêng (Bảng ma trận)
  | 'full_combined';         // 5. Xuất đề và đáp án trong cùng một tài liệu

export interface WordExportOptions {
  schoolName?: string;
  departmentName?: string;
  examHeaderTitle?: string;
  fontSize?: number; // default 21 (10.5pt) or 22 (11pt)
  fontFamily?: 'Arial' | 'Times New Roman' | string;
  includeStudentBox?: boolean;
  examCode?: string;
  includeOMRSheet?: boolean;
  answerSheetMode?: AnswerSheetAttachmentMode;
  sheetPosition?: AnswerSheetPosition;
  regularSheetCols?: RegularSheetColumns;
  includeEssayArea?: boolean;
  essaySpaceConfig?: Partial<EssaySpaceConfig>;
  aiSheetHeaderOptions?: Partial<AISheetHeaderOptions>;
  omrTemplate?: OMRTemplateConfig;
  preFillExamCodeBubbles?: boolean;
}

function dataUrlToUint8ArrayDocx(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function resolveWordSheetMode(options: WordExportOptions): AnswerSheetAttachmentMode {
  if (options.answerSheetMode) return options.answerSheetMode;
  if (options.includeOMRSheet) return 'omr_attached';
  return 'none';
}

async function loadDocxPngImage(
  src: string,
  maxW = 460,
  maxH = 260
): Promise<{ data: Uint8Array; width: number; height: number } | null> {
  if (!src || typeof document === 'undefined' || typeof Image === 'undefined') return null;
  try {
    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const el = new Image();
      if (!src.startsWith('data:')) el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => resolve(null);
      el.src = src;
    });
    if (!img || !img.naturalWidth || !img.naturalHeight) return null;
    const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
    const width = Math.max(24, Math.round(img.naturalWidth * scale));
    const height = Math.max(24, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    const pngDataUrl = canvas.toDataURL('image/png');
    return { data: dataUrlToUint8ArrayDocx(pngDataUrl), width, height };
  } catch {
    return null;
  }
}

function buildDocxContentTable(rows: string[][], fontName: string, baseSize: number): Table {
  const maxCols = Math.max(1, ...rows.map((r) => r.length));
  const cellWidth = Math.floor(100 / maxCols);
  const tblBorders = {
    top: { style: BorderStyle.SINGLE, size: 1, color: '94a3b8' },
    bottom: { style: BorderStyle.SINGLE, size: 1, color: '94a3b8' },
    left: { style: BorderStyle.SINGLE, size: 1, color: '94a3b8' },
    right: { style: BorderStyle.SINGLE, size: 1, color: '94a3b8' },
    insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: 'cbd5e1' },
    insideVertical: { style: BorderStyle.SINGLE, size: 1, color: 'cbd5e1' },
  };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: tblBorders,
    rows: rows.map(
      (r, rIdx) =>
        new TableRow({
          cantSplit: true,
          children: Array.from({ length: maxCols }).map((_, cIdx) => {
            const cellText = r[cIdx] || '';
            return new TableCell({
              width: { size: cellWidth, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  children: parseTextToDocxRuns(cellText, {
                    size: Math.max(18, baseSize - 2),
                    bold: rIdx === 0,
                    font: fontName,
                  }),
                  spacing: { before: 30, after: 30 },
                }),
              ],
            });
          }),
        })
    ),
  });
}

async function appendQuestionPromptWithBlocks(
  children: (Paragraph | Table)[],
  qNum: number,
  promptText: string,
  fontName: string,
  baseSize: number,
  options?: { points?: number; imageUrl?: string; keepNext?: boolean }
): Promise<void> {
  const blocks = extractExamContentBlocks(promptText);
  const prefixText = `Câu ${qNum}${options?.points ? ` (${options.points} điểm)` : ''}: `;

  if (blocks.length === 0) {
    children.push(
      new Paragraph({
        keepNext: options?.keepNext ?? true,
        children: [
          new TextRun({
            text: prefixText,
            bold: true,
            size: baseSize,
            color: '0f172a',
            font: fontName,
          }),
          ...parseTextToDocxRuns(promptText, { size: baseSize, font: fontName }),
        ],
        spacing: { before: 140, after: 60 },
      })
    );
  } else {
    let usedPrefix = false;
    for (let i = 0; i < blocks.length; i++) {
      const blk = blocks[i];
      const isLastBlock = i === blocks.length - 1 && !options?.imageUrl;
      if (blk.type === 'text' && blk.text) {
        const runs = parseTextToDocxRuns(blk.text, { size: baseSize, font: fontName });
        children.push(
          new Paragraph({
            keepNext: !isLastBlock || (options?.keepNext ?? true),
            children: [
              ...(!usedPrefix
                ? [
                    new TextRun({
                      text: prefixText,
                      bold: true,
                      size: baseSize,
                      color: '0f172a',
                      font: fontName,
                    }),
                  ]
                : []),
              ...runs,
            ],
            spacing: { before: usedPrefix ? 40 : 140, after: 60 },
          })
        );
        usedPrefix = true;
      } else if (blk.type === 'table' && blk.rows && blk.rows.length > 0) {
        if (!usedPrefix) {
          children.push(
            new Paragraph({
              keepNext: true,
              children: [
                new TextRun({
                  text: prefixText,
                  bold: true,
                  size: baseSize,
                  color: '0f172a',
                  font: fontName,
                }),
              ],
              spacing: { before: 140, after: 40 },
            })
          );
          usedPrefix = true;
        }
        children.push(buildDocxContentTable(blk.rows, fontName, baseSize));
      } else if (blk.type === 'image' && blk.imageSrc) {
        if (!usedPrefix) {
          children.push(
            new Paragraph({
              keepNext: true,
              children: [
                new TextRun({
                  text: prefixText,
                  bold: true,
                  size: baseSize,
                  color: '0f172a',
                  font: fontName,
                }),
              ],
              spacing: { before: 140, after: 40 },
            })
          );
          usedPrefix = true;
        }
        const imgLoaded = await loadDocxPngImage(blk.imageSrc);
        if (imgLoaded) {
          children.push(
            new Paragraph({
              keepNext: !isLastBlock || (options?.keepNext ?? true),
              children: [
                new ImageRun({
                  type: 'png',
                  data: imgLoaded.data,
                  transformation: { width: imgLoaded.width, height: imgLoaded.height },
                }),
              ],
              spacing: { before: 40, after: 60 },
            })
          );
        }
      }
    }
  }

  if (options?.imageUrl) {
    const imgLoaded = await loadDocxPngImage(options.imageUrl);
    if (imgLoaded) {
      children.push(
        new Paragraph({
          keepNext: options?.keepNext ?? true,
          children: [
            new ImageRun({
              type: 'png',
              data: imgLoaded.data,
              transformation: { width: imgLoaded.width, height: imgLoaded.height },
            }),
          ],
          spacing: { before: 40, after: 60 },
        })
      );
    }
  }
}

function appendEssayWritingSpaceToDocx(
  children: (Paragraph | Table)[],
  q: Question,
  essayIndex: number,
  fontName: string,
  baseSize: number,
  essaySpaceConfig?: Partial<EssaySpaceConfig>
): void {
  const lines = resolveEssayLinesForQuestion(q, essayIndex, essaySpaceConfig);
  const subSize = Math.max(20, baseSize - 1);
  for (let i = 0; i < lines; i++) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: '................................................................................................................................................',
            size: subSize,
            color: '64748b',
            font: fontName,
          }),
        ],
        spacing: { line: 300, before: 20, after: 20 },
      })
    );
  }
  children.push(new Paragraph({ spacing: { after: 60 } }));
}

async function appendPart1OptionsCompactToDocx(
  children: (Paragraph | Table)[],
  q: Question,
  normalizedMode: WordExportMode,
  fontName: string,
  baseSize: number
): Promise<void> {
  if (!q.options) return;
  const optKeys = ['A', 'B', 'C', 'D'] as const;
  const hasOptionImages = Boolean(
    q.optionImages && optKeys.some((k) => Boolean(q.optionImages?.[k]))
  );
  const showInlineKey =
    normalizedMode === 'exam_with_key' || normalizedMode === 'exam_with_explanations';
  const maxOptLen = Math.max(
    ...optKeys.map((k) => stripCommentsAndHtml(q.options?.[k] || '').trim().length)
  );
  const noneBorders = {
    top: { style: BorderStyle.NONE },
    bottom: { style: BorderStyle.NONE },
    left: { style: BorderStyle.NONE },
    right: { style: BorderStyle.NONE },
    insideHorizontal: { style: BorderStyle.NONE },
    insideVertical: { style: BorderStyle.NONE },
  };
  const buildOptRuns = (key: (typeof optKeys)[number]) => {
    const optRaw = q.options?.[key] || '';
    const isCorrect = showInlineKey && q.correctOption === key;
    return [
      new TextRun({
        text: `${key}. `,
        bold: true,
        size: baseSize - 1,
        color: isCorrect ? '047857' : '0f172a',
        font: fontName,
      }),
      ...parseTextToDocxRuns(optRaw, {
        size: baseSize - 1,
        bold: isCorrect,
        color: isCorrect ? '047857' : '1e293b',
        font: fontName,
      }),
      ...(isCorrect
        ? [
            new TextRun({
              text: ' ✓',
              bold: true,
              size: baseSize - 2,
              color: '047857',
              font: fontName,
            }),
          ]
        : []),
    ];
  };

  if (!hasOptionImages && !showInlineKey && maxOptLen <= 18) {
    const colW = Math.floor(AI_SHEET_CONTENT_W_DXA / 4); // 2550 dxa x 4 = 10200 dxa
    children.push(
      new Table({
        layout: TableLayoutType.FIXED,
        width: { size: AI_SHEET_CONTENT_W_DXA, type: WidthType.DXA },
        indent: { size: 0, type: WidthType.DXA },
        alignment: AlignmentType.CENTER,
        cellSpacing: { value: 0 },
        columnWidths: [colW, colW, colW, colW],
        borders: noneBorders,
        rows: [
          new TableRow({
            cantSplit: true,
            children: optKeys.map(
              (key) =>
                new TableCell({
                  width: { size: colW, type: WidthType.DXA },
                  margins: { top: 20, bottom: 30, left: 60, right: 40 },
                  borders: noneBorders,
                  children: [
                    new Paragraph({
                      children: buildOptRuns(key),
                      spacing: { before: 10, after: 20 },
                    }),
                  ],
                })
            ),
          }),
        ],
      })
    );
    return;
  }

  if (!hasOptionImages && !showInlineKey && maxOptLen <= 42) {
    const colW = Math.floor(AI_SHEET_CONTENT_W_DXA / 2); // 5100 dxa x 2 = 10200 dxa
    children.push(
      new Table({
        layout: TableLayoutType.FIXED,
        width: { size: AI_SHEET_CONTENT_W_DXA, type: WidthType.DXA },
        indent: { size: 0, type: WidthType.DXA },
        alignment: AlignmentType.CENTER,
        cellSpacing: { value: 0 },
        columnWidths: [colW, colW],
        borders: noneBorders,
        rows: [
          new TableRow({
            cantSplit: true,
            children: (['A', 'B'] as const).map(
              (key) =>
                new TableCell({
                  width: { size: colW, type: WidthType.DXA },
                  margins: { top: 20, bottom: 20, left: 60, right: 40 },
                  borders: noneBorders,
                  children: [
                    new Paragraph({
                      children: buildOptRuns(key),
                      spacing: { before: 10, after: 20 },
                    }),
                  ],
                })
            ),
          }),
          new TableRow({
            cantSplit: true,
            children: (['C', 'D'] as const).map(
              (key) =>
                new TableCell({
                  width: { size: colW, type: WidthType.DXA },
                  margins: { top: 20, bottom: 30, left: 60, right: 40 },
                  borders: noneBorders,
                  children: [
                    new Paragraph({
                      children: buildOptRuns(key),
                      spacing: { before: 10, after: 20 },
                    }),
                  ],
                })
            ),
          }),
        ],
      })
    );
    return;
  }

  for (let kIdx = 0; kIdx < optKeys.length; kIdx++) {
    const key = optKeys[kIdx];
    const optImgSrc = q.optionImages?.[key];
    const isLastOpt = kIdx === optKeys.length - 1 && !optImgSrc;
    children.push(
      new Paragraph({
        keepNext:
          !isLastOpt ||
          (normalizedMode === 'exam_with_explanations' && Boolean(q.explanation)),
        children: [
          new TextRun({ text: '   ', size: baseSize - 1, font: fontName }),
          ...buildOptRuns(key),
        ],
        spacing: { after: 35 },
      })
    );
    if (optImgSrc) {
      const optLoaded = await loadDocxPngImage(optImgSrc, 200, 110);
      if (optLoaded) {
        children.push(
          new Paragraph({
            keepNext: kIdx < optKeys.length - 1,
            children: [
              new ImageRun({
                type: 'png',
                data: optLoaded.data,
                transformation: { width: optLoaded.width, height: optLoaded.height },
              }),
            ],
            spacing: { before: 20, after: 40 },
          })
        );
      }
    }
  }
}

function appendAISheetPage1ToDocxChildren(
  children: (Paragraph | Table)[],
  exam: Exam,
  orderedQuestions: Question[],
  fontName: string,
  resolvedExamCode: string,
  aiSheetHeaderOptions?: Partial<AISheetHeaderOptions>
): void {
  const { p1, p2, p3 } = resolveOrderedExamQuestionsByCode(exam, orderedQuestions, resolvedExamCode);
  if (p1.length === 0 && p2.length === 0 && p3.length === 0) return;

  const compactHeaderLine = buildAISheetHeaderLine(exam, aiSheetHeaderOptions);
  if (compactHeaderLine) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        keepNext: true,
        children: [
          new TextRun({
            text: compactHeaderLine,
            bold: true,
            size: 19,
            color: '0f172a',
            font: fontName,
          }),
        ],
        spacing: { before: 0, after: 45 },
      })
    );
  }

  const boldEdge = { style: BorderStyle.SINGLE, size: 10, color: '0f172a' };
  const medEdge = { style: BorderStyle.SINGLE, size: 6, color: '1e293b' };
  const thinEdge = { style: BorderStyle.SINGLE, size: 4, color: '475569' };
  const noEdge = { style: BorderStyle.NONE };

  // 1. Table 1: Student Info & Score Box (1 row x 3 cols = 5900 + 2600 + 1700 = 10200 dxa)
  const [c1W, c2W, c3W] = AI_SHEET_INFO_COL_WIDTHS;
  const codeDisplay = resolvedExamCode ? resolvedExamCode : '...';
  children.push(
    new Table({
      layout: TableLayoutType.FIXED,
      width: { size: AI_SHEET_CONTENT_W_DXA, type: WidthType.DXA },
      indent: { size: 0, type: WidthType.DXA },
      alignment: AlignmentType.CENTER,
      cellSpacing: { value: 0 },
      columnWidths: [c1W, c2W, c3W],
      borders: {
        top: boldEdge,
        bottom: boldEdge,
        left: boldEdge,
        right: boldEdge,
        insideVertical: medEdge,
        insideHorizontal: thinEdge,
      },
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: c1W, type: WidthType.DXA },
              margins: { top: 60, bottom: 60, left: 100, right: 80 },
              verticalAlign: VerticalAlignTable.CENTER,
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: 'Họ và tên: ............................................................',
                      size: 20,
                      font: fontName,
                    }),
                  ],
                  spacing: { before: 20, after: 50 },
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `Lớp: .............   SBD: .............   Mã đề: [ ${codeDisplay} ]`,
                      size: 20,
                      font: fontName,
                    }),
                  ],
                  spacing: { before: 20, after: 20 },
                }),
              ],
            }),
            new TableCell({
              width: { size: c2W, type: WidthType.DXA },
              margins: { top: 60, bottom: 60, left: 60, right: 60 },
              verticalAlign: VerticalAlignTable.CENTER,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: 'ĐIỂM THÀNH PHẦN',
                      bold: true,
                      size: 19,
                      font: fontName,
                    }),
                  ],
                  spacing: { before: 20, after: 50 },
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: 'TN: ........  |  TL: ........',
                      bold: true,
                      size: 19,
                      font: fontName,
                    }),
                  ],
                  spacing: { before: 20, after: 20 },
                }),
              ],
            }),
            new TableCell({
              width: { size: c3W, type: WidthType.DXA },
              margins: { top: 60, bottom: 60, left: 60, right: 60 },
              verticalAlign: VerticalAlignTable.TOP,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: 'TỔNG ĐIỂM',
                      bold: true,
                      size: 19,
                      font: fontName,
                    }),
                  ],
                  spacing: { before: 20, after: 140 },
                }),
              ],
            }),
          ],
        }),
      ],
    })
  );

  // Thin vertical gap between Table 1 and Table 2
  children.push(
    new Paragraph({
      children: [new TextRun({ text: '', size: 4, font: fontName })],
      spacing: { before: 0, after: 40 },
    })
  );

  // 2. Table 2: Instruction Bar (1 row x 1 col = 10200 dxa, #F4F6F8, height 0.52 cm = 295 dxa)
  children.push(
    new Table({
      layout: TableLayoutType.FIXED,
      width: { size: AI_SHEET_CONTENT_W_DXA, type: WidthType.DXA },
      indent: { size: 0, type: WidthType.DXA },
      alignment: AlignmentType.CENTER,
      cellSpacing: { value: 0 },
      columnWidths: [AI_SHEET_CONTENT_W_DXA],
      borders: {
        top: medEdge,
        bottom: medEdge,
        left: boldEdge,
        right: boldEdge,
      },
      rows: [
        new TableRow({
          cantSplit: true,
          height: { value: AI_SHEET_GUIDE_HEIGHT_DXA, rule: HeightRule.EXACT },
          children: [
            new TableCell({
              width: { size: AI_SHEET_CONTENT_W_DXA, type: WidthType.DXA },
              shading: { fill: 'F4F6F8', type: ShadingType.CLEAR, color: 'auto' },
              verticalAlign: VerticalAlignTable.CENTER,
              margins: { top: 20, bottom: 20, left: 60, right: 60 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: AI_SHEET_GUIDE_TEXT,
                      size: 19,
                      color: '0f172a',
                      font: fontName,
                    }),
                  ],
                  spacing: { before: 0, after: 0 },
                }),
              ],
            }),
          ],
        }),
      ],
    })
  );

  children.push(
    new Paragraph({
      children: [new TextRun({ text: '', size: 4, font: fontName })],
      spacing: { before: 0, after: 40 },
    })
  );

  // 3. Table 3: Merged 19-Column Answer Grid (5 rows x 19 cols, height 0.50 cm = 283 dxa, total 10200 dxa)
  const blocks = buildAISheetGridBlocks(p1.length, p2.length);
  const mcLetters = ['A', 'B', 'C', 'D'] as const;
  const mcCircles = ['Ⓐ', 'Ⓑ', 'Ⓒ', 'Ⓓ'] as const;
  const tfHeaders = ['Ý a', 'Ý b', 'Ý c', 'Ý d'] as const;

  blocks.forEach((blk, blkIdx) => {
    if (blkIdx > 0) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: '', size: 4, font: fontName })],
          spacing: { before: 0, after: 40 },
        })
      );
    }

    const rows: TableRow[] = [];
    for (let r = 0; r < 5; r++) {
      const isHeader = r === 0;
      const isLast = r === 4;

      const cells: TableCell[] = AI_SHEET_GRID_COL_WIDTHS.map((colW, cIdx) => {
        const isSpacer = cIdx === 13;
        const isLeftBlock = cIdx <= 12;
        const isRightBlock = cIdx >= 14;

        let textVal = '';
        let bold = false;
        let fillHex: string | undefined;
        let textSize = 19;

        if (isHeader) {
          if (cIdx === 0) {
            textVal = 'Câu';
            bold = true;
            fillHex = 'E8ECEF';
          } else if (cIdx >= 1 && cIdx <= 12) {
            const slot = blk.mcSlots[cIdx - 1];
            textVal = slot?.questionNumber ? String(slot.questionNumber) : '';
            bold = true;
            fillHex = 'E8ECEF';
          } else if (cIdx === 14) {
            textVal = 'Câu';
            bold = true;
            fillHex = 'E8ECEF';
          } else if (cIdx >= 15 && cIdx <= 18) {
            textVal = tfHeaders[cIdx - 15];
            bold = true;
            fillHex = 'E8ECEF';
          }
        } else {
          const dataRowIdx = r - 1; // 0..3
          const tfSlot = blk.tfSlots[dataRowIdx];
          if (cIdx === 0) {
            textVal = mcLetters[dataRowIdx];
            bold = true;
            fillHex = 'F5F7F9';
          } else if (cIdx >= 1 && cIdx <= 12) {
            const slot = blk.mcSlots[cIdx - 1];
            textVal = slot?.questionNumber ? mcCircles[dataRowIdx] : '';
            textSize = 20;
          } else if (cIdx === 14) {
            textVal = tfSlot?.questionNumber ? `Câu ${tfSlot.questionNumber}` : '';
            bold = true;
            fillHex = 'F5F7F9';
            textSize = 18;
          } else if (cIdx >= 15 && cIdx <= 18) {
            textVal = tfSlot?.questionNumber ? 'Ⓓ  Ⓢ' : '';
            textSize = 19;
          }
        }

        const cellBorders = isSpacer
          ? {
              top: noEdge,
              bottom: noEdge,
              left: boldEdge,
              right: boldEdge,
            }
          : {
              top: isHeader ? boldEdge : thinEdge,
              bottom: isHeader ? medEdge : isLast ? boldEdge : thinEdge,
              left: cIdx === 0 || cIdx === 14 ? boldEdge : thinEdge,
              right: (isLeftBlock && cIdx === 12) || (isRightBlock && cIdx === 18) ? boldEdge : thinEdge,
            };

        return new TableCell({
          width: { size: colW, type: WidthType.DXA },
          shading: fillHex
            ? { fill: fillHex, type: ShadingType.CLEAR, color: 'auto' }
            : undefined,
          verticalAlign: VerticalAlignTable.CENTER,
          margins: { top: 10, bottom: 10, left: 10, right: 10 },
          borders: cellBorders,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({
                  text: textVal,
                  bold,
                  size: textSize,
                  color: '0f172a',
                  font: fontName,
                }),
              ],
              spacing: { before: 0, after: 0 },
            }),
          ],
        });
      });

      rows.push(
        new TableRow({
          cantSplit: true,
          height: { value: AI_SHEET_GRID_ROW_HEIGHT_DXA, rule: HeightRule.EXACT },
          children: cells,
        })
      );
    }

    children.push(
      new Table({
        layout: TableLayoutType.FIXED,
        width: { size: AI_SHEET_CONTENT_W_DXA, type: WidthType.DXA },
        indent: { size: 0, type: WidthType.DXA },
        alignment: AlignmentType.CENTER,
        cellSpacing: { value: 0 },
        columnWidths: [...AI_SHEET_GRID_COL_WIDTHS],
        borders: {
          top: noEdge,
          bottom: noEdge,
          left: noEdge,
          right: noEdge,
          insideHorizontal: noEdge,
          insideVertical: noEdge,
        },
        rows,
      })
    );
  });

  // Preserve short answer (Part III) strip if exam has fill_blank questions
  if (p3.length > 0) {
    const startNum = p1.length + p2.length + 1;
    const cols = Math.min(4, p3.length);
    const cellW = Math.floor(AI_SHEET_CONTENT_W_DXA / cols);
    const colWidths = Array.from({ length: cols }).map((_, idx) =>
      idx === cols - 1 ? AI_SHEET_CONTENT_W_DXA - cellW * (cols - 1) : cellW
    );
    const shortRows: TableRow[] = [];
    for (let i = 0; i < p3.length; i += cols) {
      shortRows.push(
        new TableRow({
          cantSplit: true,
          height: { value: AI_SHEET_GRID_ROW_HEIGHT_DXA, rule: HeightRule.EXACT },
          children: Array.from({ length: cols }).map((_, cIdx) => {
            const qItem = p3[i + cIdx];
            const qNum = startNum + i + cIdx;
            return new TableCell({
              width: { size: colWidths[cIdx], type: WidthType.DXA },
              margins: { top: 20, bottom: 20, left: 60, right: 60 },
              verticalAlign: VerticalAlignTable.CENTER,
              children: [
                new Paragraph({
                  children: qItem
                    ? [
                        new TextRun({
                          text: `Câu ${qNum}: ........................`,
                          bold: true,
                          size: 19,
                          font: fontName,
                        }),
                      ]
                    : [new TextRun({ text: '', size: 19, font: fontName })],
                  spacing: { before: 0, after: 0 },
                }),
              ],
            });
          }),
        })
      );
    }
    children.push(
      new Paragraph({
        children: [new TextRun({ text: '', size: 4, font: fontName })],
        spacing: { before: 0, after: 40 },
      })
    );
    children.push(
      new Table({
        layout: TableLayoutType.FIXED,
        width: { size: AI_SHEET_CONTENT_W_DXA, type: WidthType.DXA },
        indent: { size: 0, type: WidthType.DXA },
        alignment: AlignmentType.CENTER,
        cellSpacing: { value: 0 },
        columnWidths: colWidths,
        borders: {
          top: medEdge,
          bottom: medEdge,
          left: boldEdge,
          right: boldEdge,
          insideHorizontal: thinEdge,
          insideVertical: thinEdge,
        },
        rows: shortRows,
      })
    );
  }
}

export function appendRegularAnswerSheetToDocxChildren(
  children: (Paragraph | Table)[],
  exam: Exam,
  orderedQuestions: Question[],
  fontName: string,
  baseSize: number,
  resolvedExamCode: string,
  cols: RegularSheetColumns = 3,
  includeEssayArea = true,
  sheetOpts?: {
    schoolName?: string;
    examHeaderTitle?: string;
    position?: AnswerSheetPosition;
    essaySpaceConfig?: Partial<EssaySpaceConfig>;
    aiSheetHeaderOptions?: Partial<AISheetHeaderOptions>;
  }
): void {
  const position: AnswerSheetPosition = sheetOpts?.position || 'bottom';
  const isTop = position === 'top';
  if (isTop) {
    appendAISheetPage1ToDocxChildren(
      children,
      exam,
      orderedQuestions,
      fontName,
      resolvedExamCode,
      sheetOpts?.aiSheetHeaderOptions
    );
    return;
  }

  const structure = buildRegularAnswerSheetStructure(
    exam,
    orderedQuestions,
    resolvedExamCode,
    cols,
    sheetOpts?.essaySpaceConfig
  );
  if (structure.totalQuestionCount === 0) return;

  const schoolLabel = (sheetOpts?.schoolName || getCachedSchoolConfig().schoolName).toUpperCase();
  const examLabel = (sheetOpts?.examHeaderTitle || exam.title || 'BÀI KIỂM TRA ĐỊNH KỲ').toUpperCase();
  const examTag = (exam.id || 'EXAM').replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase();
  const subSize = Math.max(18, baseSize - 3);
  const cellBorder = {
    top: { style: BorderStyle.SINGLE, size: 1, color: '94a3b8' },
    bottom: { style: BorderStyle.SINGLE, size: 1, color: '94a3b8' },
    left: { style: BorderStyle.SINGLE, size: 1, color: '94a3b8' },
    right: { style: BorderStyle.SINGLE, size: 1, color: '94a3b8' },
    insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: 'cbd5e1' },
    insideVertical: { style: BorderStyle.SINGLE, size: 1, color: 'cbd5e1' },
  };

  if (!isTop) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: '----------------------------------------------------------------------------------------------------',
            size: subSize - 2,
            color: '64748b',
            font: fontName,
          }),
        ],
        alignment: AlignmentType.CENTER,
        spacing: { before: 200, after: 100 },
      })
    );
  }

  // Header & Student Strip Table (all 8 metadata fields)
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: cellBorder,
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 70, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: schoolLabel,
                      bold: true,
                      size: subSize - 1,
                      color: '334155',
                      font: fontName,
                    }),
                  ],
                  spacing: { before: 30, after: 10 },
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: isTop
                        ? 'PHẦN A. PHIẾU TRẢ LỜI TRẮC NGHIỆM'
                        : 'PHIẾU TRẢ LỜI TRẮC NGHIỆM (DẠNG THÔNG THƯỜNG)',
                      bold: true,
                      size: baseSize - 1,
                      font: fontName,
                    }),
                  ],
                  spacing: { before: 20, after: 20 },
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `Kỳ thi: ${examLabel} · Môn: ${exam.subjectName || 'Chung'} (Khối ${exam.grade}) · Thời gian: ${exam.durationMinutes || 45} phút`,
                      italics: true,
                      size: subSize - 1,
                      color: '475569',
                      font: fontName,
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 30, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `MÃ ĐỀ: ${structure.examCode}`,
                      bold: true,
                      size: baseSize - 1,
                      font: fontName,
                    }),
                  ],
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 30, after: 10 },
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `ID Đề: ${examTag}`,
                      size: subSize - 2,
                      color: '475569',
                      font: fontName,
                    }),
                  ],
                  alignment: AlignmentType.CENTER,
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: 'ĐIỂM: .................',
                      bold: true,
                      size: subSize,
                      font: fontName,
                    }),
                  ],
                  alignment: AlignmentType.CENTER,
                }),
              ],
            }),
          ],
        }),
        new TableRow({
          children: [
            new TableCell({
              columnSpan: 2,
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: 'Họ và tên học sinh: ............................................   Lớp: ..................   Số báo danh: ..................',
                      size: subSize,
                      font: fontName,
                    }),
                  ],
                  spacing: { before: 40, after: 40 },
                }),
              ],
            }),
          ],
        }),
      ],
    })
  );

  // Part I: 2-3 compact columns
  if (structure.part1Items.length > 0) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `Phần I. Trắc nghiệm (${structure.part1Items.length} câu — chọn A, B, C hoặc D)`,
            bold: true,
            size: subSize,
            font: fontName,
          }),
        ],
        spacing: { before: 120, after: 60 },
      })
    );

    const colGroups = structure.part1Columns;
    const effectiveCols = Math.max(1, colGroups.length);
    const maxRows = Math.max(...colGroups.map((g) => g.length));
    const colWidthPct = 100 / effectiveCols;

    const p1Rows: TableRow[] = [];
    for (let r = 0; r < maxRows; r++) {
      p1Rows.push(
        new TableRow({
          children: colGroups.map((group) => {
            const item = group[r];
            return new TableCell({
              width: { size: colWidthPct, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  children: item
                    ? [
                        new TextRun({
                          text: `Câu ${String(item.questionNumber).padStart(2, '0')}:  `,
                          bold: true,
                          size: subSize,
                          font: fontName,
                        }),
                        new TextRun({
                          text: '(A)   (B)   (C)   (D)',
                          size: subSize,
                          font: fontName,
                        }),
                      ]
                    : [new TextRun({ text: '', size: subSize, font: fontName })],
                  spacing: { before: 30, after: 30 },
                }),
              ],
            });
          }),
        })
      );
    }

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: cellBorder,
        rows: p1Rows,
      })
    );
  }

  // Part II: True / False by a, b, c, d
  if (structure.part2Items.length > 0) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `Phần II. Trắc nghiệm Đúng / Sai (${structure.part2Items.length} câu — chọn Đ hoặc S cho mỗi ý a, b, c, d)`,
            bold: true,
            size: subSize,
            font: fontName,
          }),
        ],
        spacing: { before: 140, after: 60 },
      })
    );

    const p2Rows: TableRow[] = [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 16, type: WidthType.PERCENTAGE },
            children: [
              new Paragraph({
                children: [new TextRun({ text: 'Câu', bold: true, size: subSize, font: fontName })],
                alignment: AlignmentType.CENTER,
              }),
            ],
          }),
          ...(['Ý a)', 'Ý b)', 'Ý c)', 'Ý d)'] as const).map(
            (hdr) =>
              new TableCell({
                width: { size: 21, type: WidthType.PERCENTAGE },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: hdr, bold: true, size: subSize, font: fontName })],
                    alignment: AlignmentType.CENTER,
                  }),
                ],
              })
          ),
        ],
      }),
      ...structure.part2Items.map(
        (item) =>
          new TableRow({
            children: [
              new TableCell({
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `Câu ${item.questionNumber}`,
                        bold: true,
                        size: subSize,
                        font: fontName,
                      }),
                    ],
                    alignment: AlignmentType.CENTER,
                  }),
                ],
              }),
              ...item.subKeys.map(
                () =>
                  new TableCell({
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({ text: '(Đ)   (S)', size: subSize, font: fontName }),
                        ],
                        alignment: AlignmentType.CENTER,
                      }),
                    ],
                  })
              ),
            ],
          })
      ),
    ];

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: cellBorder,
        rows: p2Rows,
      })
    );
  }

  // Part III: Short Answer
  if (structure.part3ShortItems.length > 0) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `Phần III. Trả lời ngắn (${structure.part3ShortItems.length} câu — điền kết quả)`,
            bold: true,
            size: subSize,
            font: fontName,
          }),
        ],
        spacing: { before: 140, after: 60 },
      })
    );

    const shortCols = 2;
    const shortRows: TableRow[] = [];
    for (let i = 0; i < structure.part3ShortItems.length; i += shortCols) {
      const pair = [structure.part3ShortItems[i], structure.part3ShortItems[i + 1]];
      shortRows.push(
        new TableRow({
          children: pair.map(
            (item) =>
              new TableCell({
                width: { size: 50, type: WidthType.PERCENTAGE },
                children: [
                  new Paragraph({
                    children: item
                      ? [
                          new TextRun({
                            text: `Câu ${item.questionNumber}: ..............................................`,
                            bold: true,
                            size: subSize,
                            font: fontName,
                          }),
                        ]
                      : [new TextRun({ text: '', size: subSize, font: fontName })],
                    spacing: { before: 40, after: 40 },
                  }),
                ],
              })
          ),
        })
      );
    }

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: cellBorder,
        rows: shortRows,
      })
    );
  }

  // Part IV / III: Essay Answer Area (only when trailing; top placement renders writing space directly below each essay question)
  if (includeEssayArea && !isTop && structure.part4EssayItems.length > 0) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `${structure.essaySectionLabel}. Vùng làm bài Tự luận (${structure.part4EssayItems.length} câu)`,
            bold: true,
            size: subSize,
            font: fontName,
          }),
        ],
        spacing: { before: 140, after: 60 },
      })
    );

    const essayRows: TableRow[] = structure.part4EssayItems.map(
      (item) =>
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: 100, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `Bài làm Câu ${item.questionNumber} (${item.points} điểm):`,
                      bold: true,
                      size: subSize,
                      font: fontName,
                    }),
                  ],
                  spacing: { before: 40, after: 40 },
                }),
                ...Array.from({ length: item.writingLines || 4 }).map(
                  () =>
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: '................................................................................................................................................',
                          size: subSize,
                          color: '94a3b8',
                          font: fontName,
                        }),
                      ],
                      spacing: { before: 30, after: 30 },
                    })
                ),
              ],
            }),
          ],
        })
    );

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: cellBorder,
        rows: essayRows,
      })
    );
  }
}

/**
 * Builds native Microsoft Word (.docx) Blob for exam / keys / regular or OMR answer sheet
 */
export async function buildExamWordDocumentBlob(
  exam: Exam,
  questions: Question[],
  mode: WordExportMode | 'exam' | 'answers' | 'full' = 'exam_only',
  options: WordExportOptions = {}
): Promise<{ blob: Blob; fileName: string }> {
  // Normalize legacy mode arguments
  let normalizedMode: WordExportMode = 'exam_only';
  if (mode === 'exam' || mode === 'exam_only') normalizedMode = 'exam_only';
  else if (mode === 'answers' || mode === 'answers_only') normalizedMode = 'answers_only';
  else if (mode === 'full' || mode === 'full_combined') normalizedMode = 'full_combined';
  else if (mode === 'exam_with_key') normalizedMode = 'exam_with_key';
  else if (mode === 'exam_with_explanations') normalizedMode = 'exam_with_explanations';

  const schoolCfg = getCachedSchoolConfig();
  const resolvedFontRaw = options.fontFamily || 'Times New Roman';
  const fontName = resolvedFontRaw === 'Arial' ? 'Arial' : 'Times New Roman';
  const resolvedSchoolName = (options.schoolName || schoolCfg.schoolName).toUpperCase();
  const resolvedDepartmentName = (options.departmentName || schoolCfg.departmentName).toUpperCase();
  const resolvedExamCode = options.examCode || exam.examCode || exam.trialCode || `MĐ-${exam.grade || '10'}1`;

  const safeTitle = (exam.title || 'De_thi')
    .replace(/[^a-zA-Z0-9à-ỹÀ-Ỹ\s-_]/g, '')
    .trim()
    .replace(/\s+/g, '_');

  const part1Questions = questions.filter(q => getQuestionFourSection(q) === 1);
  const part2Questions = questions.filter(q => getQuestionFourSection(q) === 2);
  const part3Questions = questions.filter(q => getQuestionFourSection(q) === 3);
  const part4Questions = questions.filter(q => getQuestionFourSection(q) === 4);

  const resolvedSheetMode = resolveWordSheetMode(options);
  const sheetPosition: AnswerSheetPosition = options.sheetPosition || 'top';
  const essaySpaceConfig: Partial<EssaySpaceConfig> =
    options.essaySpaceConfig || DEFAULT_ESSAY_SPACE_CONFIG;
  const resolvedExamHeaderTitle = (
    options.examHeaderTitle || 'BÀI KIỂM TRA ĐÁNH GIÁ ĐỊNH KỲ'
  ).toUpperCase();
  const isTopAISheet =
    resolvedSheetMode === 'regular' &&
    normalizedMode !== 'answers_only' &&
    sheetPosition === 'top';
  const isTopSheetFlow =
    resolvedSheetMode !== 'none' &&
    normalizedMode !== 'answers_only' &&
    sheetPosition === 'top';

  const children: (Paragraph | Table)[] = [];
  const baseSize = options.fontSize || 22; // 11pt

  // ==================== 1. HEADER (SCHOOL / EXAM INFO) ====================
  if (normalizedMode !== 'answers_only') {
    if (isTopAISheet) {
      appendAISheetPage1ToDocxChildren(
        children,
        exam,
        questions,
        fontName,
        resolvedExamCode,
        options.aiSheetHeaderOptions
      );
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          keepNext: true,
          children: [
            new TextRun({
              text: AI_SHEET_DIVIDER_TEXT,
              bold: true,
              size: 20,
              color: '0f172a',
              font: fontName,
            }),
          ],
          spacing: { before: 120, after: 80 },
        })
      );
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          keepNext: true,
          children: [
            new TextRun({
              text: `${exam.title.toUpperCase()} — Môn: ${exam.subjectName || 'Chung'} — Thời gian: ${exam.durationMinutes || 45} phút`,
              bold: true,
              size: baseSize,
              color: '0f172a',
              font: fontName,
            }),
          ],
          spacing: { before: 20, after: 100 },
        })
      );
    } else {
      if (isTopSheetFlow) {
        children.push(
          new Paragraph({
            keepNext: true,
            children: [
              new TextRun({
                text: `PHẦN B. NỘI DUNG ĐỀ THI (MÃ ĐỀ: ${resolvedExamCode})`,
                bold: true,
                size: baseSize + 1,
                color: '1e3a8a',
                font: fontName,
              }),
            ],
            spacing: { before: 80, after: 100 },
            heading: HeadingLevel.HEADING_2,
          })
        );
      }

      const headerTable = new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.NONE },
          bottom: { style: BorderStyle.NONE },
          left: { style: BorderStyle.NONE },
          right: { style: BorderStyle.NONE },
          insideHorizontal: { style: BorderStyle.NONE },
          insideVertical: { style: BorderStyle.NONE }
        },
        rows: [
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                width: { size: 50, type: WidthType.PERCENTAGE },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({ text: resolvedDepartmentName, bold: true, size: baseSize - 1, font: fontName }),
                    ],
                    alignment: AlignmentType.CENTER
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({ text: resolvedSchoolName, bold: true, size: baseSize, font: fontName }),
                    ],
                    alignment: AlignmentType.CENTER
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({ text: `Mã đề thi: ${resolvedExamCode}`, bold: true, size: baseSize - 2, font: fontName }),
                    ],
                    alignment: AlignmentType.CENTER
                  })
                ]
              }),
              new TableCell({
                width: { size: 50, type: WidthType.PERCENTAGE },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({ text: resolvedExamHeaderTitle, bold: true, size: baseSize, font: fontName }),
                    ],
                    alignment: AlignmentType.CENTER
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({ text: `MÔN: ${(exam.subjectName || 'CHUNG').toUpperCase()}`, bold: true, size: baseSize, font: fontName }),
                    ],
                    alignment: AlignmentType.CENTER
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `Khối: ${exam.grade || '10'} - Thời gian: ${exam.durationMinutes || 45} phút`,
                        italics: true,
                        size: baseSize - 2,
                        font: fontName
                      }),
                    ],
                    alignment: AlignmentType.CENTER
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `(Không kể thời gian phát đề)`,
                        italics: true,
                        size: baseSize - 4,
                        font: fontName
                      }),
                    ],
                    alignment: AlignmentType.CENTER
                  })
                ]
              })
            ]
          })
        ]
      });

      children.push(headerTable);

      // Exam title
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: exam.title.toUpperCase(), bold: true, size: baseSize + 4, color: '1e3a8a', font: fontName })
          ],
          alignment: AlignmentType.CENTER,
          spacing: { before: 180, after: 100 }
        })
      );

      // Student identification box (skipped when Phần A top sheet already carries student details)
      if (options.includeStudentBox !== false && !isTopSheetFlow) {
        const studentBox = new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 1, color: 'cbd5e1' },
            bottom: { style: BorderStyle.SINGLE, size: 1, color: 'cbd5e1' },
            left: { style: BorderStyle.SINGLE, size: 1, color: 'cbd5e1' },
            right: { style: BorderStyle.SINGLE, size: 1, color: 'cbd5e1' },
            insideHorizontal: { style: BorderStyle.NONE },
            insideVertical: { style: BorderStyle.NONE }
          },
          rows: [
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: 70, type: WidthType.PERCENTAGE },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({ text: 'Họ và tên thí sinh: ..........................................................................', size: baseSize - 2, font: fontName }),
                      ],
                      spacing: { before: 60, after: 60 }
                    }),
                    new Paragraph({
                      children: [
                        new TextRun({ text: 'Lớp: .................................... Số báo danh: .................................', size: baseSize - 2, font: fontName }),
                      ],
                      spacing: { before: 60, after: 60 }
                    })
                  ]
                }),
                new TableCell({
                  width: { size: 30, type: WidthType.PERCENTAGE },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({ text: 'MÃ ĐỀ THI:', bold: true, size: baseSize - 2, font: fontName }),
                      ],
                      alignment: AlignmentType.CENTER,
                      spacing: { before: 60 }
                    }),
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: resolvedExamCode,
                          bold: true,
                          size: baseSize + 2,
                          color: '0f172a',
                          font: fontName
                        }),
                      ],
                      alignment: AlignmentType.CENTER,
                      spacing: { after: 60 }
                    })
                  ]
                })
              ]
            })
          ]
        });

        children.push(studentBox);
        children.push(new Paragraph({ spacing: { after: 160 } }));
      }
    }

    // ==================== PART I: MULTIPLE CHOICE ====================
    if (part1Questions.length > 0) {
      children.push(
        new Paragraph({
          keepNext: true,
          children: [
            new TextRun({
              text: isTopAISheet
                ? `PHẦN I. Trắc nghiệm nhiều phương án lựa chọn (Câu 1 đến Câu ${part1Questions.length})`
                : 'PHẦN I. CÂU HỎI TRẮC NGHIỆM NHIỀU PHƯƠNG ÁN LỰA CHỌN',
              bold: true,
              size: baseSize,
              color: '0f172a',
              font: fontName
            })
          ],
          spacing: { before: 120, after: 60 },
          heading: HeadingLevel.HEADING_2
        })
      );
      if (!isTopAISheet) {
        children.push(
          new Paragraph({
            keepNext: true,
            children: [
              new TextRun({
                text: `Thí sinh trả lời từ câu 1 đến câu ${part1Questions.length}. Mỗi câu hỏi thí sinh chỉ chọn một phương án trả lời đúng duy nhất.`,
                italics: true,
                size: baseSize - 2,
                color: '475569',
                font: fontName
              })
            ],
            spacing: { after: 100 }
          })
        );
      }

      for (let idx = 0; idx < part1Questions.length; idx++) {
        const q = part1Questions[idx];
        const qNum = idx + 1;
        await appendQuestionPromptWithBlocks(children, qNum, q.prompt, fontName, baseSize, {
          points: q.points,
          imageUrl: q.imageUrl,
          keepNext: true,
        });

        await appendPart1OptionsCompactToDocx(children, q, normalizedMode, fontName, baseSize);

        if (normalizedMode === 'exam_with_explanations' && q.explanation) {
          const expRuns = parseTextToDocxRuns(q.explanation, { size: baseSize - 2, italics: true, color: '0f766e', font: fontName });
          children.push(
            new Paragraph({
              children: [
                new TextRun({ text: '   ➜ Lời giải chi tiết: ', bold: true, size: baseSize - 2, color: '0f766e', font: fontName }),
                ...expRuns
              ],
              spacing: { before: 60, after: 100 }
            })
          );
        }
      }
    }

    // ==================== PART II: TRUE / FALSE ====================
    if (part2Questions.length > 0) {
      const p2StartNum = isTopAISheet ? part1Questions.length + 1 : 1;
      const p2EndNum = p2StartNum + part2Questions.length - 1;
      children.push(
        new Paragraph({
          keepNext: true,
          children: [
            new TextRun({
              text: isTopAISheet
                ? `PHẦN II. Trắc nghiệm Đúng / Sai (Câu ${p2StartNum} đến Câu ${p2EndNum})`
                : 'PHẦN II. CÂU HỎI TRẮC NGHIỆM ĐÚNG / SAI',
              bold: true,
              size: baseSize,
              color: '0f172a',
              font: fontName
            })
          ],
          spacing: { before: 180, after: 60 },
          heading: HeadingLevel.HEADING_2
        })
      );
      if (!isTopAISheet) {
        children.push(
          new Paragraph({
            keepNext: true,
            children: [
              new TextRun({
                text: `Thí sinh trả lời từ câu ${p2StartNum} đến câu ${p2EndNum}. Trong mỗi ý a), b), c), d) ở mỗi câu, thí sinh chọn Đúng hoặc Sai.`,
                italics: true,
                size: baseSize - 2,
                color: '475569',
                font: fontName
              })
            ],
            spacing: { after: 100 }
          })
        );
      }

      for (let idx = 0; idx < part2Questions.length; idx++) {
        const q = part2Questions[idx];
        const qNum = p2StartNum + idx;
        await appendQuestionPromptWithBlocks(children, qNum, q.prompt, fontName, baseSize, {
          points: q.points,
          imageUrl: q.imageUrl,
          keepNext: true,
        });

        const subList = q.subQuestions || [];
        subList.forEach((sub, sIdx) => {
          const isKeyMode = normalizedMode === 'exam_with_key' || normalizedMode === 'exam_with_explanations';
          const subMathRuns = parseTextToDocxRuns(sub.text, { size: baseSize - 1, font: fontName });

          children.push(
            new Paragraph({
              keepNext: sIdx < subList.length - 1,
              children: [
                new TextRun({ text: `   ${sub.key}) `, bold: true, size: baseSize - 1, font: fontName }),
                ...subMathRuns,
                ...(isKeyMode ? [
                  new TextRun({ 
                    text: sub.correct ? '  ➜ [ĐÚNG]' : '  ➜ [SAI]', 
                    bold: true, 
                    size: baseSize - 2, 
                    color: sub.correct ? '047857' : 'b91c1c',
                    font: fontName
                  })
                ] : [])
              ],
              spacing: { after: 40 }
            })
          );
        });

        if (normalizedMode === 'exam_with_explanations' && q.explanation) {
          const expRuns = parseTextToDocxRuns(q.explanation, { size: baseSize - 2, italics: true, color: '0f766e', font: fontName });
          children.push(
            new Paragraph({
              children: [
                new TextRun({ text: '   ➜ Lời giải chi tiết: ', bold: true, size: baseSize - 2, color: '0f766e', font: fontName }),
                ...expRuns
              ],
              spacing: { before: 60, after: 100 }
            })
          );
        }
      }
    }

    // ==================== PART III: SHORT ANSWER ====================
    if (part3Questions.length > 0) {
      const p3StartNum = isTopAISheet ? part1Questions.length + part2Questions.length + 1 : 1;
      const p3EndNum = p3StartNum + part3Questions.length - 1;
      children.push(
        new Paragraph({
          keepNext: true,
          children: [
            new TextRun({
              text: isTopAISheet
                ? `PHẦN III. Trắc nghiệm trả lời ngắn (Câu ${p3StartNum} đến Câu ${p3EndNum})`
                : 'PHẦN III. CÂU HỎI TRẮC NGHIỆM TRẢ LỜI NGẮN',
              bold: true,
              size: baseSize,
              color: '0f172a',
              font: fontName
            })
          ],
          spacing: { before: 180, after: 60 },
          heading: HeadingLevel.HEADING_2
        })
      );
      if (!isTopAISheet) {
        children.push(
          new Paragraph({
            keepNext: true,
            children: [
              new TextRun({
                text: `Thí sinh trả lời từ câu ${p3StartNum} đến câu ${p3EndNum}. Điền câu trả lời ngắn hoặc kết quả tính toán vào phiếu trả lời.`,
                italics: true,
                size: baseSize - 2,
                color: '475569',
                font: fontName
              })
            ],
            spacing: { after: 100 }
          })
        );
      }

      for (let idx = 0; idx < part3Questions.length; idx++) {
        const q = part3Questions[idx];
        const qNum = p3StartNum + idx;
        await appendQuestionPromptWithBlocks(children, qNum, q.prompt, fontName, baseSize, {
          points: q.points,
          imageUrl: q.imageUrl,
          keepNext: normalizedMode === 'exam_with_key' || normalizedMode === 'exam_with_explanations',
        });

        if (normalizedMode === 'exam_with_key' || normalizedMode === 'exam_with_explanations') {
          const answers = q.acceptableAnswers?.length ? q.acceptableAnswers.join(' hoặc ') : (q.correctOption || 'Theo hướng dẫn');
          children.push(
            new Paragraph({
              children: [
                new TextRun({ text: '   ➜ Đáp án chấp nhận: ', bold: true, size: baseSize - 2, color: '047857', font: fontName }),
                new TextRun({ text: answers, bold: true, size: baseSize - 1, color: '047857', font: fontName })
              ],
              spacing: { after: 40 }
            })
          );
        }

        if (normalizedMode === 'exam_with_explanations' && q.explanation) {
          const expRuns = parseTextToDocxRuns(q.explanation, { size: baseSize - 2, italics: true, color: '0f766e', font: fontName });
          children.push(
            new Paragraph({
              children: [
                new TextRun({ text: '   ➜ Lời giải chi tiết: ', bold: true, size: baseSize - 2, color: '0f766e', font: fontName }),
                ...expRuns
              ],
              spacing: { before: 60, after: 100 }
            })
          );
        }
      }
    }

    // ==================== PART IV: ESSAY ====================
    if (part4Questions.length > 0) {
      children.push(
        new Paragraph({
          keepNext: true,
          children: [
            new TextRun({
              text: isTopAISheet
                ? `${part3Questions.length > 0 ? 'PHẦN IV' : 'PHẦN III'}. Tự luận (Trình bày bài làm vào phần trống dưới đây)`
                : `${part3Questions.length > 0 ? 'PHẦN IV' : 'PHẦN III'}. CÂU HỎI TỰ LUẬN`,
              bold: true,
              size: baseSize,
              color: '0f172a',
              font: fontName
            })
          ],
          spacing: { before: 180, after: 60 },
          heading: HeadingLevel.HEADING_2
        })
      );

      for (let idx = 0; idx < part4Questions.length; idx++) {
        const q = part4Questions[idx];
        const qNum = idx + 1;
        await appendQuestionPromptWithBlocks(children, qNum, q.prompt, fontName, baseSize, {
          points: q.points ?? getDefaultPointsForQuestionType('essay'),
          imageUrl: q.imageUrl,
          keepNext: true,
        });

        if (normalizedMode === 'exam_only' || normalizedMode === 'full_combined') {
          appendEssayWritingSpaceToDocx(children, q, idx, fontName, baseSize, essaySpaceConfig);
        }

        if (normalizedMode === 'exam_with_explanations') {
          if (q.sampleAnswer) {
            const ansRuns = parseTextToDocxRuns(q.sampleAnswer, { size: baseSize - 2, color: '047857', font: fontName });
            children.push(
              new Paragraph({
                children: [
                  new TextRun({ text: '   • Hướng dẫn giải mẫu: ', bold: true, size: baseSize - 2, color: '047857', font: fontName }),
                  ...ansRuns
                ],
                spacing: { after: 40 }
              })
            );
          }
          if (q.rubric) {
            children.push(
              new Paragraph({
                children: [
                  new TextRun({ text: '   • Biểu điểm chi tiết: ', bold: true, size: baseSize - 2, color: '1e3a8a', font: fontName }),
                  new TextRun({ text: stripCommentsAndHtml(q.rubric), size: baseSize - 2, color: '475569', font: fontName })
                ],
                spacing: { after: 60 }
              })
            );
          }
        }
      }
    }

    // End of exam marker
    children.push(
      new Paragraph({
        children: [
          new TextRun({ text: `---------- HẾT (Mã đề ${resolvedExamCode}) ----------`, bold: true, size: baseSize - 2, font: fontName })
        ],
        alignment: AlignmentType.CENTER,
        spacing: { before: 260, after: 200 }
      })
    );
  }

  // ==================== 2. SEPARATE OR COMBINED ANSWER KEY TABLES ====================
  if (normalizedMode === 'answers_only' || normalizedMode === 'full_combined') {
    if (normalizedMode === 'full_combined') {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }

    // Answer Key Header
    children.push(
      new Paragraph({
        children: [
          new TextRun({ text: 'BẢNG ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM CHÍNH THỨC', bold: true, size: baseSize + 3, color: '047857', font: fontName })
        ],
        alignment: AlignmentType.CENTER,
        spacing: { before: 160, after: 80 }
      })
    );

    children.push(
      new Paragraph({
        children: [
          new TextRun({ text: `ĐỀ THI: ${exam.title.toUpperCase()}`, bold: true, size: baseSize, color: '1e3a8a', font: fontName })
        ],
        alignment: AlignmentType.CENTER,
        spacing: { after: 180 }
      })
    );

    // Bảng đáp án Phần I
    if (part1Questions.length > 0) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: '1. BẢNG ĐÁP ÁN PHẦN I (TRẮC NGHIỆM NHIỀU LỰA CHỌN)', bold: true, size: baseSize, color: '1e3a8a', font: fontName })
          ],
          spacing: { before: 140, after: 80 }
        })
      );

      const tableRows: TableRow[] = [];
      const chunkSize = 10;
      for (let i = 0; i < part1Questions.length; i += chunkSize) {
        const chunk = part1Questions.slice(i, i + chunkSize);
        
        // Row 1: Câu
        tableRows.push(
          new TableRow({
            children: chunk.map((_, cIdx) => 
              new TableCell({
                children: [new Paragraph({ children: [new TextRun({ text: `Câu ${i + cIdx + 1}`, bold: true, size: baseSize - 3 })], alignment: AlignmentType.CENTER })],
                width: { size: 100 / chunkSize, type: WidthType.PERCENTAGE }
              })
            )
          })
        );

        // Row 2: Đáp án (không tự điền đáp án giả khi chưa thiết lập)
        tableRows.push(
          new TableRow({
            children: chunk.map(q => 
              new TableCell({
                children: [new Paragraph({ children: [new TextRun({ text: q.correctOption || '---', bold: true, color: q.correctOption ? '047857' : '94a3b8', size: baseSize - 1, font: fontName })], alignment: AlignmentType.CENTER })],
                width: { size: 100 / chunkSize, type: WidthType.PERCENTAGE }
              })
            )
          })
        );
      }

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: tableRows
        })
      );
      children.push(new Paragraph({ spacing: { after: 160 } }));
    }

    // Bảng đáp án Phần II
    if (part2Questions.length > 0) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: '2. BẢNG ĐÁP ÁN PHẦN II (ĐÚNG / SAI)', bold: true, size: baseSize, color: '1e3a8a', font: fontName })
          ],
          spacing: { before: 140, after: 80 }
        })
      );

      const tfRows: TableRow[] = [
        new TableRow({
          children: [
            new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Câu', bold: true, size: baseSize - 3 })], alignment: AlignmentType.CENTER })], width: { size: 20, type: WidthType.PERCENTAGE } }),
            new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Ý a)', bold: true, size: baseSize - 3 })], alignment: AlignmentType.CENTER })], width: { size: 20, type: WidthType.PERCENTAGE } }),
            new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Ý b)', bold: true, size: baseSize - 3 })], alignment: AlignmentType.CENTER })], width: { size: 20, type: WidthType.PERCENTAGE } }),
            new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Ý c)', bold: true, size: baseSize - 3 })], alignment: AlignmentType.CENTER })], width: { size: 20, type: WidthType.PERCENTAGE } }),
            new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Ý d)', bold: true, size: baseSize - 3 })], alignment: AlignmentType.CENTER })], width: { size: 20, type: WidthType.PERCENTAGE } }),
          ]
        })
      ];

      part2Questions.forEach((q, idx) => {
        const subList = q.subQuestions || [];
        const findVal = (k: string) => {
          const item = subList.find(s => s.key === k);
          return item ? (item.correct ? 'Đ' : 'S') : '-';
        };

        tfRows.push(
          new TableRow({
            children: [
              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `Câu ${idx + 1}`, bold: true, size: baseSize - 3 })], alignment: AlignmentType.CENTER })] }),
              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: findVal('a'), bold: true, color: findVal('a') === 'Đ' ? '047857' : 'b91c1c', size: baseSize - 1 })], alignment: AlignmentType.CENTER })] }),
              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: findVal('b'), bold: true, color: findVal('b') === 'Đ' ? '047857' : 'b91c1c', size: baseSize - 1 })], alignment: AlignmentType.CENTER })] }),
              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: findVal('c'), bold: true, color: findVal('c') === 'Đ' ? '047857' : 'b91c1c', size: baseSize - 1 })], alignment: AlignmentType.CENTER })] }),
              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: findVal('d'), bold: true, color: findVal('d') === 'Đ' ? '047857' : 'b91c1c', size: baseSize - 1 })], alignment: AlignmentType.CENTER })] }),
            ]
          })
        );
      });

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: tfRows
        })
      );
      children.push(new Paragraph({ spacing: { after: 160 } }));
    }

    // Bảng đáp án Phần III
    if (part3Questions.length > 0) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: '3. BẢNG ĐÁP ÁN PHẦN III (TRẢ LỜI NGẮN)', bold: true, size: baseSize, color: '1e3a8a', font: fontName })
          ],
          spacing: { before: 140, after: 80 }
        })
      );

      const p3Rows: TableRow[] = [
        new TableRow({
          children: [
            new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Câu', bold: true, size: baseSize - 3 })], alignment: AlignmentType.CENTER })], width: { size: 20, type: WidthType.PERCENTAGE } }),
            new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Đáp án chấp nhận / Kết quả', bold: true, size: baseSize - 3 })] })], width: { size: 80, type: WidthType.PERCENTAGE } }),
          ]
        })
      ];

      part3Questions.forEach((q, idx) => {
        const answers = (q.acceptableAnswers && q.acceptableAnswers.length > 0)
          ? q.acceptableAnswers.join(' hoặc ')
          : (q.correctOption || q.sampleAnswer || 'Theo hướng dẫn chấm');

        p3Rows.push(
          new TableRow({
            children: [
              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `Câu ${idx + 1}`, bold: true, size: baseSize - 3 })], alignment: AlignmentType.CENTER })] }),
              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: answers, bold: true, color: '047857', size: baseSize - 2 })] })] }),
            ]
          })
        );
      });

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: p3Rows
        })
      );
      children.push(new Paragraph({ spacing: { after: 160 } }));
    }

    // Phần IV Hướng dẫn chấm tự luận
    if (part4Questions.length > 0) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: '4. HƯỚNG DẪN CHẤM PHẦN IV (TỰ LUẬN)', bold: true, size: baseSize, color: '1e3a8a', font: fontName })
          ],
          spacing: { before: 140, after: 80 }
        })
      );

      part4Questions.forEach((q, idx) => {
        children.push(
          new Paragraph({
            children: [
              new TextRun({ text: `Câu ${idx + 1} (${q.points ?? getDefaultPointsForQuestionType('essay')} điểm): `, bold: true, size: baseSize - 1, color: '0f172a', font: fontName }),
              ...parseTextToDocxRuns(q.prompt, { size: baseSize - 1, font: fontName })
            ],
            spacing: { before: 100, after: 40 }
          })
        );

        if (q.sampleAnswer) {
          children.push(
            new Paragraph({
              children: [
                new TextRun({ text: '   • Lời giải mẫu: ', bold: true, size: baseSize - 2, color: '047857', font: fontName }),
                ...parseTextToDocxRuns(q.sampleAnswer, { size: baseSize - 2, color: '047857', font: fontName })
              ],
              spacing: { after: 40 }
            })
          );
        }

        if (q.rubric) {
          children.push(
            new Paragraph({
              children: [
                new TextRun({ text: '   • Biểu điểm chi tiết: ', bold: true, size: baseSize - 2, color: '1e3a8a', font: fontName }),
                new TextRun({ text: stripCommentsAndHtml(q.rubric), size: baseSize - 2, color: '475569', font: fontName })
              ],
              spacing: { after: 60 }
            })
          );
        }
      });
    }
  }

  // Trailing Regular Answer Sheet when sheetPosition === 'bottom'
  if (
    resolvedSheetMode === 'regular' &&
    sheetPosition === 'bottom' &&
    normalizedMode !== 'answers_only'
  ) {
    appendRegularAnswerSheetToDocxChildren(
      children,
      exam,
      questions,
      fontName,
      baseSize,
      resolvedExamCode,
      options.regularSheetCols || 3,
      options.includeEssayArea !== false,
      {
        schoolName: resolvedSchoolName,
        examHeaderTitle: resolvedExamHeaderTitle,
        position: 'bottom',
        essaySpaceConfig,
      }
    );
  }

  const sections: any[] = [
    {
      properties: {
        page: {
          size: {
            width: AI_SHEET_PAGE_W_DXA,
            height: AI_SHEET_PAGE_H_DXA,
          },
          margin: {
            top: AI_SHEET_MARGIN_TB_DXA,
            bottom: AI_SHEET_MARGIN_TB_DXA,
            left: AI_SHEET_MARGIN_LR_DXA,
            right: AI_SHEET_MARGIN_LR_DXA,
          },
        },
      },
      children,
    },
  ];

  // Optional 1:1 A4/A5 OMR Answer Sheet section (placed at Top when sheetPosition === 'top', or Trailing when 'bottom')
  if (
    (resolvedSheetMode === 'omr_attached' || resolvedSheetMode === 'omr_separate') &&
    normalizedMode !== 'answers_only' &&
    typeof document !== 'undefined'
  ) {
    const omrTpl: OMRTemplateConfig = options.omrTemplate || {
      ...createDefaultOMRTemplate(exam, questions),
      schoolName: resolvedSchoolName,
      fontFamily: fontName,
    };
    const paperSize = omrTpl.sheetLayout?.paperSize || 'A4';
    const pxW = paperSize === 'A5' ? 1480 : 2100;
    const pxH = paperSize === 'A5' ? 2100 : 2970;
    const pageTransformW = paperSize === 'A5' ? 559 : 794;
    const pageTransformH = paperSize === 'A5' ? 794 : 1123;

    const svgMarkup = renderToStaticMarkup(
      React.createElement(OMRSheetSvg, {
        template: omrTpl,
        prefill: {
          examCode: resolvedExamCode.replace(/\D/g, '').slice(-3) || '101',
          preFillExamCodeBubbles: Boolean(options.preFillExamCodeBubbles ?? true),
          durationMinutes: exam.durationMinutes,
          examSessionLabel: resolvedExamHeaderTitle,
        },
      })
    );
    const pngDataUrl = await renderSvgMarkupToPngDataUrl(svgMarkup, pxW, pxH);
    const pngBytes = dataUrlToUint8ArrayDocx(pngDataUrl);

    const omrSection = {
      properties: {
        page: {
          size: {
            width: paperSize === 'A5' ? 8391 : 11906,
            height: paperSize === 'A5' ? 11906 : 16838,
          },
          margin: { top: 0, bottom: 0, left: 0, right: 0, header: 0, footer: 0 },
        },
      },
      children: [
        new Paragraph({
          spacing: { before: 0, after: 0 },
          children: [
            new ImageRun({
              type: 'png',
              data: pngBytes,
              transformation: { width: pageTransformW, height: pageTransformH },
            }),
          ],
        }),
      ],
    };

    if (sheetPosition === 'top') {
      sections.unshift(omrSection);
    } else {
      sections.push(omrSection);
    }
  }

  // Build Word document with consistent Windows/Word Unicode font
  const doc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: fontName,
            size: baseSize,
            color: '0f172a',
          },
        },
      },
    },
    sections,
  });

  // Pack to Blob
  const blob = await Packer.toBlob(doc);
  const fileSuffix = normalizedMode === 'answers_only' 
    ? 'Dap_an' 
    : normalizedMode === 'full_combined' 
    ? 'De_thi_va_Dap_an' 
    : normalizedMode === 'exam_with_key'
    ? 'De_thi_co_Dap_an'
    : normalizedMode === 'exam_with_explanations'
    ? 'De_thi_kem_Loi_giai'
    : resolvedSheetMode === 'regular'
    ? 'De_thi_kem_Phieu_thuong'
    : resolvedSheetMode === 'omr_attached' || resolvedSheetMode === 'omr_separate'
    ? 'De_thi_kem_Phieu_OMR'
    : 'De_thi';

  const fileName = `${fileSuffix}_${safeTitle}_${new Date().toISOString().slice(0, 10)}.docx`;
  return { blob, fileName };
}

/**
 * Builds a single multi-section Word (.docx) bundle across multiple exam codes.
 * When sheetMode === 'omr_separate', outputs ALL Exam sections first, followed by ALL 1:1 OMR sheet sections.
 */
export async function buildMultiCodeBundleWordBlob(params: {
  exam: Exam;
  questions: Question[];
  codes: string[];
  sheetMode: AnswerSheetAttachmentMode;
  sheetPosition?: AnswerSheetPosition;
  regularSheetCols?: RegularSheetColumns;
  includeEssayArea?: boolean;
  essaySpaceConfig?: Partial<EssaySpaceConfig>;
  aiSheetHeaderOptions?: Partial<AISheetHeaderOptions>;
  includeAnswerKeyAtEnd?: boolean;
  schoolName?: string;
  departmentName?: string;
  examHeaderTitle?: string;
  fontFamily?: 'Arial' | 'Times New Roman';
  fontSize?: number;
  omrTemplate?: OMRTemplateConfig;
  preFillExamCodeBubbles?: boolean;
}): Promise<{ blob: Blob; fileName: string }> {
  const {
    exam,
    questions,
    codes,
    sheetMode,
    sheetPosition = 'top',
    regularSheetCols = 3,
    includeEssayArea = true,
    essaySpaceConfig = DEFAULT_ESSAY_SPACE_CONFIG,
    aiSheetHeaderOptions,
    includeAnswerKeyAtEnd = false,
    schoolName,
    departmentName,
    examHeaderTitle,
    fontFamily,
    fontSize = 22,
    omrTemplate,
    preFillExamCodeBubbles = true,
  } = params;

  const schoolCfg = getCachedSchoolConfig();
  const resolvedFont = (fontFamily || 'Times New Roman') === 'Arial'
    ? 'Arial'
    : 'Times New Roman';
  const targetCodes = codes.length > 0 ? codes : [exam.examCode || exam.trialCode || '101'];
  const resolvedDept = (departmentName || schoolCfg.departmentName).toUpperCase();
  const resolvedSchool = (schoolName || schoolCfg.schoolName).toUpperCase();
  const resolvedHeaderTitle = (examHeaderTitle || 'BÀI KIỂM TRA ĐÁNH GIÁ ĐỊNH KỲ').toUpperCase();
  const isTopFlow = sheetMode !== 'none' && sheetPosition === 'top';
  const isTopAISheetBundle = sheetMode === 'regular' && sheetPosition === 'top';

  const examMarginProps = {
    page: {
      size: {
        width: AI_SHEET_PAGE_W_DXA,
        height: AI_SHEET_PAGE_H_DXA,
      },
      margin: {
        top: AI_SHEET_MARGIN_TB_DXA,
        bottom: AI_SHEET_MARGIN_TB_DXA,
        left: AI_SHEET_MARGIN_LR_DXA,
        right: AI_SHEET_MARGIN_LR_DXA,
      },
    },
  };

  const buildOmrSectionForCode = async (code: string) => {
    const omrTpl: OMRTemplateConfig = omrTemplate || {
      ...createDefaultOMRTemplate(exam, questions),
      schoolName: resolvedSchool,
      fontFamily: resolvedFont,
    };
    const paperSize = omrTpl.sheetLayout?.paperSize || 'A4';
    const pxW = paperSize === 'A5' ? 1480 : 2100;
    const pxH = paperSize === 'A5' ? 2100 : 2970;
    const pageTransformW = paperSize === 'A5' ? 559 : 794;
    const pageTransformH = paperSize === 'A5' ? 794 : 1123;
    const svgMarkup = renderToStaticMarkup(
      React.createElement(OMRSheetSvg, {
        template: { ...omrTpl, fontFamily: resolvedFont },
        prefill: {
          examCode: code.replace(/\D/g, '').slice(-3) || '101',
          preFillExamCodeBubbles,
          durationMinutes: exam.durationMinutes,
          examSessionLabel: resolvedHeaderTitle,
        },
      })
    );
    const pngDataUrl = await renderSvgMarkupToPngDataUrl(svgMarkup, pxW, pxH);
    const pngBytes = dataUrlToUint8ArrayDocx(pngDataUrl);

    return {
      properties: {
        page: {
          size: {
            width: paperSize === 'A5' ? 8391 : 11906,
            height: paperSize === 'A5' ? 11906 : 16838,
          },
          margin: { top: 0, bottom: 0, left: 0, right: 0, header: 0, footer: 0 },
        },
      },
      children: [
        new Paragraph({
          spacing: { before: 0, after: 0 },
          children: [
            new ImageRun({
              type: 'png',
              data: pngBytes,
              transformation: { width: pageTransformW, height: pageTransformH },
            }),
          ],
        }),
      ],
    };
  };

  const allSections: any[] = [];

  const buildExamOnlySection = async (code: string, includeRegular: boolean) => {
    const { p1, p2, p3, p4 } = resolveOrderedExamQuestionsByCode(exam, questions, code);
    const orderedQs = [...p1, ...p2, ...p3, ...p4];
    const secChildren: (Paragraph | Table)[] = [];

    if (includeRegular && sheetPosition === 'top') {
      appendAISheetPage1ToDocxChildren(
        secChildren,
        exam,
        orderedQs,
        resolvedFont,
        code,
        aiSheetHeaderOptions
      );
      secChildren.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          keepNext: true,
          children: [
            new TextRun({
              text: AI_SHEET_DIVIDER_TEXT,
              bold: true,
              size: 20,
              color: '0f172a',
              font: resolvedFont,
            }),
          ],
          spacing: { before: 120, after: 80 },
        })
      );
      secChildren.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          keepNext: true,
          children: [
            new TextRun({
              text: `${exam.title.toUpperCase()} — Môn: ${exam.subjectName || 'Chung'} — Thời gian: ${exam.durationMinutes || 45} phút`,
              bold: true,
              size: fontSize,
              color: '0f172a',
              font: resolvedFont,
            }),
          ],
          spacing: { before: 20, after: 100 },
        })
      );
    } else {
      if (isTopFlow) {
        secChildren.push(
          new Paragraph({
            keepNext: true,
            children: [
              new TextRun({
                text: `PHẦN B. NỘI DUNG ĐỀ THI (MÃ ĐỀ: ${code})`,
                bold: true,
                size: fontSize + 1,
                color: '1e3a8a',
                font: resolvedFont,
              }),
            ],
            spacing: { before: 80, after: 100 },
            heading: HeadingLevel.HEADING_2,
          })
        );
      }

      secChildren.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.NONE },
            bottom: { style: BorderStyle.NONE },
            left: { style: BorderStyle.NONE },
            right: { style: BorderStyle.NONE },
            insideHorizontal: { style: BorderStyle.NONE },
            insideVertical: { style: BorderStyle.NONE },
          },
          rows: [
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: 50, type: WidthType.PERCENTAGE },
                  children: [
                    new Paragraph({
                      children: [new TextRun({ text: resolvedDept, bold: true, size: fontSize - 1, font: resolvedFont })],
                      alignment: AlignmentType.CENTER,
                    }),
                    new Paragraph({
                      children: [new TextRun({ text: resolvedSchool, bold: true, size: fontSize, font: resolvedFont })],
                      alignment: AlignmentType.CENTER,
                    }),
                    new Paragraph({
                      children: [new TextRun({ text: `Mã đề thi: ${code}`, bold: true, size: fontSize - 2, font: resolvedFont })],
                      alignment: AlignmentType.CENTER,
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: 50, type: WidthType.PERCENTAGE },
                  children: [
                    new Paragraph({
                      children: [new TextRun({ text: resolvedHeaderTitle, bold: true, size: fontSize, font: resolvedFont })],
                      alignment: AlignmentType.CENTER,
                    }),
                    new Paragraph({
                      children: [new TextRun({ text: `MÔN: ${(exam.subjectName || 'CHUNG').toUpperCase()} – KHỐI ${exam.grade || '10'}`, bold: true, size: fontSize - 1, font: resolvedFont })],
                      alignment: AlignmentType.CENTER,
                    }),
                    new Paragraph({
                      children: [new TextRun({ text: `Thời gian làm bài: ${exam.durationMinutes || 45} phút`, italics: true, size: fontSize - 2, font: resolvedFont })],
                      alignment: AlignmentType.CENTER,
                    }),
                  ],
                }),
              ],
            }),
          ],
        })
      );

      secChildren.push(
        new Paragraph({
          children: [new TextRun({ text: exam.title.toUpperCase(), bold: true, size: fontSize + 4, color: '1e3a8a', font: resolvedFont })],
          alignment: AlignmentType.CENTER,
          spacing: { before: 180, after: 120 },
        })
      );
    }

    if (p1.length > 0) {
      secChildren.push(
        new Paragraph({
          keepNext: true,
          children: [
            new TextRun({
              text: isTopAISheetBundle
                ? `PHẦN I. Trắc nghiệm nhiều phương án lựa chọn (Câu 1 đến Câu ${p1.length})`
                : `PHẦN I. Trắc nghiệm một lựa chọn (Câu 1 – Câu ${p1.length})`,
              bold: true,
              size: fontSize,
              font: resolvedFont,
            }),
          ],
          spacing: { before: 120, after: 60 },
        })
      );
      for (let idx = 0; idx < p1.length; idx++) {
        const q = p1[idx];
        await appendQuestionPromptWithBlocks(secChildren, idx + 1, q.prompt, resolvedFont, fontSize, {
          points: q.points,
          imageUrl: q.imageUrl,
          keepNext: true,
        });
        await appendPart1OptionsCompactToDocx(secChildren, q, 'exam_only', resolvedFont, fontSize);
      }
    }

    if (p2.length > 0) {
      const p2Start = isTopAISheetBundle ? p1.length + 1 : 1;
      const p2End = p2Start + p2.length - 1;
      secChildren.push(
        new Paragraph({
          keepNext: true,
          children: [
            new TextRun({
              text: isTopAISheetBundle
                ? `PHẦN II. Trắc nghiệm Đúng / Sai (Câu ${p2Start} đến Câu ${p2End})`
                : `PHẦN II. Trắc nghiệm Đúng / Sai (Câu 1 – Câu ${p2.length})`,
              bold: true,
              size: fontSize,
              font: resolvedFont,
            }),
          ],
          spacing: { before: 160, after: 60 },
        })
      );
      for (let idx = 0; idx < p2.length; idx++) {
        const q = p2[idx];
        await appendQuestionPromptWithBlocks(secChildren, p2Start + idx, q.prompt, resolvedFont, fontSize, {
          points: q.points,
          imageUrl: q.imageUrl,
          keepNext: true,
        });
        const subs = q.subQuestions || [];
        subs.forEach((sub, sIdx) => {
          secChildren.push(
            new Paragraph({
              keepNext: sIdx < subs.length - 1,
              children: [
                new TextRun({ text: `   ${sub.key}) `, bold: true, size: fontSize - 1, font: resolvedFont }),
                ...parseTextToDocxRuns(sub.text, { size: fontSize - 1, font: resolvedFont }),
              ],
              spacing: { after: 30 },
            })
          );
        });
      }
    }

    if (p3.length > 0) {
      const p3Start = isTopAISheetBundle ? p1.length + p2.length + 1 : 1;
      const p3End = p3Start + p3.length - 1;
      secChildren.push(
        new Paragraph({
          keepNext: true,
          children: [
            new TextRun({
              text: isTopAISheetBundle
                ? `PHẦN III. Trắc nghiệm trả lời ngắn (Câu ${p3Start} đến Câu ${p3End})`
                : `PHẦN III. Trả lời ngắn (Câu 1 – Câu ${p3.length})`,
              bold: true,
              size: fontSize,
              font: resolvedFont,
            }),
          ],
          spacing: { before: 160, after: 60 },
        })
      );
      for (let idx = 0; idx < p3.length; idx++) {
        const q = p3[idx];
        await appendQuestionPromptWithBlocks(secChildren, p3Start + idx, q.prompt, resolvedFont, fontSize, {
          points: q.points,
          imageUrl: q.imageUrl,
          keepNext: false,
        });
      }
    }

    if (p4.length > 0) {
      secChildren.push(
        new Paragraph({
          keepNext: true,
          children: [
            new TextRun({
              text: isTopAISheetBundle
                ? `${p3.length > 0 ? 'PHẦN IV' : 'PHẦN III'}. Tự luận (Trình bày bài làm vào phần trống dưới đây)`
                : `${p3.length > 0 ? 'PHẦN IV' : 'PHẦN III'}. Tự luận`,
              bold: true,
              size: fontSize,
              font: resolvedFont,
            }),
          ],
          spacing: { before: 160, after: 60 },
        })
      );
      for (let idx = 0; idx < p4.length; idx++) {
        const q = p4[idx];
        await appendQuestionPromptWithBlocks(secChildren, idx + 1, q.prompt, resolvedFont, fontSize, {
          points: q.points ?? getDefaultPointsForQuestionType('essay'),
          imageUrl: q.imageUrl,
          keepNext: true,
        });
        appendEssayWritingSpaceToDocx(secChildren, q, idx, resolvedFont, fontSize, essaySpaceConfig);
      }
    }

    secChildren.push(
      new Paragraph({
        children: [new TextRun({ text: `---------- HẾT (Mã đề ${code}) ----------`, bold: true, size: fontSize - 2, font: resolvedFont })],
        alignment: AlignmentType.CENTER,
        spacing: { before: 180, after: 120 },
      })
    );

    if (includeRegular && sheetPosition === 'bottom') {
      appendRegularAnswerSheetToDocxChildren(
        secChildren,
        exam,
        orderedQs,
        resolvedFont,
        fontSize,
        code,
        regularSheetCols,
        includeEssayArea,
        {
          schoolName: resolvedSchool,
          examHeaderTitle: resolvedHeaderTitle,
          position: 'bottom',
          essaySpaceConfig,
        }
      );
    }

    return { properties: examMarginProps, children: secChildren };
  };

  if (sheetMode === 'omr_separate') {
    if (sheetPosition === 'top') {
      if (typeof document !== 'undefined') {
        for (const code of targetCodes) {
          allSections.push(await buildOmrSectionForCode(code));
        }
      }
      for (const code of targetCodes) {
        allSections.push(await buildExamOnlySection(code, false));
      }
    } else {
      for (const code of targetCodes) {
        allSections.push(await buildExamOnlySection(code, false));
      }
      if (typeof document !== 'undefined') {
        for (const code of targetCodes) {
          allSections.push(await buildOmrSectionForCode(code));
        }
      }
    }
  } else {
    for (const code of targetCodes) {
      if (sheetMode === 'omr_attached' && sheetPosition === 'top' && typeof document !== 'undefined') {
        allSections.push(await buildOmrSectionForCode(code));
      }
      allSections.push(await buildExamOnlySection(code, sheetMode === 'regular'));
      if (sheetMode === 'omr_attached' && sheetPosition === 'bottom' && typeof document !== 'undefined') {
        allSections.push(await buildOmrSectionForCode(code));
      }
    }
  }

  // Optional Answer Keys at very end
  if (includeAnswerKeyAtEnd) {
    for (const code of targetCodes) {
      const { p1, p2, p3 } = resolveOrderedExamQuestionsByCode(exam, questions, code);
      const keyChildren: (Paragraph | Table)[] = [
        new Paragraph({
          children: [
            new TextRun({
              text: `ĐÁP ÁN CHÍNH THỨC — ${exam.title.toUpperCase()} — MÃ ĐỀ ${code}`,
              bold: true,
              size: fontSize + 1,
              color: '047857',
              font: resolvedFont,
            }),
          ],
          alignment: AlignmentType.CENTER,
          spacing: { after: 140 },
        }),
      ];
      if (p1.length > 0) {
        keyChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `Phần I: ${p1.map((q, i) => `${i + 1}.${q.correctOption || '-'}`).join('  ')}`,
                size: fontSize - 1,
                font: resolvedFont,
              }),
            ],
            spacing: { after: 100 },
          })
        );
      }
      if (p2.length > 0) {
        p2.forEach((q, i) => {
          const s = (q.subQuestions || []).map((it) => `${it.key}:${it.correct ? 'Đ' : 'S'}`).join(' ');
          keyChildren.push(
            new Paragraph({
              children: [new TextRun({ text: `Phần II Câu ${i + 1}: ${s}`, size: fontSize - 1, font: resolvedFont })],
              spacing: { after: 40 },
            })
          );
        });
      }
      if (p3.length > 0) {
        p3.forEach((q, i) => {
          const ans = (q.acceptableAnswers || [q.correctOption || q.sampleAnswer || '']).filter(Boolean).join(' hoặc ');
          keyChildren.push(
            new Paragraph({
              children: [new TextRun({ text: `Phần III Câu ${i + 1}: ${ans || '---'}`, size: fontSize - 1, font: resolvedFont })],
              spacing: { after: 40 },
            })
          );
        });
      }
      allSections.push({ properties: examMarginProps, children: keyChildren });
    }
  }

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: { font: resolvedFont, size: fontSize, color: '0f172a' },
        },
      },
    },
    sections: allSections,
  });

  const blob = await Packer.toBlob(doc);
  const safeTitle = (exam.title || 'De_thi')
    .replace(/[^a-zA-Z0-9à-ỹÀ-Ỹ\s-_]/g, '')
    .trim()
    .replace(/\s+/g, '_');
  const suffix =
    sheetMode === 'omr_separate'
      ? 'Bo_de_va_OMR_rieng'
      : sheetMode === 'regular'
      ? 'Bo_de_kem_Phieu_thuong'
      : sheetMode === 'omr_attached'
      ? 'Bo_de_kem_OMR'
      : 'Bo_de_thi';
  return {
    blob,
    fileName: `${suffix}_${safeTitle}_${new Date().toISOString().slice(0, 10)}.docx`,
  };
}

/**
 * Exports exam to native Microsoft Word (.docx) document with Office Math (OMML) support
 */
export async function exportExamToWord(
  exam: Exam,
  questions: Question[],
  mode: WordExportMode | 'exam' | 'answers' | 'full' = 'exam_only',
  options: WordExportOptions = {}
): Promise<void> {
  const { blob, fileName } = await buildExamWordDocumentBlob(exam, questions, mode, options);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}
