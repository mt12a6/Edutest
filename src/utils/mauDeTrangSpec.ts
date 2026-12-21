import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import QRCode from 'qrcode';
import {
  OMROptionLetter,
  OMRSubKey,
  OMRTrueFalseValue,
} from '../types/omr';
import { Exam, Question } from '../types';
import {
  resolveOrderedExamQuestionsByCode,
} from './regularAnswerSheetUtils';

/**
 * Exact measured geometry from the original user PDF:
 * `/public/assets/aistudio/mau_de-trang_32982eff.pdf`
 *
 * A4 dimensions: 595.32 pt × 841.92 pt (210.02 mm × 297.01 mm).
 * All Y coordinates below are TOP-DOWN in PDF points (0 = top edge, 841.92 = bottom edge).
 * When drawing with pdf-lib (bottom-up), use `toPdfY(yTop) = PAGE_H - yTop`.
 */
export const MAU_DE_TEMPLATE_ID = 'mau_de_trang_v1';
export const MAU_DE_TEMPLATE_VERSION = '1.0';
export const MAU_DE_PDF_URL = '/assets/aistudio/mau_de-trang_32982eff.pdf';

export const MAU_DE_PAGE_W = 595.32;
export const MAU_DE_PAGE_H = 841.92;

/** Canonical warp canvas resolution = 2× PDF points for sub-pixel bubble precision */
export const MAU_DE_CANON_SCALE = 2;
export const MAU_DE_CANON_W = Math.round(MAU_DE_PAGE_W * MAU_DE_CANON_SCALE); // 1191
export const MAU_DE_CANON_H = Math.round(MAU_DE_PAGE_H * MAU_DE_CANON_SCALE); // 1684

/**
 * Verified blank-margin fiducial markers (all 4 corners 36×36pt have ink=0 in original PDF).
 * Margin from paper edge = 15pt (~5.29mm >= 4.5mm BGD standard).
 */
export const MAU_DE_FIDUCIAL_SIZE = 18; // pt (6.35mm)
export const MAU_DE_FIDUCIAL_INNER_WHITE = 10.8; // pt
export const MAU_DE_FIDUCIAL_INNER_CORE = 4.6; // pt
export const MAU_DE_FIDUCIAL_CENTER_OFFSET = 24; // pt from edge (edge clearance = 15pt = 5.29mm)

export const MAU_DE_FIDUCIALS = {
  tl: { x: MAU_DE_FIDUCIAL_CENTER_OFFSET, y: MAU_DE_FIDUCIAL_CENTER_OFFSET },
  tr: { x: MAU_DE_PAGE_W - MAU_DE_FIDUCIAL_CENTER_OFFSET, y: MAU_DE_FIDUCIAL_CENTER_OFFSET },
  br: { x: MAU_DE_PAGE_W - MAU_DE_FIDUCIAL_CENTER_OFFSET, y: MAU_DE_PAGE_H - MAU_DE_FIDUCIAL_CENTER_OFFSET },
  bl: { x: MAU_DE_FIDUCIAL_CENTER_OFFSET, y: MAU_DE_PAGE_H - MAU_DE_FIDUCIAL_CENTER_OFFSET },
} as const;

/**
 * Top margin orientation & page-side bars (y_top = 21..27pt, well above content top 42.47pt).
 * - Front (Page 1): 1 solid bar at [44..74]
 * - Back  (Page 2): 2 solid bars at [44..60] and [66..82]
 * Opposite corner (bottom-right top-bar mirror) is always blank for 0° vs 180° detection.
 */
export const MAU_DE_ORIENTATION_BARS = {
  yTop: 20.5,
  height: 7,
  page1Bar: { x: 44, w: 30 },
  page2BarA: { x: 44, w: 16 },
  page2BarB: { x: 66, w: 16 },
  /** Secondary probe zone right side of top bar (blank on P1, solid small notch on P2) */
  topSideProbe: { x: 68, w: 12, yTop: 20.5, h: 7 },
} as const;

/**
 * Fixed QR code slot in the empty bottom-right margin (x=[508..552], y_top=[789..833]).
 * Clear of BR fiducial (x>=562.3) and Page 2 "-- Hết --" text (x=277..317, y=776..786).
 */
export const MAU_DE_QR_BOX = {
  x: 500,
  yTop: 785,
  size: 50, // pt (~17.6mm, clear of BR fiducial at x>=562.3 and "-- Hết --" at x<=317)
} as const;

/**
 * Exact measured structural boxes from `mau_de-trang_32982eff.pdf` (top-down pt).
 */
export const MAU_DE_TABLE1 = {
  left: 42.29,
  right: 552.67,
  top: 43.01,
  headerBottom: 59.93,
  bottom: 91.25,
  col1Right: 336.35, // Họ và tên, Lớp, SBD, Mã đề
  col2Right: 465.93, // ĐIỂM THÀNH PHẦN
  /** Crop region for OCR/AI reading of handwritten Student Name, Class, SBD, Exam Code */
  studentInfoCrop: { x: 42, yTop: 58, w: 295, h: 35 },
  /** Crop region for `[   ]` exam code box */
  examCodeCrop: { x: 160, yTop: 73, w: 110, h: 19 },
} as const;

export const MAU_DE_GRID = {
  leftTable: {
    xLines: [
      42.65, 68.57, 90.52, 112.12, 133.71, 155.31, 176.90,
      198.50, 220.46, 242.05, 263.65, 285.24, 306.84, 328.43,
    ] as const,
    yLines: [109.06, 124.18, 139.12, 154.60, 169.72, 185.55] as const,
  },
  rightTable: {
    xLines: [336.35, 368.39, 414.10, 459.81, 505.88, 552.67] as const,
    yLines: [109.06, 124.18, 139.12, 154.60, 169.72, 185.55] as const,
  },
  mcColCentersX: [
    79.54, 101.14, 122.74, 144.33, 165.93, 187.88,
    209.48, 231.07, 252.67, 274.26, 295.86, 317.46,
  ] as const,
  rowCentersY: [132.10, 147.58, 162.70, 177.81] as const,
  tfSubCenters: [
    { subKey: 'a' as OMRSubKey, dCx: 384.04, sCx: 398.08 },
    { subKey: 'b' as OMRSubKey, dCx: 429.75, sCx: 444.15 },
    { subKey: 'c' as OMRSubKey, dCx: 475.46, sCx: 489.86 },
    { subKey: 'd' as OMRSubKey, dCx: 521.89, sCx: 535.93 },
  ] as const,
  bubbleRadiusPt: 3.6,
  /** Content region below the divider line on Page 1 */
  contentStartYTop: 212,
  contentMaxYTop: 778,
  /** Content region on Page 2 */
  page2ContentStartYTop: 42,
  page2ContentMaxYTop: 766,
} as const;

export interface MauDeBubbleCoord<T extends string = string> {
  label: T;
  cxPt: number;
  cyPt: number;
  rPt: number;
  /** Canonical pixel coords (2× PDF pt) */
  cx: number;
  cy: number;
  r: number;
}

export interface MauDeQuestionCoordsMC {
  questionNumber: number; // 1..12
  bubbles: MauDeBubbleCoord<OMROptionLetter>[];
}

export interface MauDeQuestionCoordsTF {
  questionNumber: number; // 13..16 (display label)
  tfIndex: number; // 1..4 (OMR part2 index)
  subs: Record<OMRSubKey, MauDeBubbleCoord<OMRTrueFalseValue>[]>;
}

export function buildExactMauDeBubbleMap(): {
  mcQuestions: MauDeQuestionCoordsMC[];
  tfQuestions: MauDeQuestionCoordsTF[];
} {
  const letters: OMROptionLetter[] = ['A', 'B', 'C', 'D'];
  const rPt = MAU_DE_GRID.bubbleRadiusPt;

  const mcQuestions: MauDeQuestionCoordsMC[] = MAU_DE_GRID.mcColCentersX.map((cxPt, idx) => ({
    questionNumber: idx + 1,
    bubbles: letters.map((label, rIdx) => {
      const cyPt = MAU_DE_GRID.rowCentersY[rIdx];
      return {
        label,
        cxPt,
        cyPt,
        rPt,
        cx: cxPt * MAU_DE_CANON_SCALE,
        cy: cyPt * MAU_DE_CANON_SCALE,
        r: rPt * MAU_DE_CANON_SCALE,
      };
    }),
  }));

  const tfQuestions: MauDeQuestionCoordsTF[] = MAU_DE_GRID.rowCentersY.map((cyPt, rIdx) => {
    const subs = {} as Record<OMRSubKey, MauDeBubbleCoord<OMRTrueFalseValue>[]>;
    for (const sc of MAU_DE_GRID.tfSubCenters) {
      subs[sc.subKey] = [
        {
          label: 'Đ',
          cxPt: sc.dCx,
          cyPt,
          rPt,
          cx: sc.dCx * MAU_DE_CANON_SCALE,
          cy: cyPt * MAU_DE_CANON_SCALE,
          r: rPt * MAU_DE_CANON_SCALE,
        },
        {
          label: 'S',
          cxPt: sc.sCx,
          cyPt,
          rPt,
          cx: sc.sCx * MAU_DE_CANON_SCALE,
          cy: cyPt * MAU_DE_CANON_SCALE,
          r: rPt * MAU_DE_CANON_SCALE,
        },
      ];
    }
    return {
      questionNumber: 13 + rIdx,
      tfIndex: rIdx + 1,
      subs,
    };
  });

  return { mcQuestions, tfQuestions };
}

// ==================== QR CODE PAYLOAD CODEC ====================

export interface MauDeQRPayload {
  /** Schema tag */
  v: string;
  /** Linked EduTest exam id */
  examId: string;
  /** 3-digit (or short) exam code, e.g. '101' */
  examCode: string;
  /** Template identifier */
  templateId: string;
  /** Template version */
  templateVersion: string;
  /** Physical sheet side: 1 = Front (answer grid + P1), 2 = Back (P2/P3 essay) */
  pageIndex: 1 | 2;
  /** Total pages (strictly 2) */
  totalPages: 2;
  /** Unique sheet ID shared identically by Front (1/2) & Back (2/2) of ONE student copy */
  sheetUid: string;
  /** Optional pre-printed Student Code / SBD */
  sbd?: string;
}

function sanitizeQrField(val?: string): string {
  return String(val || '')
    .replace(/[|\r\n=]/g, '')
    .trim()
    .slice(0, 28);
}

/**
 * Compact pipe-delimited payload (Version 2–3 QR, 29×29 modules)
 * so the 50×50pt (17.6×17.6mm) QR stays ultra-crisp on phone cameras & 150 DPI scanners.
 */
export function encodeMauDeQRPayload(payload: MauDeQRPayload): string {
  const tplShort =
    !payload.templateId || payload.templateId === MAU_DE_TEMPLATE_ID
      ? '1'
      : sanitizeQrField(payload.templateId);
  const verShort =
    !payload.templateVersion || payload.templateVersion === MAU_DE_TEMPLATE_VERSION
      ? '1'
      : sanitizeQrField(payload.templateVersion);
  const parts = [
    'E2',
    sanitizeQrField(payload.examId),
    sanitizeQrField(payload.examCode),
    tplShort,
    verShort,
    `${payload.pageIndex}`,
    sanitizeQrField(payload.sheetUid),
    sanitizeQrField(payload.sbd),
  ];
  return parts.join('|');
}

export function decodeMauDeQRPayload(raw: string): MauDeQRPayload | null {
  const text = String(raw || '').trim();
  // Compact E2 format
  if (text.startsWith('E2|')) {
    const f = text.split('|');
    const examId = f[1] || '';
    const examCode = f[2] || '';
    const templateId = !f[3] || f[3] === '1' ? MAU_DE_TEMPLATE_ID : f[3];
    const templateVersion = !f[4] || f[4] === '1' ? MAU_DE_TEMPLATE_VERSION : f[4];
    const pageIndex: 1 | 2 = f[5] === '2' ? 2 : 1;
    const sheetUid = f[6] || '';
    const sbd = f[7] || undefined;
    if (!examId && !sheetUid && !examCode) return null;
    return {
      v: templateVersion,
      examId,
      examCode,
      templateId,
      templateVersion,
      pageIndex,
      totalPages: 2,
      sheetUid,
      sbd,
    };
  }
  // Backward-compatible ED1 key-value format
  if (!text.startsWith('ED1|')) return null;
  const kv: Record<string, string> = {};
  for (const part of text.slice(4).split('|')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    kv[part.slice(0, eqIdx)] = part.slice(eqIdx + 1);
  }
  const pMatch = (kv.p || '').match(/^([12])\/([12])$/);
  const pageIndex: 1 | 2 = pMatch && pMatch[1] === '2' ? 2 : 1;
  if (!kv.e && !kv.u && !kv.c) return null;
  return {
    v: kv.v || MAU_DE_TEMPLATE_VERSION,
    examId: kv.e || '',
    examCode: kv.c || '',
    templateId: kv.t || MAU_DE_TEMPLATE_ID,
    templateVersion: kv.v || MAU_DE_TEMPLATE_VERSION,
    pageIndex,
    totalPages: 2,
    sheetUid: kv.u || '',
    sbd: kv.s || undefined,
  };
}

export function generateMauDeSheetUid(prefix = 'MD'): string {
  const ts = Date.now().toString(36).toUpperCase().slice(-4);
  const rnd = Math.random().toString(36).toUpperCase().slice(2, 6);
  return `${prefix}${ts}${rnd}`;
}

// ==================== PDF STAMPING ON EXACT ORIGINAL `mau_de-trang_32982eff.pdf` ====================

export interface MauDeCopySpec {
  examId: string;
  examCode: string;
  templateId?: string;
  templateVersion?: string;
  sheetUid?: string;
  studentName?: string;
  className?: string;
  sbd?: string;
  /** Optional PNG data URLs rendered transparently for exact Vietnamese exam text overlay */
  page1ContentOverlayPng?: Uint8Array;
  page2ContentOverlayPng?: Uint8Array;
}

function toPdfY(yTop: number, pageH: number): number {
  return pageH - yTop;
}

/**
 * Draws a nested bullseye square fiducial marker (black -> white -> black)
 * centered at (cx, cyTop) in PDF points.
 */
function drawBullseyeMarker(
  page: ReturnType<PDFDocument['getPage']>,
  cx: number,
  cyTop: number,
  pageH: number
) {
  const sOut = MAU_DE_FIDUCIAL_SIZE;
  const sMid = MAU_DE_FIDUCIAL_INNER_WHITE;
  const sCore = MAU_DE_FIDUCIAL_INNER_CORE;

  page.drawRectangle({
    x: cx - sOut / 2,
    y: toPdfY(cyTop + sOut / 2, pageH),
    width: sOut,
    height: sOut,
    color: rgb(0, 0, 0),
  });
  page.drawRectangle({
    x: cx - sMid / 2,
    y: toPdfY(cyTop + sMid / 2, pageH),
    width: sMid,
    height: sMid,
    color: rgb(1, 1, 1),
  });
  page.drawRectangle({
    x: cx - sCore / 2,
    y: toPdfY(cyTop + sCore / 2, pageH),
    width: sCore,
    height: sCore,
    color: rgb(0, 0, 0),
  });
}

function drawOrientationBars(
  page: ReturnType<PDFDocument['getPage']>,
  pageIndex: 1 | 2,
  pageH: number
) {
  const { yTop, height, page1Bar, page2BarA, page2BarB } = MAU_DE_ORIENTATION_BARS;
  if (pageIndex === 1) {
    page.drawRectangle({
      x: page1Bar.x,
      y: toPdfY(yTop + height, pageH),
      width: page1Bar.w,
      height,
      color: rgb(0, 0, 0),
    });
  } else {
    page.drawRectangle({
      x: page2BarA.x,
      y: toPdfY(yTop + height, pageH),
      width: page2BarA.w,
      height,
      color: rgb(0, 0, 0),
    });
    page.drawRectangle({
      x: page2BarB.x,
      y: toPdfY(yTop + height, pageH),
      width: page2BarB.w,
      height,
      color: rgb(0, 0, 0),
    });
  }
}

function drawVectorQrCode(
  page: ReturnType<PDFDocument['getPage']>,
  text: string,
  x: number,
  yTop: number,
  sizePt: number,
  pageH: number
) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const count = qr.modules.size;
  const quiet = 2; // module quiet zone around QR for reliable scanning
  const totalModules = count + quiet * 2;
  const cell = sizePt / totalModules;

  // Clean white quiet-zone backing
  page.drawRectangle({
    x,
    y: toPdfY(yTop + sizePt, pageH),
    width: sizePt,
    height: sizePt,
    color: rgb(1, 1, 1),
  });

  // Merge adjacent horizontal dark modules into wider rectangles for compact PDF streams
  for (let r = 0; r < count; r++) {
    let runStart = -1;
    for (let c = 0; c <= count; c++) {
      const isDark = c < count ? Boolean(qr.modules.get(r, c)) : false;
      if (isDark && runStart === -1) {
        runStart = c;
      } else if (!isDark && runStart !== -1) {
        const runLen = c - runStart;
        page.drawRectangle({
          x: x + (runStart + quiet) * cell,
          y: toPdfY(yTop + (r + quiet + 1) * cell, pageH),
          width: runLen * cell + 0.02,
          height: cell + 0.02,
          color: rgb(0, 0, 0),
        });
        runStart = -1;
      }
    }
  }
}

function asciiSafe(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E]/g, '');
}

/**
 * Stamps 4 corner fiducial markers, orientation/page-side bars, and crisp QR codes
 * DIRECTLY onto the exact original `mau_de-trang_32982eff.pdf` bytes.
 *
 * Guarantees:
 * - Zero redesign, zero font/border/grid alteration, strictly 2 A4 pages per student copy!
 * - Original PDF pages are embedded as isolated Form XObjects (`embedPdf`) so any
 *   Word-exported graphics state/clipping path can NEVER swallow or shift stamped overlays.
 * - Front (Page 1) & Back (Page 2) share the same `sheetUid` inside QR for reliable auto-pairing.
 */
export async function stampOriginalMauDeTrangPdf(
  basePdfBytes: Uint8Array,
  copies: MauDeCopySpec[]
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(basePdfBytes);
  const srcPageCount = srcDoc.getPageCount();
  if (srcPageCount < 1) {
    throw new Error('File PDF mẫu gốc không có trang nào.');
  }

  const outDoc = await PDFDocument.create();
  const font = await outDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await outDoc.embedFont(StandardFonts.HelveticaBold);

  // Embed original template pages once as isolated Form XObjects (reused cleanly across all copies!)
  const embeddedPages = await outDoc.embedPdf(
    srcDoc,
    srcPageCount >= 2 ? [0, 1] : [0]
  );
  const tplP1 = embeddedPages[0];
  const tplP2 = embeddedPages.length >= 2 ? embeddedPages[1] : null;
  const tplW = tplP1.width || MAU_DE_PAGE_W;
  const tplH = tplP1.height || MAU_DE_PAGE_H;

  const safeCopies = copies.length > 0 ? copies : [{ examId: 'MAU', examCode: '101' }];

  for (const copy of safeCopies) {
    const sheetUid = copy.sheetUid || generateMauDeSheetUid();
    const tplId = copy.templateId || MAU_DE_TEMPLATE_ID;
    const tplVer = copy.templateVersion || MAU_DE_TEMPLATE_VERSION;

    // Create two clean A4 pages and draw the exact original pages verbatim
    const page1 = outDoc.addPage([tplW, tplH]);
    page1.drawPage(tplP1, { x: 0, y: 0, width: tplW, height: tplH });

    const page2 = outDoc.addPage([tplW, tplH]);
    if (tplP2) {
      page2.drawPage(tplP2, { x: 0, y: 0, width: tplW, height: tplH });
    }

    const sides: Array<{ page: typeof page1; pageIndex: 1 | 2; overlay?: Uint8Array }> = [
      { page: page1, pageIndex: 1, overlay: copy.page1ContentOverlayPng },
      { page: page2, pageIndex: 2, overlay: copy.page2ContentOverlayPng },
    ];

    for (const side of sides) {
      const { page, pageIndex, overlay } = side;
      const w = page.getWidth();
      const h = page.getHeight();
      const scaleX = w / MAU_DE_PAGE_W;
      const scaleY = h / MAU_DE_PAGE_H;

      // Optional crisp transparent exam content overlay (placed strictly inside white blank zones)
      if (overlay && overlay.length > 0) {
        const pngImg = await outDoc.embedPng(overlay);
        if (pageIndex === 1) {
          const topY = MAU_DE_GRID.contentStartYTop * scaleY;
          const availH = (MAU_DE_GRID.contentMaxYTop - MAU_DE_GRID.contentStartYTop) * scaleY;
          page.drawImage(pngImg, {
            x: 0,
            y: toPdfY(topY + availH, h),
            width: w,
            height: availH,
          });
        } else {
          const topY = MAU_DE_GRID.page2ContentStartYTop * scaleY;
          const availH = (MAU_DE_GRID.page2ContentMaxYTop - MAU_DE_GRID.page2ContentStartYTop) * scaleY;
          page.drawImage(pngImg, {
            x: 0,
            y: toPdfY(topY + availH, h),
            width: w,
            height: availH,
          });
        }
      }

      // 1. Four corner nested bullseye fiducial markers (exact blank corners)
      // Always drawn BEFORE text so machine-vision elements survive even imperfect printer font substitution.
      const corners = [
        MAU_DE_FIDUCIALS.tl,
        MAU_DE_FIDUCIALS.tr,
        MAU_DE_FIDUCIALS.br,
        MAU_DE_FIDUCIALS.bl,
      ];
      for (const c of corners) {
        drawBullseyeMarker(page, c.x * scaleX, c.y * scaleY, h);
      }

      // 2. Asymmetric top orientation & page-side bar(s)
      drawOrientationBars(page, pageIndex, h);

      // 3. Crisp vector QR Code in guaranteed empty bottom-right footer zone
      const qrStr = encodeMauDeQRPayload({
        v: tplVer,
        examId: copy.examId,
        examCode: copy.examCode,
        templateId: tplId,
        templateVersion: tplVer,
        pageIndex,
        totalPages: 2,
        sheetUid,
        sbd: copy.sbd,
      });
      const qrSize = MAU_DE_QR_BOX.size * Math.min(scaleX, scaleY);
      const qrX = MAU_DE_QR_BOX.x * scaleX;
      const qrYTop = MAU_DE_QR_BOX.yTop * scaleY;
      drawVectorQrCode(page, qrStr, qrX, qrYTop, qrSize, h);

      // 4. Optional pre-printed metadata overlay inside Table 1 blank spaces (does not move borders!)
      if (pageIndex === 1 && (copy.examCode || copy.sbd || copy.className || copy.studentName)) {
        if (copy.examCode) {
          page.drawText(asciiSafe(copy.examCode), {
            x: 205 * scaleX,
            y: toPdfY(85.5 * scaleY, h),
            size: 10,
            font: fontBold,
            color: rgb(0.05, 0.05, 0.05),
          });
        }
        if (copy.sbd) {
          page.drawText(asciiSafe(copy.sbd), {
            x: 128 * scaleX,
            y: toPdfY(85.5 * scaleY, h),
            size: 9.5,
            font: fontBold,
            color: rgb(0.05, 0.05, 0.05),
          });
        }
        if (copy.className) {
          page.drawText(asciiSafe(copy.className), {
            x: 71 * scaleX,
            y: toPdfY(85.5 * scaleY, h),
            size: 9.5,
            font,
            color: rgb(0.05, 0.05, 0.05),
          });
        }
      }

      // Tiny ASCII label next to top orientation bar for human clarity (stays above y=30pt)
      page.drawText(
        `EDUTEST-OMR | ${pageIndex === 1 ? 'MAT 1/2' : 'MAT 2/2'} | MA DE: ${asciiSafe(copy.examCode || '---')} | PHIEU: ${asciiSafe(sheetUid)}`,
        {
          x: 92 * scaleX,
          y: toPdfY(26.5 * scaleY, h),
          size: 7.2,
          font: fontBold,
          color: rgb(0.25, 0.25, 0.25),
        }
      );

      // Tiny footer ID string aligned left (does not collide with centered "-- Hết --")
      page.drawText(
        `P${pageIndex}/2  ID:${asciiSafe(sheetUid)}  MD:${asciiSafe(copy.examCode || '---')}${copy.sbd ? `  SBD:${asciiSafe(copy.sbd)}` : ''}  TPL:${asciiSafe(tplId)}@${asciiSafe(tplVer)}`,
        {
          x: 44 * scaleX,
          y: toPdfY(821 * scaleY, h),
          size: 6.5,
          font,
          color: rgb(0.35, 0.35, 0.35),
        }
      );
    }
  }

  return await outDoc.save();
}

/**
 * Fetches the exact original `mau_de-trang_32982eff.pdf` bytes in the browser.
 */
export async function fetchOriginalMauDeTrangPdfBytes(): Promise<Uint8Array> {
  const res = await fetch(MAU_DE_PDF_URL);
  if (!res.ok) {
    throw new Error(`Không thể tải file mẫu gốc (${res.status}).`);
  }
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

// ==================== OPTIONAL CRISP VIETNAMESE EXAM CONTENT OVERLAY (2-PAGE A4) ====================

function stripHtmlPlain(html: string): string {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const out: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let line = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = `${line} ${words[i]}`;
      if (ctx.measureText(test).width <= maxWidth) {
        line = test;
      } else {
        out.push(line);
        line = words[i];
      }
    }
    out.push(line);
  }
  return out;
}

/**
 * Renders full Unicode Vietnamese exam questions (Phần I, II, III Tự luận + dotted writing lines)
 * into transparent PNG overlays fitting strictly into Page 1 (below divider y=212pt) and
 * Page 2 (above "-- Hết --"), preserving the original 2-page A4 `mau de-trang.pdf` without adding Page 3!
 */
export async function renderExamContentOverlaysForMauDe(
  exam: Exam,
  questions: Question[],
  examCode: string
): Promise<{ page1Png: Uint8Array; page2Png: Uint8Array }> {
  const DPI_SCALE = 2.4; // crisp ~173 DPI text layer
  const marginX = 42.5 * DPI_SCALE;
  const maxW = (MAU_DE_PAGE_W - 85) * DPI_SCALE;

  const p1H = Math.round((MAU_DE_GRID.contentMaxYTop - MAU_DE_GRID.contentStartYTop) * DPI_SCALE);
  const p2H = Math.round((MAU_DE_GRID.page2ContentMaxYTop - MAU_DE_GRID.page2ContentStartYTop) * DPI_SCALE);
  const W = Math.round(MAU_DE_PAGE_W * DPI_SCALE);

  const c1 = document.createElement('canvas');
  c1.width = W;
  c1.height = p1H;
  const c2 = document.createElement('canvas');
  c2.width = W;
  c2.height = p2H;

  const ctx1 = c1.getContext('2d')!;
  const ctx2 = c2.getContext('2d')!;
  ctx1.textBaseline = 'top';
  ctx2.textBaseline = 'top';

  const { p1, p2, p4 } = resolveOrderedExamQuestionsByCode(exam, questions, examCode);

  interface StyledLine {
    text: string;
    bold?: boolean;
    italic?: boolean;
    sizePt: number;
    spaceAfterPt?: number;
    indentPt?: number;
    isDotted?: boolean;
  }

  const lines: StyledLine[] = [];

  if (p1.length > 0) {
    lines.push({
      text: `PHẦN I. Trắc nghiệm nhiều lựa chọn`,
      bold: true,
      sizePt: 10.5,
      spaceAfterPt: 2,
    });
    p1.forEach((q, idx) => {
      const prompt = stripHtmlPlain(q.prompt);
      lines.push({
        text: `Câu ${idx + 1}. ${prompt}`,
        sizePt: 10,
        spaceAfterPt: 1,
      });
      const rawOpts = q.options;
      const optList: Array<{ key: string; text: string }> = Array.isArray(rawOpts)
        ? rawOpts
        : rawOpts && typeof rawOpts === 'object'
        ? (['A', 'B', 'C', 'D'] as const)
            .filter((k) => Boolean(rawOpts[k]))
            .map((k) => ({ key: k, text: rawOpts[k] }))
        : [];
      const opts = optList
        .map((o) => `${o.key}. ${stripHtmlPlain(o.text)}`)
        .join('     ');
      if (opts) {
        lines.push({
          text: opts,
          sizePt: 9.8,
          indentPt: 10,
          spaceAfterPt: 2.5,
        });
      }
    });
  }

  if (p2.length > 0) {
    lines.push({
      text: `PHẦN II. Trắc nghiệm Đúng – Sai`,
      bold: true,
      sizePt: 10.5,
      spaceAfterPt: 2,
    });
    p2.forEach((q, idx) => {
      const qNum = p1.length + idx + 1;
      lines.push({
        text: `Câu ${qNum}. ${stripHtmlPlain(q.prompt)}`,
        sizePt: 10,
        spaceAfterPt: 1,
      });
      (q.subQuestions || []).forEach((sq) => {
        lines.push({
          text: `${sq.key}) ${stripHtmlPlain(sq.text)}`,
          sizePt: 9.8,
          indentPt: 12,
          spaceAfterPt: 1,
        });
      });
      lines.push({ text: '', sizePt: 3, spaceAfterPt: 1 });
    });
  }

  if (p4.length > 0) {
    lines.push({
      text: `PHẦN III. Tự luận`,
      bold: true,
      sizePt: 10.5,
      spaceAfterPt: 2,
    });
    p4.forEach((q, idx) => {
      const qNum = p1.length + p2.length + idx + 1;
      const ptsStr = q.points ? ` (${String(q.points).replace('.', ',')} điểm)` : '';
      lines.push({
        text: `Câu ${qNum}.${ptsStr} ${stripHtmlPlain(q.prompt)}`,
        sizePt: 10,
        spaceAfterPt: 2,
      });
      const dotCount = p4.length <= 2 ? 12 : p4.length === 3 ? 9 : 6;
      for (let d = 0; d < dotCount; d++) {
        lines.push({ text: '', sizePt: 12, isDotted: true, spaceAfterPt: 1 });
      }
    });
  }

  // Adaptive font scale so ALL questions fit tightly onto strictly 2 pages without overflowing!
  let fontScale = 1.0;
  const computeTotalHeight = (scale: number) => {
    let curPage = 1;
    let y = 0;
    const limit = (p: number) => (p === 1 ? p1H : p2H);
    const ctx = ctx1;
    for (const item of lines) {
      if (item.isDotted) {
        const lh = item.sizePt * scale * DPI_SCALE;
        if (y + lh > limit(curPage)) {
          if (curPage === 1) {
            curPage = 2;
            y = 0;
          } else {
            return Infinity;
          }
        }
        y += lh + (item.spaceAfterPt || 0) * scale * DPI_SCALE;
        continue;
      }
      const fSize = Math.max(6.2, item.sizePt * scale) * DPI_SCALE;
      ctx.font = `${item.bold ? '700' : '400'} ${fSize}px "Times New Roman", Times, serif`;
      const indent = (item.indentPt || 0) * DPI_SCALE;
      const wrapped = wrapLines(ctx, item.text, maxW - indent);
      const lineH = fSize * 1.24;
      for (let wi = 0; wi < wrapped.length; wi++) {
        if (y + lineH > limit(curPage)) {
          if (curPage === 1) {
            curPage = 2;
            y = 0;
          } else {
            return Infinity;
          }
        }
        y += lineH;
      }
      y += (item.spaceAfterPt || 0) * scale * DPI_SCALE;
    }
    return y;
  };

  while (fontScale > 0.62 && computeTotalHeight(fontScale) === Infinity) {
    fontScale -= 0.04;
  }

  // Draw onto c1 & c2
  let curPage = 1;
  let y = 0;
  const getCtx = () => (curPage === 1 ? ctx1 : ctx2);
  const getLim = () => (curPage === 1 ? p1H : p2H);

  for (const item of lines) {
    if (item.isDotted) {
      const lh = item.sizePt * fontScale * DPI_SCALE;
      if (y + lh > getLim()) {
        if (curPage === 1) {
          curPage = 2;
          y = 0;
        } else {
          break;
        }
      }
      const ctx = getCtx();
      ctx.save();
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.55)';
      ctx.lineWidth = 0.8 * DPI_SCALE;
      ctx.setLineDash([1.2 * DPI_SCALE, 2.2 * DPI_SCALE]);
      ctx.beginPath();
      ctx.moveTo(marginX, y + lh * 0.85);
      ctx.lineTo(marginX + maxW, y + lh * 0.85);
      ctx.stroke();
      ctx.restore();
      y += lh + (item.spaceAfterPt || 0) * fontScale * DPI_SCALE;
      continue;
    }

    const fSize = Math.max(6.2, item.sizePt * fontScale) * DPI_SCALE;
    const indent = (item.indentPt || 0) * DPI_SCALE;
    ctx1.font = `${item.bold ? '700' : '400'} ${fSize}px "Times New Roman", Times, serif`;
    const wrapped = wrapLines(ctx1, item.text, maxW - indent);
    const lineH = fSize * 1.24;

    for (const ln of wrapped) {
      if (y + lineH > getLim()) {
        if (curPage === 1) {
          curPage = 2;
          y = 0;
        } else {
          break;
        }
      }
      const ctx = getCtx();
      ctx.font = `${item.bold ? '700' : '400'} ${fSize}px "Times New Roman", Times, serif`;
      ctx.fillStyle = '#0f172a';
      ctx.fillText(ln, marginX + indent, y);
      y += lineH;
    }
    y += (item.spaceAfterPt || 0) * fontScale * DPI_SCALE;
  }

  const toBytes = async (canvas: HTMLCanvasElement): Promise<Uint8Array> => {
    const dataUrl = canvas.toDataURL('image/png');
    const b64 = dataUrl.split(',')[1] || '';
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    canvas.width = 0;
    canvas.height = 0;
    return arr;
  };

  const page1Png = await toBytes(c1);
  const page2Png = await toBytes(c2);
  return { page1Png, page2Png };
}
