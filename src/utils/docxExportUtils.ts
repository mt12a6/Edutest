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
  AnswerSheetAttachmentMode,
  buildRegularAnswerSheetStructure,
  RegularSheetColumns,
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
  fontSize?: number; // default 21 (10.5pt) or 22 (11pt)
  fontFamily?: 'Arial' | 'Times New Roman' | string;
  includeStudentBox?: boolean;
  examCode?: string;
  includeOMRSheet?: boolean;
  answerSheetMode?: AnswerSheetAttachmentMode;
  regularSheetCols?: RegularSheetColumns;
  includeEssayArea?: boolean;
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

export function appendRegularAnswerSheetToDocxChildren(
  children: (Paragraph | Table)[],
  exam: Exam,
  orderedQuestions: Question[],
  fontName: string,
  baseSize: number,
  resolvedExamCode: string,
  cols: RegularSheetColumns = 3,
  includeEssayArea = true
): void {
  const structure = buildRegularAnswerSheetStructure(
    exam,
    orderedQuestions,
    resolvedExamCode,
    cols
  );
  if (structure.totalQuestionCount === 0) return;

  const subSize = Math.max(18, baseSize - 3);
  const cellBorder = {
    top: { style: BorderStyle.SINGLE, size: 1, color: '94a3b8' },
    bottom: { style: BorderStyle.SINGLE, size: 1, color: '94a3b8' },
    left: { style: BorderStyle.SINGLE, size: 1, color: '94a3b8' },
    right: { style: BorderStyle.SINGLE, size: 1, color: '94a3b8' },
    insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: 'cbd5e1' },
    insideVertical: { style: BorderStyle.SINGLE, size: 1, color: 'cbd5e1' },
  };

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

  // Header & Student Strip Table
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
                      text: 'PHIẾU TRẢ LỜI (DẠNG THÔNG THƯỜNG)',
                      bold: true,
                      size: baseSize - 1,
                      font: fontName,
                    }),
                  ],
                  spacing: { before: 40, after: 20 },
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `Môn: ${exam.subjectName} · Khối ${exam.grade} · Tô kín hoặc khoanh tròn đáp án chọn`,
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
                  spacing: { before: 40, after: 20 },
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
                      text: 'Họ và tên: ..................................................   Lớp: ...................   SBD: ...................',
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

  // Part IV / III: Essay Answer Area
  if (includeEssayArea && structure.part4EssayItems.length > 0) {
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
                ...Array.from({ length: 4 }).map(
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
  const resolvedFontRaw = options.fontFamily || schoolCfg.defaultFontFamily || 'Arial';
  const fontName = resolvedFontRaw === 'Times New Roman' ? 'Times New Roman' : 'Arial';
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

  const children: (Paragraph | Table)[] = [];
  const baseSize = options.fontSize || 22; // 11pt

  // Helper to build a question prompt paragraph with OMML math
  const createPromptParagraph = (qNum: number, promptText: string, points?: number) => {
    const mathRuns = parseTextToDocxRuns(promptText, { size: baseSize, font: fontName });
    return new Paragraph({
      children: [
        new TextRun({ 
          text: `Câu ${qNum}${points ? ` (${points} điểm)` : ''}: `, 
          bold: true, 
          size: baseSize, 
          color: '0f172a',
          font: fontName
        }),
        ...mathRuns
      ],
      spacing: { before: 140, after: 80 }
    });
  };

  // ==================== 1. HEADER (SCHOOL / EXAM INFO) ====================
  if (normalizedMode !== 'answers_only') {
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
                    new TextRun({ text: '---------------------------', size: baseSize - 4, font: fontName }),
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
                    new TextRun({ text: 'KỲ THI KHẢO SÁT CHẤT LƯỢNG', bold: true, size: baseSize, font: fontName }),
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
        spacing: { before: 240, after: 120 }
      })
    );

    // Student identification box
    if (options.includeStudentBox !== false) {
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
      children.push(new Paragraph({ spacing: { after: 200 } }));
    }

    // ==================== PART I: MULTIPLE CHOICE ====================
    if (part1Questions.length > 0) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: 'PHẦN I. CÂU HỎI TRẮC NGHIỆM NHIỀU PHƯƠNG ÁN LỰA CHỌN',
              bold: true,
              size: baseSize,
              color: '0f172a',
              font: fontName
            })
          ],
          spacing: { before: 200, after: 60 },
          heading: HeadingLevel.HEADING_2
        })
      );
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: `Thí sinh trả lời từ câu 1 đến câu ${part1Questions.length}. Mỗi câu hỏi thí sinh chỉ chọn một phương án trả lời đúng duy nhất.`,
              italics: true,
              size: baseSize - 2,
              color: '475569',
              font: fontName
            })
          ],
          spacing: { after: 140 }
        })
      );

      part1Questions.forEach((q, idx) => {
        const qNum = idx + 1;
        children.push(createPromptParagraph(qNum, q.prompt, q.points));

        if (q.options) {
          (['A', 'B', 'C', 'D'] as const).forEach(key => {
            const optRaw = q.options?.[key] || '';
            const isCorrect = (normalizedMode === 'exam_with_key' || normalizedMode === 'exam_with_explanations') && q.correctOption === key;

            const optMathRuns = parseTextToDocxRuns(optRaw, { 
              size: baseSize - 1,
              bold: isCorrect,
              color: isCorrect ? '047857' : '1e293b',
              font: fontName
            });

            children.push(
              new Paragraph({
                children: [
                  new TextRun({ 
                    text: `   ${key}. `, 
                    bold: true, 
                    size: baseSize - 1, 
                    color: isCorrect ? '047857' : '0f172a',
                    font: fontName
                  }),
                  ...optMathRuns,
                  ...(isCorrect ? [new TextRun({ text: '  ✓ [Đáp án đúng]', bold: true, size: baseSize - 3, color: '047857', italics: true, font: fontName })] : [])
                ],
                spacing: { after: 40 }
              })
            );
          });
        }

        // Detailed Explanation if requested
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
      });
    }

    // ==================== PART II: TRUE / FALSE ====================
    if (part2Questions.length > 0) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: 'PHẦN II. CÂU HỎI TRẮC NGHIỆM ĐÚNG / SAI',
              bold: true,
              size: baseSize,
              color: '0f172a',
              font: fontName
            })
          ],
          spacing: { before: 260, after: 60 },
          heading: HeadingLevel.HEADING_2
        })
      );
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: `Thí sinh trả lời từ câu 1 đến câu ${part2Questions.length}. Trong mỗi ý a), b), c), d) ở mỗi câu, thí sinh chọn Đúng hoặc Sai.`,
              italics: true,
              size: baseSize - 2,
              color: '475569',
              font: fontName
            })
          ],
          spacing: { after: 140 }
        })
      );

      part2Questions.forEach((q, idx) => {
        const qNum = idx + 1;
        children.push(createPromptParagraph(qNum, q.prompt, q.points));

        const subList = q.subQuestions || [];
        subList.forEach(sub => {
          const isKeyMode = normalizedMode === 'exam_with_key' || normalizedMode === 'exam_with_explanations';
          const subMathRuns = parseTextToDocxRuns(sub.text, { size: baseSize - 1, font: fontName });

          children.push(
            new Paragraph({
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

        // Explanation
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
      });
    }

    // ==================== PART III: SHORT ANSWER ====================
    if (part3Questions.length > 0) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: 'PHẦN III. CÂU HỎI TRẮC NGHIỆM TRẢ LỜI NGẮN',
              bold: true,
              size: baseSize,
              color: '0f172a',
              font: fontName
            })
          ],
          spacing: { before: 260, after: 60 },
          heading: HeadingLevel.HEADING_2
        })
      );
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: `Thí sinh trả lời từ câu 1 đến câu ${part3Questions.length}. Điền câu trả lời ngắn hoặc kết quả tính toán vào phiếu trả lời.`,
              italics: true,
              size: baseSize - 2,
              color: '475569',
              font: fontName
            })
          ],
          spacing: { after: 140 }
        })
      );

      part3Questions.forEach((q, idx) => {
        const qNum = idx + 1;
        children.push(createPromptParagraph(qNum, q.prompt, q.points));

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
      });
    }

    // ==================== PART IV: ESSAY ====================
    if (part4Questions.length > 0) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: `${part3Questions.length > 0 ? 'PHẦN IV' : 'PHẦN III'}. CÂU HỎI TỰ LUẬN`,
              bold: true,
              size: baseSize,
              color: '0f172a',
              font: fontName
            })
          ],
          spacing: { before: 260, after: 60 },
          heading: HeadingLevel.HEADING_2
        })
      );

      part4Questions.forEach((q, idx) => {
        const qNum = idx + 1;
        children.push(createPromptParagraph(qNum, q.prompt, q.points ?? getDefaultPointsForQuestionType('essay')));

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
      });
    }

    // End of exam marker
    children.push(
      new Paragraph({
        children: [
          new TextRun({ text: '---------- HẾT ----------', bold: true, size: baseSize - 2, font: fontName })
        ],
        alignment: AlignmentType.CENTER,
        spacing: { before: 280, after: 200 }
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

  const resolvedSheetMode = resolveWordSheetMode(options);

  // If Regular Answer Sheet mode is active, append compact tables directly into exam section (zero OMR fiducials)
  if (resolvedSheetMode === 'regular' && normalizedMode !== 'answers_only') {
    appendRegularAnswerSheetToDocxChildren(
      children,
      exam,
      questions,
      fontName,
      baseSize,
      resolvedExamCode,
      options.regularSheetCols || 3,
      options.includeEssayArea !== false
    );
  }

  const sections: any[] = [
    {
      properties: {
        page: {
          margin: {
            top: 1134, // ~20mm
            bottom: 1134,
            left: 1134,
            right: 1134
          }
        }
      },
      children
    }
  ];

  // Optional 1:1 trailing A4/A5 OMR Answer Sheet section (zero margins so corner fiducials align strictly)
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
        },
      })
    );
    const pngDataUrl = await renderSvgMarkupToPngDataUrl(svgMarkup, pxW, pxH);
    const pngBytes = dataUrlToUint8ArrayDocx(pngDataUrl);

    sections.push({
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
    });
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
  regularSheetCols?: RegularSheetColumns;
  includeEssayArea?: boolean;
  includeAnswerKeyAtEnd?: boolean;
  schoolName?: string;
  departmentName?: string;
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
    regularSheetCols = 3,
    includeEssayArea = true,
    includeAnswerKeyAtEnd = false,
    schoolName,
    departmentName,
    fontFamily,
    fontSize = 22,
    omrTemplate,
    preFillExamCodeBubbles = true,
  } = params;

  const schoolCfg = getCachedSchoolConfig();
  const resolvedFont = (fontFamily || schoolCfg.defaultFontFamily || 'Arial') === 'Times New Roman'
    ? 'Times New Roman'
    : 'Arial';
  const targetCodes = codes.length > 0 ? codes : [exam.examCode || exam.trialCode || '101'];

  // Helper: build exam body children for a given code without packing separately
  const examMarginProps = {
    page: {
      margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 },
    },
  };

  const buildOmrSectionForCode = async (code: string) => {
    const omrTpl: OMRTemplateConfig = omrTemplate || {
      ...createDefaultOMRTemplate(exam, questions),
      schoolName: (schoolName || schoolCfg.schoolName).toUpperCase(),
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
  const resolvedDept = (departmentName || schoolCfg.departmentName).toUpperCase();
  const resolvedSchool = (schoolName || schoolCfg.schoolName).toUpperCase();

  // Reuse buildExamWordDocumentBlob pieces cleanly per code by generating exam/key paragraphs
  const buildExamOnlySection = (code: string, includeRegular: boolean) => {
    const { p1, p2, p3, p4 } = resolveOrderedExamQuestionsByCode(exam, questions, code);
    const orderedQs = [...p1, ...p2, ...p3, ...p4];
    const secChildren: (Paragraph | Table)[] = [];

    // Minimal clean header matching buildExamWordDocumentBlob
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
                ],
              }),
              new TableCell({
                width: { size: 50, type: WidthType.PERCENTAGE },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: 'BÀI KIỂM TRA ĐÁNH GIÁ ĐỊNH KỲ', bold: true, size: fontSize, font: resolvedFont })],
                    alignment: AlignmentType.CENTER,
                  }),
                  new Paragraph({
                    children: [new TextRun({ text: `MÔN: ${(exam.subjectName || 'CHUNG').toUpperCase()} – MÃ ĐỀ ${code}`, bold: true, size: fontSize, font: resolvedFont })],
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

    if (p1.length > 0) {
      secChildren.push(
        new Paragraph({
          children: [new TextRun({ text: `PHẦN I. Trắc nghiệm nhiều phương án lựa chọn (Câu 1 – Câu ${p1.length})`, bold: true, size: fontSize, font: resolvedFont })],
          spacing: { before: 160, after: 80 },
        })
      );
      p1.forEach((q, idx) => {
        secChildren.push(
          new Paragraph({
            children: [
              new TextRun({ text: `Câu ${idx + 1}: `, bold: true, size: fontSize, font: resolvedFont }),
              ...parseTextToDocxRuns(q.prompt, { size: fontSize, font: resolvedFont }),
            ],
            spacing: { before: 100, after: 40 },
          })
        );
        if (q.options) {
          (['A', 'B', 'C', 'D'] as const).forEach((k) => {
            secChildren.push(
              new Paragraph({
                children: [
                  new TextRun({ text: `   ${k}. `, bold: true, size: fontSize - 1, font: resolvedFont }),
                  ...parseTextToDocxRuns(q.options?.[k] || '', { size: fontSize - 1, font: resolvedFont }),
                ],
                spacing: { after: 30 },
              })
            );
          });
        }
      });
    }

    if (p2.length > 0) {
      secChildren.push(
        new Paragraph({
          children: [new TextRun({ text: `PHẦN II. Trắc nghiệm Đúng / Sai (Câu 1 – Câu ${p2.length})`, bold: true, size: fontSize, font: resolvedFont })],
          spacing: { before: 180, after: 80 },
        })
      );
      p2.forEach((q, idx) => {
        secChildren.push(
          new Paragraph({
            children: [
              new TextRun({ text: `Câu ${idx + 1}: `, bold: true, size: fontSize, font: resolvedFont }),
              ...parseTextToDocxRuns(q.prompt, { size: fontSize, font: resolvedFont }),
            ],
            spacing: { before: 100, after: 40 },
          })
        );
        (q.subQuestions || []).forEach((sub) => {
          secChildren.push(
            new Paragraph({
              children: [
                new TextRun({ text: `   ${sub.key}) `, bold: true, size: fontSize - 1, font: resolvedFont }),
                ...parseTextToDocxRuns(sub.text, { size: fontSize - 1, font: resolvedFont }),
              ],
              spacing: { after: 30 },
            })
          );
        });
      });
    }

    if (p3.length > 0) {
      secChildren.push(
        new Paragraph({
          children: [new TextRun({ text: `PHẦN III. Trả lời ngắn (Câu 1 – Câu ${p3.length})`, bold: true, size: fontSize, font: resolvedFont })],
          spacing: { before: 180, after: 80 },
        })
      );
      p3.forEach((q, idx) => {
        secChildren.push(
          new Paragraph({
            children: [
              new TextRun({ text: `Câu ${idx + 1}: `, bold: true, size: fontSize, font: resolvedFont }),
              ...parseTextToDocxRuns(q.prompt, { size: fontSize, font: resolvedFont }),
            ],
            spacing: { before: 100, after: 40 },
          })
        );
      });
    }

    if (p4.length > 0) {
      secChildren.push(
        new Paragraph({
          children: [new TextRun({ text: `${p3.length > 0 ? 'PHẦN IV' : 'PHẦN III'}. Tự luận`, bold: true, size: fontSize, font: resolvedFont })],
          spacing: { before: 180, after: 80 },
        })
      );
      p4.forEach((q, idx) => {
        secChildren.push(
          new Paragraph({
            children: [
              new TextRun({ text: `Câu ${idx + 1} (${q.points ?? getDefaultPointsForQuestionType('essay')} điểm): `, bold: true, size: fontSize, font: resolvedFont }),
              ...parseTextToDocxRuns(q.prompt, { size: fontSize, font: resolvedFont }),
            ],
            spacing: { before: 100, after: 40 },
          })
        );
      });
    }

    secChildren.push(
      new Paragraph({
        children: [new TextRun({ text: `---------- HẾT (Mã đề ${code}) ----------`, bold: true, size: fontSize - 2, font: resolvedFont })],
        alignment: AlignmentType.CENTER,
        spacing: { before: 180, after: 120 },
      })
    );

    if (includeRegular) {
      appendRegularAnswerSheetToDocxChildren(
        secChildren,
        exam,
        orderedQs,
        resolvedFont,
        fontSize,
        code,
        regularSheetCols,
        includeEssayArea
      );
    }

    return { properties: examMarginProps, children: secChildren };
  };

  if (sheetMode === 'omr_separate') {
    // Part 1: ALL Exams first
    for (const code of targetCodes) {
      allSections.push(buildExamOnlySection(code, false));
    }
    // Part 2: ALL 1:1 OMR Sheets separately
    if (typeof document !== 'undefined') {
      for (const code of targetCodes) {
        allSections.push(await buildOmrSectionForCode(code));
      }
    }
  } else {
    for (const code of targetCodes) {
      allSections.push(buildExamOnlySection(code, sheetMode === 'regular'));
      if (sheetMode === 'omr_attached' && typeof document !== 'undefined') {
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
