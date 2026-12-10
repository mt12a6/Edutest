import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { jsPDF } from 'jspdf';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Header,
  HorizontalPositionRelativeFrom,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  VerticalPositionRelativeFrom,
  WidthType,
} from 'docx';
import { OMRGradedRecord, OMRTemplateConfig } from '../types/omr';
import { OMRSheetPrefill, OMRSheetSvg } from '../components/omr/OMRSheetSvg';
import { generateOMRSheetGeometry } from './omrSheetSpec';

function sanitizeFileSlug(text: string): string {
  return (text || 'Phieu_OMR')
    .replace(/[^a-zA-Z0-9à-ỹÀ-Ỹ\s-_]/g, '')
    .trim()
    .replace(/\s+/g, '_');
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function renderSvgMarkupToPngDataUrl(
  svgMarkup: string,
  widthPx: number,
  heightPx: number
): Promise<string> {
  const normalizedSvg = svgMarkup.includes('xmlns=')
    ? svgMarkup
    : svgMarkup.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');

  const svgBlob = new Blob([normalizedSvg], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không thể kết xuất mẫu phiếu SVG sang hình ảnh PDF.'));
      el.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Không khởi tạo được canvas kết xuất PDF.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, widthPx, heightPx);
    ctx.drawImage(img, 0, 0, widthPx, heightPx);

    const dataUrl = canvas.toDataURL('image/png');
    canvas.width = 0;
    canvas.height = 0;
    return dataUrl;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

/**
 * Exports exact A4 (210mm x 297mm) PDF answer sheet(s) preserving 100% OMR bubble & fiducial coordinates
 * and clean Arial / Times New Roman Unicode Vietnamese text.
 */
export async function exportOMRSheetToPdf(
  template: OMRTemplateConfig,
  pages: OMRSheetPrefill[],
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  const targetPages = pages.length > 0 ? pages : [{}];
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  // 2100 x 2970 (~254 DPI A4) ensures ultra-crisp text, bubbles, and bullseye edges
  const RENDER_W = 2100;
  const RENDER_H = 2970;

  for (let i = 0; i < targetPages.length; i++) {
    onProgress?.(i + 1, targetPages.length);
    const svgMarkup = renderToStaticMarkup(
      React.createElement(OMRSheetSvg, {
        template,
        prefill: targetPages[i],
      })
    );
    const pngDataUrl = await renderSvgMarkupToPngDataUrl(svgMarkup, RENDER_W, RENDER_H);
    if (i > 0) pdf.addPage('a4', 'portrait');
    pdf.addImage(pngDataUrl, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
    // Yield briefly so UI remains responsive on large class batches
    await new Promise((r) => setTimeout(r, 0));
  }

  const slug = sanitizeFileSlug(template.title || 'Phieu_OMR_A4');
  pdf.save(`Phieu_OMR_${slug}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function createBullseyePngBytes(): Uint8Array {
  const c = document.createElement('canvas');
  c.width = 72;
  c.height = 72;
  const ctx = c.getContext('2d');
  if (!ctx) return new Uint8Array();
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 72, 72);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(14, 14, 44, 44);
  ctx.fillStyle = '#000000';
  ctx.fillRect(26, 26, 20, 20);
  const data = dataUrlToUint8Array(c.toDataURL('image/png'));
  c.width = 0;
  c.height = 0;
  return data;
}

function createOrientationBarPngBytes(): Uint8Array {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 18;
  const ctx = c.getContext('2d');
  if (!ctx) return new Uint8Array();
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 160, 18);
  const data = dataUrlToUint8Array(c.toDataURL('image/png'));
  c.width = 0;
  c.height = 0;
  return data;
}

function createBubblePngBytes(label: string, fontName: string, filled = false): Uint8Array {
  const size = 34;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return new Uint8Array();

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 2.5, 0, Math.PI * 2);
  if (filled) {
    ctx.fillStyle = '#0f172a';
    ctx.fill();
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = `600 15px "${fontName}", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, size / 2, size / 2 + 1);
  }

  const data = dataUrlToUint8Array(c.toDataURL('image/png'));
  c.width = 0;
  c.height = 0;
  return data;
}

/**
 * Generates an editable Microsoft Word (.docx) A4 OMR Answer Sheet with standardized Arial / Times New Roman
 * Unicode Vietnamese typography, editable header/student/score/essay tables, scannable circular bubbles,
 * and page-anchored 4-corner fiducial markers.
 */
export async function exportOMRSheetToDocx(
  template: OMRTemplateConfig,
  prefill?: OMRSheetPrefill
): Promise<void> {
  const fontName = template.fontFamily === 'Times New Roman' ? 'Times New Roman' : 'Arial';
  const geom = generateOMRSheetGeometry({
    sbdDigits: template.sbdDigits,
    examCodeDigits: template.examCodeDigits,
    part1Count: template.part1Count,
    part2Count: template.part2Count,
    includePart3Essay: template.includePart3Essay,
  });

  // Pre-render crisp PNGs once per export for instant generation & small .docx file size
  const bullseyeBytes = createBullseyePngBytes();
  const orientationBarBytes = createOrientationBarPngBytes();
  const bubbleCache = new Map<string, Uint8Array>();
  const getBubbleBytes = (label: string, filled = false) => {
    const key = `${label}_${filled ? '1' : '0'}`;
    if (!bubbleCache.has(key)) {
      bubbleCache.set(key, createBubblePngBytes(label, fontName, filled));
    }
    return bubbleCache.get(key)!;
  };

  // Convert A4 1000x1414 -> Word EMU / px anchored positions (210mm x 297mm -> 793.7 x 1122.5 px at 96dpi)
  const PAGE_PX_W = 794;
  const PAGE_PX_H = 1123;
  const FID_SIZE_PX = 28;
  const FID_OFFSET_X = 24;
  const FID_OFFSET_Y = 22;

  const floatingAnchorParagraph = new Paragraph({
    spacing: { before: 0, after: 0 },
    children: [
      new ImageRun({
        type: 'png',
        data: bullseyeBytes,
        transformation: { width: FID_SIZE_PX, height: FID_SIZE_PX },
        floating: {
          horizontalPosition: {
            relative: HorizontalPositionRelativeFrom.PAGE,
            offset: FID_OFFSET_X * 9525,
          },
          verticalPosition: {
            relative: VerticalPositionRelativeFrom.PAGE,
            offset: FID_OFFSET_Y * 9525,
          },
        },
      }),
      new ImageRun({
        type: 'png',
        data: bullseyeBytes,
        transformation: { width: FID_SIZE_PX, height: FID_SIZE_PX },
        floating: {
          horizontalPosition: {
            relative: HorizontalPositionRelativeFrom.PAGE,
            offset: (PAGE_PX_W - FID_OFFSET_X - FID_SIZE_PX) * 9525,
          },
          verticalPosition: {
            relative: VerticalPositionRelativeFrom.PAGE,
            offset: FID_OFFSET_Y * 9525,
          },
        },
      }),
      new ImageRun({
        type: 'png',
        data: bullseyeBytes,
        transformation: { width: FID_SIZE_PX, height: FID_SIZE_PX },
        floating: {
          horizontalPosition: {
            relative: HorizontalPositionRelativeFrom.PAGE,
            offset: (PAGE_PX_W - FID_OFFSET_X - FID_SIZE_PX) * 9525,
          },
          verticalPosition: {
            relative: VerticalPositionRelativeFrom.PAGE,
            offset: (PAGE_PX_H - FID_OFFSET_Y - FID_SIZE_PX) * 9525,
          },
        },
      }),
      new ImageRun({
        type: 'png',
        data: bullseyeBytes,
        transformation: { width: FID_SIZE_PX, height: FID_SIZE_PX },
        floating: {
          horizontalPosition: {
            relative: HorizontalPositionRelativeFrom.PAGE,
            offset: FID_OFFSET_X * 9525,
          },
          verticalPosition: {
            relative: VerticalPositionRelativeFrom.PAGE,
            offset: (PAGE_PX_H - FID_OFFSET_Y - FID_SIZE_PX) * 9525,
          },
        },
      }),
      new ImageRun({
        type: 'png',
        data: orientationBarBytes,
        transformation: { width: 58, height: 7 },
        floating: {
          horizontalPosition: {
            relative: HorizontalPositionRelativeFrom.PAGE,
            offset: (FID_OFFSET_X + FID_SIZE_PX + 10) * 9525,
          },
          verticalPosition: {
            relative: VerticalPositionRelativeFrom.PAGE,
            offset: (FID_OFFSET_Y + 9) * 9525,
          },
        },
      }),
    ],
  });

  const thinBorder = { style: BorderStyle.SINGLE, size: 6, color: '0F172A' };
  const lightBorder = { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };
  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };

  const makeRun = (
    text: string,
    opts: { bold?: boolean; size?: number; color?: string } = {}
  ) =>
    new TextRun({
      text,
      font: fontName,
      bold: opts.bold ?? false,
      size: opts.size ?? 18, // 9pt default
      color: opts.color ?? '0F172A',
    });

  const bodyChildren: (Paragraph | Table)[] = [];

  // Orientation instruction line
  bodyChildren.push(
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 0, after: 80 },
      children: [
        makeRun('PHIẾU OMR CHUẨN A4 · GIỮ PHẲNG KHI QUÉT CAMERA · KHÔNG GẤP NẾP', {
          bold: true,
          size: 14,
          color: '475569',
        }),
      ],
    })
  );

  // 1. Header Banner Table (Editable in Word)
  const headerTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: {
      top: thinBorder,
      bottom: thinBorder,
      left: thinBorder,
      right: thinBorder,
      insideHorizontal: noBorder,
      insideVertical: noBorder,
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 62, type: WidthType.PERCENTAGE },
            shading: { fill: 'F8FAFC' },
            margins: { top: 80, bottom: 80, left: 140, right: 100 },
            children: [
              new Paragraph({
                spacing: { after: 30 },
                children: [
                  makeRun((template.schoolName || 'TRƯỜNG HỌC').toUpperCase(), {
                    bold: true,
                    size: 19,
                  }),
                ],
              }),
              new Paragraph({
                spacing: { after: 0 },
                children: [
                  makeRun(
                    `PHIẾU TRẢ LỜI TRẮC NGHIỆM — ${(template.title || 'KIỂM TRA').toUpperCase()}`,
                    { bold: true, size: 22 }
                  ),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: 38, type: WidthType.PERCENTAGE },
            shading: { fill: 'F8FAFC' },
            margins: { top: 80, bottom: 80, left: 100, right: 140 },
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { after: 30 },
                children: [
                  makeRun(`Môn: ${template.subjectName || '---'} · Khối ${template.grade || '---'}`, {
                    bold: true,
                    size: 18,
                    color: '334155',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { after: 0 },
                children: [
                  makeRun(
                    `P.I: ${template.part1Count} câu · P.II: ${template.part2Count} câu Đ/S${
                      template.includePart3Essay ? ' · P.III: Tự luận' : ''
                    }`,
                    { size: 16, color: '475569' }
                  ),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
  bodyChildren.push(headerTable);
  bodyChildren.push(new Paragraph({ spacing: { before: 70, after: 0 }, children: [] }));

  // 2. Top Grid: Left (Student Info + Score Box) | Right (SBD + Mã đề)
  const sbdChars = (prefill?.sbd || '').padStart(template.sbdDigits, '0').slice(-template.sbdDigits);
  const hasPrefillSbd = Boolean(prefill?.sbd && prefill.sbd.trim().length > 0);
  const codeChars = (prefill?.examCode || '').padStart(3, '0').slice(-3);
  const hasPrefillCode = Boolean(prefill?.examCode && prefill.examCode.trim().length > 0);

  const buildDigitGridTable = (
    title: string,
    colsCount: number,
    preChars: string,
    hasPre: boolean,
    prefillBubbles: boolean
  ) => {
    const rows: TableRow[] = [];
    // Header row
    rows.push(
      new TableRow({
        children: [
          new TableCell({
            columnSpan: colsCount,
            shading: { fill: '0F172A' },
            margins: { top: 40, bottom: 40, left: 40, right: 40 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [makeRun(title, { bold: true, size: 16, color: 'FFFFFF' })],
              }),
            ],
          }),
        ],
      })
    );
    // Written digit boxes row
    rows.push(
      new TableRow({
        children: Array.from({ length: colsCount }).map((_, cIdx) => {
          const ch = hasPre ? preChars[cIdx] : '';
          return new TableCell({
            shading: { fill: 'F8FAFC' },
            margins: { top: 30, bottom: 30, left: 20, right: 20 },
            borders: {
              top: lightBorder,
              bottom: thinBorder,
              left: lightBorder,
              right: lightBorder,
            },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [makeRun(ch || ' ', { bold: true, size: 18 })],
              }),
            ],
          });
        }),
      })
    );
    // Digit bubble rows 0..9
    for (let d = 0; d <= 9; d++) {
      const label = String(d);
      rows.push(
        new TableRow({
          children: Array.from({ length: colsCount }).map((_, cIdx) => {
            const ch = hasPre ? preChars[cIdx] : '';
            const filled = Boolean(prefillBubbles && ch === label);
            return new TableCell({
              borders: {
                top: noBorder,
                bottom: noBorder,
                left: noBorder,
                right: noBorder,
              },
              margins: { top: 14, bottom: 14, left: 10, right: 10 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new ImageRun({
                      type: 'png',
                      data: getBubbleBytes(label, filled),
                      transformation: { width: 13, height: 13 },
                    }),
                  ],
                }),
              ],
            });
          }),
        })
      );
    }

    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      layout: TableLayoutType.FIXED,
      borders: {
        top: thinBorder,
        bottom: thinBorder,
        left: thinBorder,
        right: thinBorder,
        insideHorizontal: noBorder,
        insideVertical: noBorder,
      },
      rows,
    });
  };

  const studentInfoTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: {
      top: thinBorder,
      bottom: thinBorder,
      left: thinBorder,
      right: thinBorder,
      insideHorizontal: lightBorder,
      insideVertical: noBorder,
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { fill: 'E2E8F0' },
            margins: { top: 45, bottom: 45, left: 100, right: 100 },
            children: [
              new Paragraph({
                children: [makeRun('THÔNG TIN THÍ SINH', { bold: true, size: 17 })],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        children: [
          new TableCell({
            margins: { top: 70, bottom: 70, left: 100, right: 100 },
            children: [
              new Paragraph({
                spacing: { after: 70 },
                children: [
                  makeRun(
                    `Họ và tên: ${
                      prefill?.studentName || '......................................................................'
                    }`,
                    { size: 18 }
                  ),
                ],
              }),
              new Paragraph({
                spacing: { after: 70 },
                children: [
                  makeRun(
                    `Lớp: ${
                      prefill?.className || '..................'
                    }    Phòng thi: ..............    Ngày: ....../....../20....`,
                    { size: 18 }
                  ),
                ],
              }),
              new Paragraph({
                spacing: { after: 60 },
                children: [
                  makeRun(
                    'Chữ ký thí sinh: ...........................   Giám thị coi thi: ...........................',
                    { size: 17, color: '334155' }
                  ),
                ],
              }),
              new Paragraph({
                spacing: { after: 0 },
                children: [
                  makeRun('Lưu ý: Tô kín đậm hết ô tròn bằng bút chì 2B hoặc bút mực đậm, không gạch chéo.', {
                    bold: true,
                    size: 15,
                    color: '475569',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const scoreTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: {
      top: thinBorder,
      bottom: thinBorder,
      left: thinBorder,
      right: thinBorder,
      insideHorizontal: thinBorder,
      insideVertical: lightBorder,
    },
    rows: [
      new TableRow({
        children: ['ĐIỂM PHẦN I', 'ĐIỂM PHẦN II', 'ĐIỂM TỰ LUẬN', 'TỔNG ĐIỂM'].map(
          (lbl) =>
            new TableCell({
              width: { size: 25, type: WidthType.PERCENTAGE },
              shading: { fill: 'F8FAFC' },
              margins: { top: 45, bottom: 45, left: 40, right: 40 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [makeRun(lbl, { bold: true, size: 15 })],
                }),
              ],
            })
        ),
      }),
      new TableRow({
        children: [0, 1, 2, 3].map(
          () =>
            new TableCell({
              width: { size: 25, type: WidthType.PERCENTAGE },
              margins: { top: 220, bottom: 220, left: 40, right: 40 },
              children: [new Paragraph({ children: [makeRun(' ')] })],
            })
        ),
      }),
    ],
  });

  const sbdGridTable = buildDigitGridTable(
    'SỐ BÁO DANH',
    template.sbdDigits,
    sbdChars,
    hasPrefillSbd,
    Boolean(prefill?.preFillSbdBubbles)
  );
  const codeGridTable = buildDigitGridTable(
    'MÃ ĐỀ THI',
    template.examCodeDigits,
    codeChars,
    hasPrefillCode,
    Boolean(prefill?.preFillExamCodeBubbles)
  );

  const topSplitTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: {
      top: noBorder,
      bottom: noBorder,
      left: noBorder,
      right: noBorder,
      insideHorizontal: noBorder,
      insideVertical: noBorder,
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 54, type: WidthType.PERCENTAGE },
            margins: { top: 0, bottom: 0, left: 0, right: 90 },
            children: [
              studentInfoTable,
              new Paragraph({ spacing: { before: 70, after: 0 }, children: [] }),
              scoreTable,
            ],
          }),
          new TableCell({
            width: { size: 29, type: WidthType.PERCENTAGE },
            margins: { top: 0, bottom: 0, left: 40, right: 50 },
            children: [sbdGridTable],
          }),
          new TableCell({
            width: { size: 17, type: WidthType.PERCENTAGE },
            margins: { top: 0, bottom: 0, left: 30, right: 0 },
            children: [codeGridTable],
          }),
        ],
      }),
    ],
  });

  bodyChildren.push(topSplitTable);

  // 3. Part I: Multiple Choice (4/5 balanced columns matching OMR geometry)
  if (template.part1Count > 0) {
    bodyChildren.push(
      new Paragraph({
        spacing: { before: 120, after: 60 },
        children: [
          makeRun('PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn (A, B, C, D)', {
            bold: true,
            size: 20,
          }),
        ],
      })
    );

    const numCols = geom.part1Section.columnBoxes.length || 4;
    const rowsPerCol = Math.ceil(template.part1Count / numCols);
    const colTables: Table[] = [];

    for (let c = 0; c < numCols; c++) {
      const startQ = c * rowsPerCol + 1;
      const endQ = Math.min(template.part1Count, (c + 1) * rowsPerCol);
      const tRows: TableRow[] = [];

      tRows.push(
        new TableRow({
          children: ['Câu', 'A', 'B', 'C', 'D'].map((hdr, idx) =>
            new TableCell({
              width: { size: idx === 0 ? 24 : 19, type: WidthType.PERCENTAGE },
              shading: { fill: 'F1F5F9' },
              borders: { top: thinBorder, bottom: thinBorder, left: noBorder, right: noBorder },
              margins: { top: 35, bottom: 35, left: 20, right: 20 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [makeRun(hdr, { bold: true, size: 16 })],
                }),
              ],
            })
          ),
        })
      );

      for (let q = startQ; q <= endQ; q++) {
        tRows.push(
          new TableRow({
            children: [
              new TableCell({
                width: { size: 24, type: WidthType.PERCENTAGE },
                borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                margins: { top: 24, bottom: 24, left: 20, right: 20 },
                verticalAlign: VerticalAlign.CENTER,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [makeRun(String(q), { bold: true, size: 17 })],
                  }),
                ],
              }),
              ...(['A', 'B', 'C', 'D'] as const).map(
                (opt) =>
                  new TableCell({
                    width: { size: 19, type: WidthType.PERCENTAGE },
                    borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                    margins: { top: 20, bottom: 20, left: 10, right: 10 },
                    verticalAlign: VerticalAlign.CENTER,
                    children: [
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        children: [
                          new ImageRun({
                            type: 'png',
                            data: getBubbleBytes(opt, false),
                            transformation: { width: 15, height: 15 },
                          }),
                        ],
                      }),
                    ],
                  })
              ),
            ],
          })
        );
      }

      colTables.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          layout: TableLayoutType.FIXED,
          borders: {
            top: thinBorder,
            bottom: thinBorder,
            left: thinBorder,
            right: thinBorder,
            insideHorizontal: noBorder,
            insideVertical: noBorder,
          },
          rows: tRows,
        })
      );
    }

    const colWidthPct = Math.floor(100 / numCols);
    const part1Wrapper = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      layout: TableLayoutType.FIXED,
      borders: {
        top: noBorder,
        bottom: noBorder,
        left: noBorder,
        right: noBorder,
        insideHorizontal: noBorder,
        insideVertical: noBorder,
      },
      rows: [
        new TableRow({
          children: colTables.map((tbl, idx) =>
            new TableCell({
              width: { size: colWidthPct, type: WidthType.PERCENTAGE },
              margins: {
                top: 0,
                bottom: 0,
                left: idx === 0 ? 0 : 45,
                right: idx === colTables.length - 1 ? 0 : 45,
              },
              children: [tbl],
            })
          ),
        }),
      ],
    });
    bodyChildren.push(part1Wrapper);
  }

  // 4. Part II: True / False
  if (template.part2Count > 0) {
    bodyChildren.push(
      new Paragraph({
        spacing: { before: 120, after: 60 },
        children: [
          makeRun('PHẦN II. Câu trắc nghiệm đúng sai (Mỗi ý a, b, c, d chọn Đ hoặc S)', {
            bold: true,
            size: 20,
          }),
        ],
      })
    );

    const blocksPerRow = template.part2Count <= 4 ? template.part2Count : 4;
    const blockTables: Table[] = [];
    for (let q = 1; q <= template.part2Count; q++) {
      const bRows: TableRow[] = [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 34, type: WidthType.PERCENTAGE },
              shading: { fill: 'F1F5F9' },
              borders: { top: thinBorder, bottom: thinBorder, left: noBorder, right: noBorder },
              margins: { top: 35, bottom: 35, left: 40, right: 20 },
              children: [
                new Paragraph({
                  children: [makeRun(`Câu ${q}`, { bold: true, size: 17 })],
                }),
              ],
            }),
            new TableCell({
              width: { size: 33, type: WidthType.PERCENTAGE },
              shading: { fill: 'F1F5F9' },
              borders: { top: thinBorder, bottom: thinBorder, left: noBorder, right: noBorder },
              margins: { top: 35, bottom: 35, left: 20, right: 20 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [makeRun('Đúng', { bold: true, size: 16 })],
                }),
              ],
            }),
            new TableCell({
              width: { size: 33, type: WidthType.PERCENTAGE },
              shading: { fill: 'F1F5F9' },
              borders: { top: thinBorder, bottom: thinBorder, left: noBorder, right: noBorder },
              margins: { top: 35, bottom: 35, left: 20, right: 20 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [makeRun('Sai', { bold: true, size: 16 })],
                }),
              ],
            }),
          ],
        }),
        ...(['a', 'b', 'c', 'd'] as const).map((sk) =>
          new TableRow({
            children: [
              new TableCell({
                borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                margins: { top: 22, bottom: 22, left: 60, right: 20 },
                verticalAlign: VerticalAlign.CENTER,
                children: [
                  new Paragraph({
                    children: [makeRun(`${sk})`, { bold: true, size: 17 })],
                  }),
                ],
              }),
              ...(['Đ', 'S'] as const).map((lbl) =>
                new TableCell({
                  borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                  margins: { top: 20, bottom: 20, left: 10, right: 10 },
                  verticalAlign: VerticalAlign.CENTER,
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        new ImageRun({
                          type: 'png',
                          data: getBubbleBytes(lbl, false),
                          transformation: { width: 15, height: 15 },
                        }),
                      ],
                    }),
                  ],
                })
              ),
            ],
          })
        ),
      ];

      blockTables.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          layout: TableLayoutType.FIXED,
          borders: {
            top: thinBorder,
            bottom: thinBorder,
            left: thinBorder,
            right: thinBorder,
            insideHorizontal: noBorder,
            insideVertical: noBorder,
          },
          rows: bRows,
        })
      );
    }

    for (let rIdx = 0; rIdx < blockTables.length; rIdx += blocksPerRow) {
      const slice = blockTables.slice(rIdx, rIdx + blocksPerRow);
      const wPct = Math.floor(100 / slice.length);
      bodyChildren.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          layout: TableLayoutType.FIXED,
          borders: {
            top: noBorder,
            bottom: noBorder,
            left: noBorder,
            right: noBorder,
            insideHorizontal: noBorder,
            insideVertical: noBorder,
          },
          rows: [
            new TableRow({
              children: slice.map((tbl, idx) =>
                new TableCell({
                  width: { size: wPct, type: WidthType.PERCENTAGE },
                  margins: {
                    top: 0,
                    bottom: 60,
                    left: idx === 0 ? 0 : 45,
                    right: idx === slice.length - 1 ? 0 : 45,
                  },
                  children: [tbl],
                })
              ),
            }),
          ],
        })
      );
    }
  }

  // 5. Part III: Essay Area
  if (template.includePart3Essay) {
    const lineCount = geom.part3Section.boxH > 260 ? 8 : 5;
    const dottedLine =
      '................................................................................................................................................';
    bodyChildren.push(new Paragraph({ spacing: { before: 90, after: 0 }, children: [] }));
    bodyChildren.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        layout: TableLayoutType.FIXED,
        borders: {
          top: thinBorder,
          bottom: thinBorder,
          left: thinBorder,
          right: thinBorder,
          insideHorizontal: thinBorder,
          insideVertical: noBorder,
        },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                shading: { fill: 'F1F5F9' },
                margins: { top: 45, bottom: 45, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    children: [
                      makeRun(
                        'PHẦN III. TỰ LUẬN (Thí sinh làm bài trực tiếp vào phần giấy dưới đây)',
                        { bold: true, size: 18 }
                      ),
                    ],
                  }),
                ],
              }),
            ],
          }),
          new TableRow({
            children: [
              new TableCell({
                margins: { top: 90, bottom: 90, left: 100, right: 100 },
                children: Array.from({ length: lineCount }).map(
                  () =>
                    new Paragraph({
                      spacing: { after: 140 },
                      children: [makeRun(dottedLine, { size: 17, color: 'CBD5E1' })],
                    })
                ),
              }),
            ],
          }),
        ],
      })
    );
  }

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: fontName,
            size: 18,
            color: '0F172A',
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: 11906, // 210mm in twips
              height: 16838, // 297mm in twips
            },
            margin: {
              top: 720, // 12.7mm
              bottom: 620,
              left: 720,
              right: 720,
              header: 280,
            },
          },
        },
        headers: {
          default: new Header({
            children: [floatingAnchorParagraph],
          }),
        },
        children: bodyChildren,
      },
    ],
  });

  // Ensure Header is built using proper Header class from docx if available; wait — let's double check docx v9 Header export!
  const blob = await Packer.toBlob(doc);
  const slug = sanitizeFileSlug(template.title || 'Phieu_OMR_A4');
  triggerBlobDownload(blob, `Phieu_OMR_${slug}_${new Date().toISOString().slice(0, 10)}.docx`);
}

/**
 * Exports a crisp Unicode Vietnamese A4 PDF report for batch OMR grading results.
 */
export async function exportBatchResultsReportPdf(
  records: OMRGradedRecord[],
  template?: OMRTemplateConfig | null
): Promise<void> {
  if (records.length === 0) return;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const W = 1240; // ~150 DPI crisp A4 report canvas
  const H = 1754;
  const ROWS_PER_FIRST_PAGE = 26;
  const ROWS_PER_NEXT_PAGE = 32;

  const totalCount = records.length;
  const avgScore =
    totalCount > 0
      ? (records.reduce((acc, r) => acc + r.totalScore, 0) / totalCount).toFixed(2)
      : '0.00';
  const maxScoreVal = totalCount > 0 ? Math.max(...records.map((r) => r.totalScore)).toFixed(2) : '0';
  const minScoreVal = totalCount > 0 ? Math.min(...records.map((r) => r.totalScore)).toFixed(2) : '0';
  const reviewCount = records.filter((r) => r.needsReview).length;

  const sorted = [...records].sort((a, b) => {
    const c = (a.className || '').localeCompare(b.className || '', 'vi');
    if (c !== 0) return c;
    return (a.sbd || '').localeCompare(b.sbd || '', 'vi');
  });

  // Chunk into pages
  const chunks: OMRGradedRecord[][] = [];
  if (sorted.length <= ROWS_PER_FIRST_PAGE) {
    chunks.push(sorted);
  } else {
    chunks.push(sorted.slice(0, ROWS_PER_FIRST_PAGE));
    for (let i = ROWS_PER_FIRST_PAGE; i < sorted.length; i += ROWS_PER_NEXT_PAGE) {
      chunks.push(sorted.slice(i, i + ROWS_PER_NEXT_PAGE));
    }
  }

  let globalRowOffset = 0;

  for (let p = 0; p < chunks.length; p++) {
    const pageRows = chunks[p];
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    let y = 64;
    const left = 64;
    const right = W - 64;
    const contentW = right - left;

    // Header on page 1
    if (p === 0) {
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 20px Arial, Helvetica, sans-serif';
      ctx.fillText((template?.schoolName || 'BÁO CÁO KẾT QUẢ CHẤM THI OMR').toUpperCase(), left, y);
      y += 32;

      ctx.font = 'bold 26px Arial, Helvetica, sans-serif';
      ctx.fillText(
        `BẢNG TỔNG HỢP ĐIỂM: ${(template?.title || 'KỲ KIỂM TRA OMR').toUpperCase()}`,
        left,
        y
      );
      y += 26;

      ctx.fillStyle = '#475569';
      ctx.font = '16px Arial, Helvetica, sans-serif';
      ctx.fillText(
        `Môn: ${template?.subjectName || '---'}   ·   Ngày xuất: ${new Date().toLocaleString('vi-VN')}`,
        left,
        y
      );
      y += 28;

      // Summary strip
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(left, y, contentW, 68);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(left, y, contentW, 68);

      const stats = [
        { lbl: 'Tổng số bài', val: String(totalCount) },
        { lbl: 'Điểm trung bình', val: `${avgScore}` },
        { lbl: 'Cao nhất', val: `${maxScoreVal}` },
        { lbl: 'Thấp nhất', val: `${minScoreVal}` },
        { lbl: 'Cần kiểm tra', val: String(reviewCount) },
      ];
      const cellW = contentW / stats.length;
      stats.forEach((st, idx) => {
        const sx = left + idx * cellW + 18;
        ctx.fillStyle = '#64748b';
        ctx.font = '14px Arial, Helvetica, sans-serif';
        ctx.fillText(st.lbl, sx, y + 24);
        ctx.fillStyle = idx === 4 && reviewCount > 0 ? '#b45309' : '#0f172a';
        ctx.font = 'bold 22px Arial, Helvetica, sans-serif';
        ctx.fillText(st.val, sx, y + 52);
      });
      y += 96;
    } else {
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 16px Arial, Helvetica, sans-serif';
      ctx.fillText(
        `${template?.title || 'Bảng điểm OMR'} — Trang ${p + 1}/${chunks.length}`,
        left,
        y
      );
      y += 26;
    }

    // Table header
    const cols = [
      { label: 'STT', w: 58, align: 'center' as const },
      { label: 'SBD', w: 105, align: 'left' as const },
      { label: 'Họ và tên thí sinh', w: 280, align: 'left' as const },
      { label: 'Lớp', w: 92, align: 'center' as const },
      { label: 'Mã đề', w: 85, align: 'center' as const },
      { label: 'P.I', w: 80, align: 'right' as const },
      { label: 'P.II', w: 80, align: 'right' as const },
      { label: 'P.III', w: 80, align: 'right' as const },
      { label: 'Tổng điểm', w: 112, align: 'right' as const },
      { label: 'Trạng thái', w: contentW - (58 + 105 + 280 + 92 + 85 + 80 + 80 + 80 + 112), align: 'center' as const },
    ];

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(left, y, contentW, 38);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 15px Arial, Helvetica, sans-serif';
    let cx = left;
    cols.forEach((col) => {
      const tx =
        col.align === 'center'
          ? cx + col.w / 2
          : col.align === 'right'
          ? cx + col.w - 10
          : cx + 10;
      ctx.textAlign = col.align;
      ctx.fillText(col.label, tx, y + 24);
      cx += col.w;
    });
    ctx.textAlign = 'left';
    y += 38;

    // Rows
    const rowH = 42;
    pageRows.forEach((r, idx) => {
      const stt = globalRowOffset + idx + 1;
      if (idx % 2 === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(left, y, contentW, rowH);
      }
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.strokeRect(left, y, contentW, rowH);

      const vals = [
        String(stt),
        r.sbd || '---',
        (r.studentName || 'Chưa rõ').slice(0, 28),
        r.className || '---',
        r.examCode || '---',
        r.part1Score.toFixed(2),
        r.part2Score.toFixed(2),
        r.part3EssayScore.toFixed(2),
        `${r.totalScore.toFixed(2)}/${r.maxScore}`,
        r.needsReview ? 'Cần kiểm tra' : 'Đã chấm',
      ];

      let rx = left;
      vals.forEach((v, cIdx) => {
        const col = cols[cIdx];
        ctx.fillStyle =
          cIdx === 8
            ? '#047857'
            : cIdx === 9
            ? r.needsReview
              ? '#b45309'
              : '#15803d'
            : '#0f172a';
        ctx.font =
          cIdx === 8 || cIdx === 2
            ? 'bold 15px Arial, Helvetica, sans-serif'
            : '15px Arial, Helvetica, sans-serif';
        const tx =
          col.align === 'center'
            ? rx + col.w / 2
            : col.align === 'right'
            ? rx + col.w - 10
            : rx + 10;
        ctx.textAlign = col.align;
        ctx.fillText(v, tx, y + 26);
        rx += col.w;
      });
      ctx.textAlign = 'left';
      y += rowH;
    });

    globalRowOffset += pageRows.length;

    // Footer
    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`Trang ${p + 1} / ${chunks.length}`, right, H - 36);
    ctx.textAlign = 'left';

    if (p > 0) pdf.addPage('a4', 'portrait');
    const imgUrl = c.toDataURL('image/png');
    pdf.addImage(imgUrl, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
    c.width = 0;
    c.height = 0;
  }

  const slug = sanitizeFileSlug(template?.title || 'Ket_Qua_OMR');
  pdf.save(`Bao_Cao_OMR_${slug}_${new Date().toISOString().slice(0, 10)}.pdf`);
}
