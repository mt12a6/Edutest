import jsQR from 'jsqr';
import {
  OMRBubbleMeasurement,
  OMROptionLetter,
  OMRSubKey,
  OMRTemplateConfig,
  OMRTrueFalseValue,
} from '../types/omr';
import {
  buildExactMauDeBubbleMap,
  decodeMauDeQRPayload,
  MAU_DE_CANON_H,
  MAU_DE_CANON_SCALE,
  MAU_DE_CANON_W,
  MAU_DE_FIDUCIAL_SIZE,
  MAU_DE_FIDUCIALS,
  MAU_DE_GRID,
  MAU_DE_ORIENTATION_BARS,
  MAU_DE_PAGE_H,
  MAU_DE_PAGE_W,
  MAU_DE_QR_BOX,
  MAU_DE_TABLE1,
  MauDeQRPayload,
} from './mauDeTrangSpec';
import { analyzeOMRImageData } from './omrVisionEngine';

export type MauDeBubbleMarkType =
  | 'solid_filled' // Tô hoàn chỉnh (●)
  | 'crossed_x'    // Đánh dấu X theo hướng dẫn gốc (ⓧ)
  | 'circled_outer'// Khoanh vòng ngoài đậm theo hướng dẫn gốc (◉)
  | 'partial'      // Tô chưa đủ / gạch thiếu nét
  | 'faint'        // Tô mờ
  | 'erased'       // Tẩy / sửa còn vết lem
  | 'blank';       // Trống

export interface MauDeBubbleReadDetail {
  label: string;
  cx: number; // canonical 1191×1684 coords
  cy: number;
  r: number;
  markType: MauDeBubbleMarkType;
  coreMeanDark: number;
  coreDarkRatio: number;
  coreP25Dark: number;
  edgeMin8: number;
  spokeContrast: number;
  outerFraction: number;
  ringResidue: number;
  fillScore: number; // 0..1 display
}

export type MauDeRowState =
  | 'selected'
  | 'blank'
  | 'multiple'
  | 'faint'
  | 'partial'
  | 'erased'
  | 'ambiguous';

export interface MauDeRowReadResult<T extends string> {
  state: MauDeRowState;
  /** Auto-selected answer ONLY when confident; null whenever manual review is required */
  value: T | null;
  /** Best guess shown as hint to teacher when uncertain */
  suggestedValue: T | null;
  candidates: T[];
  confidence: number; // 0..1
  needsManualReview: boolean;
  reason?: string;
  bubbles: MauDeBubbleReadDetail[];
}

export interface MauDeScannedPageResult {
  id: string;
  fileName: string;
  sourcePageNumber: number;
  detected: boolean;
  detectionMethod: 'bullseye_homography' | 'table_fallback' | 'failed';
  orientationDeg: 0 | 90 | 180 | 270;
  pageSide: 1 | 2 | 'unknown';
  pageSideSource: 'qr' | 'orientation_bar' | 'grid_detect' | 'unknown';
  qrPayload: MauDeQRPayload | null;
  qrRawText: string | null;
  markerCountFound: number;
  quadCorners: Array<{ x: number; y: number }> | null;
  gridOffsetX: number;
  gridOffsetY: number;
  brightness: number;
  contrast: number;
  sharpness: number;
  skewRatio: number;
  warnings: string[];
  part1Readings: Record<number, MauDeRowReadResult<OMROptionLetter>>; // 1..12
  part2Readings: Record<number, Record<OMRSubKey, MauDeRowReadResult<OMRTrueFalseValue>>>; // 1..4 (Q13..16)
  /** Pre-filled or cropped previews (generated in browser) */
  warpedPreviewDataUrl?: string;
  originalPreviewDataUrl?: string;
  annotatedPreviewDataUrl?: string;
  studentInfoCropDataUrl?: string;
  essayRegionCropDataUrl?: string;
  processingMs: number;
  failureReason?: string;
}

export interface MauDePairedSheet {
  pairId: string;
  pairStatus: 'paired' | 'front_only' | 'back_only';
  pairMethod: 'qr_sheet_uid' | 'sbd_and_code' | 'adjacent_order' | 'single_page';
  sheetUid: string;
  examId: string;
  examCode: string;
  sbd: string;
  studentName: string;
  className: string;
  frontPage: MauDeScannedPageResult | null;
  backPage: MauDeScannedPageResult | null;
  needsReview: boolean;
  reviewReasons: string[];
}

interface Pt {
  x: number;
  y: number;
}

interface MarkerCand {
  x: number;
  y: number;
  size: number;
  score: number;
}

// ==================== LOW-LEVEL IMAGE HELPERS ====================

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function buildInkGray(data: Uint8ClampedArray, w: number, h: number): {
  gray: Uint8Array;
  brightness: number;
  contrast: number;
  p10: number;
  p90: number;
} {
  const n = w * h;
  const gray = new Uint8Array(n);
  const hist = new Uint32Array(256);
  let sum = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const minCh = r < g ? (r < b ? r : b) : g < b ? g : b;
    // Emphasize blue/red/purple ink channels like black graphite
    const ink = Math.round(0.62 * luma + 0.38 * minCh);
    gray[i] = ink;
    sum += luma;
    hist[clamp(Math.round(luma), 0, 255)]++;
  }
  const perc = (frac: number) => {
    const target = Math.floor(n * frac);
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= target) return i;
    }
    return 255;
  };
  const p10 = perc(0.1);
  const p90 = perc(0.9);
  return {
    gray,
    brightness: Math.round(sum / n),
    contrast: p90 - p10,
    p10,
    p90,
  };
}

function computeSharpness(gray: Uint8Array, w: number, h: number): number {
  let sum = 0;
  let count = 0;
  const step = Math.max(2, Math.floor(Math.min(w, h) / 280));
  for (let y = step; y < h - step; y += step) {
    const off = y * w;
    for (let x = step; x < w - step; x += step) {
      const c = gray[off + x] * 4;
      const lap = Math.abs(
        c - gray[off + x - 1] - gray[off + x + 1] - gray[off - w + x] - gray[off + w + x]
      );
      sum += lap;
      count++;
    }
  }
  return count > 0 ? Number((sum / count).toFixed(1)) : 0;
}

function smooth3x3(gray: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = y > 0 ? y - 1 : 0;
    const y2 = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      const x0 = x > 0 ? x - 1 : 0;
      const x2 = x < w - 1 ? x + 1 : w - 1;
      out[y * w + x] =
        (gray[y0 * w + x0] +
          gray[y0 * w + x] +
          gray[y0 * w + x2] +
          gray[y * w + x0] +
          gray[y * w + x] * 2 +
          gray[y * w + x2] +
          gray[y2 * w + x0] +
          gray[y2 * w + x] +
          gray[y2 * w + x2]) /
        10;
    }
  }
  return out;
}

function buildIntegral(gray: Uint8Array, w: number, h: number): Float64Array {
  const intg = new Float64Array((w + 1) * (h + 1));
  const stride = w + 1;
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    const gOff = (y - 1) * w;
    const iOff = y * stride;
    const pOff = (y - 1) * stride;
    for (let x = 1; x <= w; x++) {
      rowSum += gray[gOff + x - 1];
      intg[iOff + x] = intg[pOff + x] + rowSum;
    }
  }
  return intg;
}

function adaptiveBin(
  gray: Uint8Array,
  intg: Float64Array,
  w: number,
  h: number,
  r: number,
  ratio = 0.85,
  bias = 10
): Uint8Array {
  const bin = new Uint8Array(w * h);
  const stride = w + 1;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h - 1, y + r);
    const r0 = y0 * stride;
    const r1 = (y1 + 1) * stride;
    const outOff = y * w;
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w - 1, x + r);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum = intg[r1 + x1 + 1] - intg[r1 + x0] - intg[r0 + x1 + 1] + intg[r0 + x0];
      const mean = sum / area;
      if (gray[outOff + x] < mean * ratio - bias) {
        bin[outOff + x] = 1;
      }
    }
  }
  return bin;
}

function bilinearSample(buf: Uint8Array, w: number, h: number, x: number, y: number): number {
  const cx = clamp(x, 0, w - 1.001);
  const cy = clamp(y, 0, h - 1.001);
  const x0 = cx | 0;
  const y0 = cy | 0;
  const fx = cx - x0;
  const fy = cy - y0;
  const r0 = y0 * w;
  const r1 = r0 + w;
  const top = buf[r0 + x0] + (buf[r0 + x0 + 1] - buf[r0 + x0]) * fx;
  const bot = buf[r1 + x0] + (buf[r1 + x0 + 1] - buf[r1 + x0]) * fx;
  return top + (bot - top) * fy;
}

// ==================== HOMOGRAPHY & WARP ====================

function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > maxAbs) {
        maxAbs = Math.abs(M[r][col]);
        pivRow = r;
      }
    }
    if (maxAbs < 1e-10) return null;
    if (pivRow !== col) {
      const tmp = M[col];
      M[col] = M[pivRow];
      M[pivRow] = tmp;
    }
    const piv = M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= piv;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      if (Math.abs(f) < 1e-12) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

function computeHomography(src: Pt[], dst: Pt[]): number[] | null {
  if (src.length !== 4 || dst.length !== 4) return null;
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinear(A, b);
  return h ? [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1] : null;
}

function warpGray(
  gray: Uint8Array,
  srcW: number,
  srcH: number,
  invH: number[],
  dstW: number,
  dstH: number
): Uint8Array {
  const out = new Uint8Array(dstW * dstH);
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = invH;
  const maxX = srcW - 1.001;
  const maxY = srcH - 1.001;
  for (let v = 0; v < dstH; v++) {
    const off = v * dstW;
    let nx = h1 * v + h2;
    let ny = h4 * v + h5;
    let den = h7 * v + h8;
    for (let u = 0; u < dstW; u++) {
      const x = nx / den;
      const y = ny / den;
      if (x >= 0 && x <= maxX && y >= 0 && y <= maxY) {
        const x0 = x | 0;
        const y0 = y | 0;
        const fx = x - x0;
        const fy = y - y0;
        const r0 = y0 * srcW;
        const r1 = r0 + srcW;
        const top = gray[r0 + x0] + (gray[r0 + x0 + 1] - gray[r0 + x0]) * fx;
        const bot = gray[r1 + x0] + (gray[r1 + x0 + 1] - gray[r1 + x0]) * fx;
        out[off + u] = (top + (bot - top) * fy + 0.5) | 0;
      } else {
        out[off + u] = 248;
      }
      nx += h0;
      ny += h3;
      den += h6;
    }
  }
  return out;
}

function warpRgba(
  rgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  invH: number[],
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = invH;
  const maxX = srcW - 1.001;
  const maxY = srcH - 1.001;
  for (let v = 0; v < dstH; v++) {
    let nx = h1 * v + h2;
    let ny = h4 * v + h5;
    let den = h7 * v + h8;
    let pOut = v * dstW * 4;
    for (let u = 0; u < dstW; u++, pOut += 4) {
      const x = nx / den;
      const y = ny / den;
      if (x >= 0 && x <= maxX && y >= 0 && y <= maxY) {
        const x0 = x | 0;
        const y0 = y | 0;
        const pSrc = (y0 * srcW + x0) * 4;
        out[pOut] = rgba[pSrc];
        out[pOut + 1] = rgba[pSrc + 1];
        out[pOut + 2] = rgba[pSrc + 2];
        out[pOut + 3] = 255;
      } else {
        out[pOut] = 248;
        out[pOut + 1] = 248;
        out[pOut + 2] = 248;
        out[pOut + 3] = 255;
      }
      nx += h0;
      ny += h3;
      den += h6;
    }
  }
  return out;
}

// ==================== NESTED BULLSEYE MARKER DETECTION ====================

function detectBullseyeMarkers(
  bin: Uint8Array,
  gray: Uint8Array,
  w: number,
  h: number
): MarkerCand[] {
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  const minSide = Math.max(10, Math.floor(Math.min(w, h) * 0.014));
  const maxSide = Math.floor(Math.min(w, h) * 0.095);
  const cands: MarkerCand[] = [];

  for (let y = 0; y < h; y++) {
    const rOff = y * w;
    for (let x = 0; x < w; x++) {
      const start = rOff + x;
      if (bin[start] === 0 || visited[start] === 1) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;
      let minX = x, maxX = x, minY = y, maxY = y;
      let area = 0;
      let sumX = 0, sumY = 0;

      while (head < tail) {
        const idx = queue[head++];
        const py = (idx / w) | 0;
        const px = idx - py * w;
        area++;
        sumX += px;
        sumY += py;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;

        if (px > 0 && bin[idx - 1] && !visited[idx - 1]) {
          visited[idx - 1] = 1;
          queue[tail++] = idx - 1;
        }
        if (px < w - 1 && bin[idx + 1] && !visited[idx + 1]) {
          visited[idx + 1] = 1;
          queue[tail++] = idx + 1;
        }
        if (py > 0 && bin[idx - w] && !visited[idx - w]) {
          visited[idx - w] = 1;
          queue[tail++] = idx - w;
        }
        if (py < h - 1 && bin[idx + w] && !visited[idx + w]) {
          visited[idx + w] = 1;
          queue[tail++] = idx + w;
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw < minSide || bh < minSide || bw > maxSide || bh > maxSide) continue;
      const ar = bw / bh;
      if (ar < 0.65 || ar > 1.54) continue;

      const bboxArea = bw * bh;
      const fillRatio = area / bboxArea;
      // Hollow square ring with inner dot has fill ratio roughly 0.42..0.88
      if (fillRatio < 0.36 || fillRatio > 0.90) continue;

      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const side = (bw + bh) / 2;
      const rCore = Math.max(1, Math.round(side * 0.10));
      const rRing = side * 0.24;

      // Sample core darkness (should be dark dot)
      let coreDark = 0, coreCnt = 0;
      for (let dy = -rCore; dy <= rCore; dy++) {
        for (let dx = -rCore; dx <= rCore; dx++) {
          const sx = clamp(Math.round(cx + dx), 0, w - 1);
          const sy = clamp(Math.round(cy + dy), 0, h - 1);
          coreDark += gray[sy * w + sx];
          coreCnt++;
        }
      }
      const coreMean = coreDark / Math.max(1, coreCnt);

      // Sample white moat between outer square and inner core (should be bright)
      let moatSum = 0, moatCnt = 0;
      for (let k = 0; k < 12; k++) {
        const ang = (k * Math.PI * 2) / 12;
        const sx = clamp(Math.round(cx + Math.cos(ang) * rRing), 0, w - 1);
        const sy = clamp(Math.round(cy + Math.sin(ang) * rRing), 0, h - 1);
        moatSum += gray[sy * w + sx];
        moatCnt++;
      }
      const moatMean = moatSum / Math.max(1, moatCnt);

      // Sample outer black ring (u = 0.40 of side)
      let outSum = 0, outCnt = 0;
      for (let k = 0; k < 12; k++) {
        const ang = (k * Math.PI * 2) / 12;
        const sx = clamp(Math.round(cx + Math.cos(ang) * side * 0.39), 0, w - 1);
        const sy = clamp(Math.round(cy + Math.sin(ang) * side * 0.39), 0, h - 1);
        outSum += gray[sy * w + sx];
        outCnt++;
      }
      const outMean = outSum / Math.max(1, outCnt);

      // Bullseye signature: moat significantly brighter than BOTH outer ring AND inner core
      const moatVsOut = moatMean - outMean;
      const moatVsCore = moatMean - coreMean;
      if (moatVsOut < 22 || moatVsCore < 18) continue;

      const centroidDrift = Math.hypot(sumX / area - cx, sumY / area - cy) / side;
      if (centroidDrift > 0.22) continue;

      const score = clamp((moatVsOut + moatVsCore) / 220, 0, 1) * (1 - centroidDrift);
      cands.push({ x: cx, y: cy, size: side, score });
    }
  }

  return cands.sort((a, b) => b.score - a.score);
}

function selectFourCorners(cands: MarkerCand[], w: number, h: number): Pt[] | null {
  if (cands.length < 4) return null;
  const top = cands.slice(0, 18);

  const pickBest = (targetX: number, targetY: number): MarkerCand | null => {
    let best: MarkerCand | null = null;
    let bestCost = Infinity;
    const maxDist = Math.hypot(w, h) * 0.45;
    for (const c of top) {
      const dist = Math.hypot(c.x - targetX, c.y - targetY);
      if (dist > maxDist) continue;
      // Favor high score AND proximity to expected image quadrant corner
      const cost = dist - c.score * Math.min(w, h) * 0.25;
      if (cost < bestCost) {
        bestCost = cost;
        best = c;
      }
    }
    return best;
  };

  const tl = pickBest(0, 0);
  const tr = pickBest(w, 0);
  const br = pickBest(w, h);
  const bl = pickBest(0, h);
  if (!tl || !tr || !br || !bl) return null;

  const unique = new Set([tl, tr, br, bl]);
  if (unique.size !== 4) return null;

  const topW = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const botW = Math.hypot(br.x - bl.x, br.y - bl.y);
  const leftH = Math.hypot(bl.x - tl.x, bl.y - tl.y);
  const rightH = Math.hypot(br.x - tr.x, br.y - tr.y);
  if (Math.min(topW, botW) < w * 0.35 || Math.min(leftH, rightH) < h * 0.35) {
    return null;
  }

  // Ensure consistent marker sizes across all 4 corners (rejects stray noise)
  const sizes = [tl.size, tr.size, br.size, bl.size];
  const minS = Math.min(...sizes);
  const maxS = Math.max(...sizes);
  if (maxS / Math.max(1, minS) > 2.2) return null;

  return [
    { x: tl.x, y: tl.y },
    { x: tr.x, y: tr.y },
    { x: br.x, y: br.y },
    { x: bl.x, y: bl.y },
  ];
}

// ==================== QR DECODING (ROBUST MULTI-CROP) ====================

function tryDecodeQrRegion(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  rw: number,
  rh: number
): string | null {
  const ix0 = clamp(Math.floor(x0), 0, w - 1);
  const iy0 = clamp(Math.floor(y0), 0, h - 1);
  const iw = clamp(Math.ceil(rw), 1, w - ix0);
  const ih = clamp(Math.ceil(rh), 1, h - iy0);
  if (iw < 24 || ih < 24) return null;

  const patch = new Uint8ClampedArray(iw * ih * 4);
  for (let y = 0; y < ih; y++) {
    const srcOff = ((iy0 + y) * w + ix0) * 4;
    const dstOff = y * iw * 4;
    patch.set(rgba.subarray(srcOff, srcOff + iw * 4), dstOff);
  }
  const hit = jsQR(patch, iw, ih, { inversionAttempts: 'attemptBoth' });
  return hit?.data || null;
}

function tryDecodeQrFromGray(
  gray: Uint8Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  rw: number,
  rh: number
): string | null {
  const ix0 = clamp(Math.floor(x0), 0, w - 1);
  const iy0 = clamp(Math.floor(y0), 0, h - 1);
  const iw = clamp(Math.ceil(rw), 1, w - ix0);
  const ih = clamp(Math.ceil(rh), 1, h - iy0);
  if (iw < 24 || ih < 24) return null;
  const patch = new Uint8ClampedArray(iw * ih * 4);
  for (let y = 0; y < ih; y++) {
    for (let x = 0; x < iw; x++) {
      const g = gray[(iy0 + y) * w + (ix0 + x)];
      const p = (y * iw + x) * 4;
      patch[p] = g;
      patch[p + 1] = g;
      patch[p + 2] = g;
      patch[p + 3] = 255;
    }
  }
  const hit = jsQR(patch, iw, ih, { inversionAttempts: 'attemptBoth' });
  return hit?.data || null;
}

function decodeQrRobust(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  canonGray?: Uint8Array
): { raw: string | null; payload: MauDeQRPayload | null } {
  // 1. Canonical bottom-right QR slot (fastest & crispest after homography!)
  if (canonGray) {
    const qx = (MAU_DE_QR_BOX.x - 16) * MAU_DE_CANON_SCALE;
    const qy = (MAU_DE_QR_BOX.yTop - 16) * MAU_DE_CANON_SCALE;
    const qs = (MAU_DE_QR_BOX.size + 32) * MAU_DE_CANON_SCALE;
    const hitCanon = tryDecodeQrFromGray(canonGray, MAU_DE_CANON_W, MAU_DE_CANON_H, qx, qy, qs, qs);
    if (hitCanon) {
      return { raw: hitCanon, payload: decodeMauDeQRPayload(hitCanon) };
    }
  }

  // 2. Source image bottom-right quadrant (covers slightly shifted/tilted shots)
  const hitBR = tryDecodeQrRegion(rgba, w, h, w * 0.65, h * 0.72, w * 0.35, h * 0.28);
  if (hitBR) {
    return { raw: hitBR, payload: decodeMauDeQRPayload(hitBR) };
  }

  // 3. Full image scan (handles upside-down or arbitrary framing)
  const hitFull = jsQR(rgba, w, h, { inversionAttempts: 'dontInvert' });
  if (hitFull?.data) {
    return { raw: hitFull.data, payload: decodeMauDeQRPayload(hitFull.data) };
  }

  // 4. Upside-down top-left quadrant
  const hitTL = tryDecodeQrRegion(rgba, w, h, 0, 0, w * 0.35, h * 0.28);
  if (hitTL) {
    return { raw: hitTL, payload: decodeMauDeQRPayload(hitTL) };
  }

  return { raw: null, payload: null };
}

// ==================== ORIENTATION & PAGE SIDE DETECTION ====================

function sampleRectMeanDarkness(
  gray: Uint8Array,
  w: number,
  h: number,
  xPt: number,
  yTopPt: number,
  wPt: number,
  hPt: number,
  paperWhite: number,
  blackRef: number
): number {
  const dyn = Math.max(30, paperWhite - blackRef);
  const x0 = clamp(Math.round(xPt * MAU_DE_CANON_SCALE), 0, w - 1);
  const x1 = clamp(Math.round((xPt + wPt) * MAU_DE_CANON_SCALE), x0 + 1, w);
  const y0 = clamp(Math.round(yTopPt * MAU_DE_CANON_SCALE), 0, h - 1);
  const y1 = clamp(Math.round((yTopPt + hPt) * MAU_DE_CANON_SCALE), y0 + 1, h);
  let sum = 0, cnt = 0;
  for (let y = y0; y < y1; y++) {
    const off = y * w;
    for (let x = x0; x < x1; x++) {
      sum += clamp((paperWhite - gray[off + x]) / dyn, 0, 1);
      cnt++;
    }
  }
  return cnt > 0 ? sum / cnt : 0;
}

function detectOrientationBarScore(
  canonGray: Uint8Array,
  paperWhite: number,
  blackRef: number
): { isUpsideDown: boolean; barSide: 1 | 2 | 'unknown' } {
  const { yTop, height, page1Bar, page2BarA, page2BarB } = MAU_DE_ORIENTATION_BARS;

  // Top-left barA should always be dark when right-side up
  const tlA = sampleRectMeanDarkness(canonGray, MAU_DE_CANON_W, MAU_DE_CANON_H, page2BarA.x, yTop, page2BarA.w, height, paperWhite, blackRef);
  const tlB = sampleRectMeanDarkness(canonGray, MAU_DE_CANON_W, MAU_DE_CANON_H, page2BarB.x, yTop, page2BarB.w, height, paperWhite, blackRef);
  const tlFull = sampleRectMeanDarkness(canonGray, MAU_DE_CANON_W, MAU_DE_CANON_H, page1Bar.x, yTop, page1Bar.w, height, paperWhite, blackRef);

  // Mirror zone near bottom-right (opposite when upside down 180°)
  const brX = MAU_DE_PAGE_W - (page1Bar.x + page1Bar.w);
  const brY = MAU_DE_PAGE_H - (yTop + height);
  const brOpp = sampleRectMeanDarkness(canonGray, MAU_DE_CANON_W, MAU_DE_CANON_H, brX, brY, page1Bar.w, height, paperWhite, blackRef);

  // NOTE: When flipped 180°, the bottom-right QR (500..550, 785..835) flips onto top-left (45..95, 7..57)
  // overlapping tlA! Check the guaranteed-blank region just below top-right (500..550, 20.5..27.5) and
  // mirrored bottom-left/bottom-right table + orientation bars so QR never masks a 180° flip.
  const brBarA = sampleRectMeanDarkness(
    canonGray,
    MAU_DE_CANON_W,
    MAU_DE_CANON_H,
    MAU_DE_PAGE_W - (page2BarA.x + page2BarA.w),
    brY,
    page2BarA.w,
    height,
    paperWhite,
    blackRef
  );
  // Check top-left above bar (yTop = 8..16pt): on a flipped sheet, QR quiet-zone/modules exist there too!
  const tlAbove = sampleRectMeanDarkness(canonGray, MAU_DE_CANON_W, MAU_DE_CANON_H, 52, 12, 34, 6, paperWhite, blackRef);
  const brBelow = sampleRectMeanDarkness(canonGray, MAU_DE_CANON_W, MAU_DE_CANON_H, MAU_DE_PAGE_W - 86, MAU_DE_PAGE_H - 18, 34, 6, paperWhite, blackRef);

  if (brOpp > 0.48 && (tlA < 0.25 || (tlAbove > 0.15 && brBelow < 0.08))) {
    return { isUpsideDown: true, barSide: 'unknown' };
  }
  if (brBarA > 0.55 && tlAbove > 0.18 && brBelow < 0.08) {
    return { isUpsideDown: true, barSide: 'unknown' };
  }

  // Page 1 has 1 continuous bar [44..74] -> dark in [61..65] gap too!
  // Page 2 has 2 separated bars [44..60] & [66..82] -> white in [61..65] gap, dark in [66..82]!
  const gapDark = sampleRectMeanDarkness(canonGray, MAU_DE_CANON_W, MAU_DE_CANON_H, 61, yTop, 4, height, paperWhite, blackRef);
  const extRightDark = sampleRectMeanDarkness(canonGray, MAU_DE_CANON_W, MAU_DE_CANON_H, 76, yTop, 6, height, paperWhite, blackRef);

  if (tlA > 0.40 && gapDark > 0.40 && extRightDark < 0.25) {
    return { isUpsideDown: false, barSide: 1 };
  }
  if (tlA > 0.40 && gapDark < 0.28 && tlB > 0.40) {
    return { isUpsideDown: false, barSide: 2 };
  }
  return { isUpsideDown: false, barSide: 'unknown' };
}

function detectPage1AnswerGridPresent(
  canonGray: Uint8Array,
  paperWhite: number,
  blackRef: number
): boolean {
  // Check presence of the horizontal borders of the MC/TF bubble table at y_top = 109.06 and 185.55 pt
  const topLine = sampleRectMeanDarkness(
    canonGray,
    MAU_DE_CANON_W,
    MAU_DE_CANON_H,
    50,
    MAU_DE_GRID.leftTable.yLines[0] - 1.5,
    270,
    3.0,
    paperWhite,
    blackRef
  );
  const botLine = sampleRectMeanDarkness(
    canonGray,
    MAU_DE_CANON_W,
    MAU_DE_CANON_H,
    50,
    MAU_DE_GRID.leftTable.yLines[5] - 1.5,
    270,
    3.0,
    paperWhite,
    blackRef
  );
  return topLine > 0.22 && botLine > 0.22;
}

// ==================== MICRO GRID SNAP ALIGNMENT ====================

function findLocalGridOffset(
  canonGray: Uint8Array,
  paperWhite: number,
  blackRef: number
): { dx: number; dy: number } {
  const dyn = Math.max(35, paperWhite - blackRef);
  const thr = paperWhite - dyn * 0.42;

  // Snap Y using the 6 horizontal borders across the left MC grid
  let bestDy = 0;
  let bestScoreY = -1;
  for (let dy = -10; dy <= 10; dy++) {
    let hits = 0;
    for (const yPt of MAU_DE_GRID.leftTable.yLines) {
      const y = clamp(Math.round(yPt * MAU_DE_CANON_SCALE + dy), 0, MAU_DE_CANON_H - 1);
      const off = y * MAU_DE_CANON_W;
      for (let xPt = 50; xPt <= 320; xPt += 6) {
        const x = Math.round(xPt * MAU_DE_CANON_SCALE);
        if (canonGray[off + x] < thr) hits++;
      }
    }
    if (hits > bestScoreY) {
      bestScoreY = hits;
      bestDy = dy;
    }
  }

  // Snap X using the vertical borders across left MC grid
  let bestDx = 0;
  let bestScoreX = -1;
  const y0 = Math.round(MAU_DE_GRID.leftTable.yLines[0] * MAU_DE_CANON_SCALE + bestDy);
  const y1 = Math.round(MAU_DE_GRID.leftTable.yLines[5] * MAU_DE_CANON_SCALE + bestDy);
  for (let dx = -10; dx <= 10; dx++) {
    let hits = 0;
    for (const xPt of MAU_DE_GRID.leftTable.xLines) {
      const x = clamp(Math.round(xPt * MAU_DE_CANON_SCALE + dx), 0, MAU_DE_CANON_W - 1);
      for (let y = y0 + 6; y <= y1 - 6; y += 5) {
        if (canonGray[y * MAU_DE_CANON_W + x] < thr) hits++;
      }
    }
    if (hits > bestScoreX) {
      bestScoreX = hits;
      bestDx = dx;
    }
  }

  return { dx: bestDx, dy: bestDy };
}

// ==================== 6-STATE BUBBLE MEASUREMENT & CLASSIFICATION ====================

function estimateLocalWhite(
  canonGray: Uint8Array,
  cx: number,
  cy: number,
  r: number,
  fallbackWhite: number
): number {
  const vals: number[] = [];
  // Sample white ring just outside the printed circle (u = 1.45..1.70, avoiding borders)
  const sampleR = r * 1.42;
  for (let k = 0; k < 12; k++) {
    const ang = (k * Math.PI * 2) / 12;
    const g = bilinearSample(
      canonGray,
      MAU_DE_CANON_W,
      MAU_DE_CANON_H,
      cx + Math.cos(ang) * sampleR,
      cy + Math.sin(ang) * sampleR
    );
    vals.push(g);
  }
  if (vals.length < 6) return fallbackWhite;
  vals.sort((a, b) => a - b);
  return Math.max(120, vals[Math.floor(vals.length * 0.78)]);
}

function measureBubble(
  canonGray: Uint8Array,
  label: string,
  cx: number,
  cy: number,
  r: number,
  blackRef: number,
  globalWhite: number,
  blankBaselineMean: number
): MauDeBubbleReadDetail {
  const localWhite = estimateLocalWhite(canonGray, cx, cy, r, globalWhite);
  const dyn = Math.max(38, localWhite - blackRef);

  // Core area (inside u <= 0.78, excluding printed outer ring border)
  const coreR = r * 0.76;
  const step = Math.max(0.85, coreR / 5.5);
  const coreSamples: number[] = [];
  let sumDark = 0;
  let darkPx = 0;
  let medDarkPx = 0;
  let leftSum = 0, leftCnt = 0, rightSum = 0, rightCnt = 0;
  let topSum = 0, topCnt = 0, botSum = 0, botCnt = 0;
  for (let dy = -coreR; dy <= coreR + 0.01; dy += step) {
    for (let dx = -coreR; dx <= coreR + 0.01; dx += step) {
      if (dx * dx + dy * dy <= coreR * coreR) {
        const g = bilinearSample(canonGray, MAU_DE_CANON_W, MAU_DE_CANON_H, cx + dx, cy + dy);
        const nd = clamp((localWhite - g) / dyn, 0, 1);
        coreSamples.push(nd);
        sumDark += nd;
        if (dx < -0.5) { leftSum += nd; leftCnt++; }
        else if (dx > 0.5) { rightSum += nd; rightCnt++; }
        if (dy < -0.5) { topSum += nd; topCnt++; }
        else if (dy > 0.5) { botSum += nd; botCnt++; }
        if (nd >= 0.36) darkPx++;
        if (nd >= 0.16 && nd < 0.36) medDarkPx++;
      }
    }
  }
  coreSamples.sort((a, b) => a - b);
  const n = Math.max(1, coreSamples.length);
  const coreMeanDark = sumDark / n;
  const coreDarkRatio = darkPx / n;
  const midResidueRatio = medDarkPx / n;
  const coreP25Dark = coreSamples[Math.floor(coreSamples.length * 0.25)] ?? 0;
  const lrAsym = Math.abs(leftSum / Math.max(1, leftCnt) - rightSum / Math.max(1, rightCnt));
  const tbAsym = Math.abs(topSum / Math.max(1, topCnt) - botSum / Math.max(1, botCnt));
  const halfAsym = Math.max(lrAsym, tbAsym);

  // 8-spoke interior ring at u=0.68 (separates solid ● from X cross ⓧ)
  const spokes: number[] = [];
  for (let k = 0; k < 8; k++) {
    const ang = (k * Math.PI) / 4;
    let mx = 0;
    for (const u of [0.60, 0.72]) {
      const g = bilinearSample(
        canonGray,
        MAU_DE_CANON_W,
        MAU_DE_CANON_H,
        cx + Math.cos(ang) * r * u,
        cy + Math.sin(ang) * r * u
      );
      mx = Math.max(mx, clamp((localWhite - g) / dyn, 0, 1));
    }
    spokes.push(mx);
  }
  const evenM = (spokes[0] + spokes[2] + spokes[4] + spokes[6]) / 4;
  const oddM = (spokes[1] + spokes[3] + spokes[5] + spokes[7]) / 4;
  const spokeContrast = Math.abs(oddM - evenM);
  const edgeMin8 = Math.min(...spokes);
  const diagMin4 = Math.min(spokes[1], spokes[3], spokes[5], spokes[7]);

  // Outer detached ring check (u = 1.38..1.80) for EduTest ◉ re-selection style
  let outerHits = 0;
  let outerValid = 0;
  for (let k = 0; k < 12; k++) {
    const ang = (k * Math.PI * 2) / 12;
    let gapMin = 1;
    let peakOut = 0;
    for (const u of [1.15, 1.28]) {
      const g = bilinearSample(canonGray, MAU_DE_CANON_W, MAU_DE_CANON_H, cx + Math.cos(ang) * r * u, cy + Math.sin(ang) * r * u);
      gapMin = Math.min(gapMin, clamp((localWhite - g) / dyn, 0, 1));
    }
    for (const u of [1.45, 1.62, 1.78]) {
      const g = bilinearSample(canonGray, MAU_DE_CANON_W, MAU_DE_CANON_H, cx + Math.cos(ang) * r * u, cy + Math.sin(ang) * r * u);
      peakOut = Math.max(peakOut, clamp((localWhite - g) / dyn, 0, 1));
    }
    outerValid++;
    if (peakOut >= 0.36 && peakOut - gapMin >= 0.16) outerHits++;
  }
  const outerFraction = outerValid > 0 ? outerHits / outerValid : 0;

  // Smudge/eraser halo check just outside printed rim (u = 1.12..1.30)
  let smudgeSum = 0;
  for (let k = 0; k < 8; k++) {
    const ang = (k * Math.PI * 2) / 8;
    const g = bilinearSample(canonGray, MAU_DE_CANON_W, MAU_DE_CANON_H, cx + Math.cos(ang) * r * 1.20, cy + Math.sin(ang) * r * 1.20);
    smudgeSum += clamp((localWhite - g) / dyn, 0, 1);
  }
  const ringResidue = smudgeSum / 8;

  // Subtract per-letter baseline printed darkness (Ⓐ, Ⓑ, Ⓒ, Ⓓ, Đ, Ⓢ)
  const excessMean = Math.max(0, coreMeanDark - blankBaselineMean);

  let markType: MauDeBubbleMarkType = 'blank';
  if (outerFraction >= 0.56) {
    markType = 'circled_outer';
  } else if (coreDarkRatio >= 0.72 && coreP25Dark >= 0.45 && spokeContrast < 0.26 && edgeMin8 >= 0.30) {
    markType = 'solid_filled';
  } else if (
    excessMean >= 0.18 &&
    halfAsym < 0.34 &&
    diagMin4 >= 0.32 &&
    (spokeContrast >= 0.16 || oddM >= evenM + 0.12)
  ) {
    markType = 'crossed_x';
  } else if (excessMean >= 0.14 || (coreDarkRatio >= 0.58 && excessMean >= 0.10)) {
    markType = 'partial';
  } else if (excessMean >= 0.045) {
    // Distinguish erased smudge vs faint graphite pencil
    if (ringResidue >= 0.14 && coreDarkRatio < 0.50) {
      markType = 'erased';
    } else {
      markType = 'faint';
    }
  } else if (ringResidue >= 0.20 && excessMean >= 0.025) {
    markType = 'erased';
  }

  const fillScore = Number(
    clamp(
      markType === 'circled_outer'
        ? 0.96
        : markType === 'solid_filled'
        ? 0.85 + coreMeanDark * 0.15
        : markType === 'crossed_x'
        ? 0.75 + excessMean * 0.35
        : excessMean,
      0,
      1
    ).toFixed(3)
  );

  return {
    label,
    cx,
    cy,
    r,
    markType,
    coreMeanDark: Number(coreMeanDark.toFixed(3)),
    coreDarkRatio: Number(coreDarkRatio.toFixed(3)),
    coreP25Dark: Number(coreP25Dark.toFixed(3)),
    edgeMin8: Number(edgeMin8.toFixed(3)),
    spokeContrast: Number(spokeContrast.toFixed(3)),
    outerFraction: Number(outerFraction.toFixed(3)),
    ringResidue: Number(ringResidue.toFixed(3)),
    fillScore,
  };
}

function classifyBubbleGroup<T extends string>(
  bubbles: MauDeBubbleReadDetail[],
  label: string
): MauDeRowReadResult<T> {
  const circled = bubbles.filter((b) => b.markType === 'circled_outer');
  const solid = bubbles.filter((b) => b.markType === 'solid_filled');
  const crossed = bubbles.filter((b) => b.markType === 'crossed_x');
  const partial = bubbles.filter((b) => b.markType === 'partial');
  const faint = bubbles.filter((b) => b.markType === 'faint');
  const erased = bubbles.filter((b) => b.markType === 'erased');

  // EduTest instruction mode: outer circle ◉ takes priority over solid ● (correction)
  if (circled.length === 1) {
    const picked = circled[0].label as T;
    if (partial.length > 0 || faint.length > 0) {
      return {
        state: 'ambiguous',
        value: null,
        suggestedValue: picked,
        candidates: [picked, ...partial.map((b) => b.label as T), ...faint.map((b) => b.label as T)],
        confidence: 0.58,
        needsManualReview: true,
        reason: `${label}: Có vòng khoanh lại (${picked}) kèm vết tô mờ/chưa đủ — cần GV kiểm tra`,
        bubbles,
      };
    }
    return {
      state: 'selected',
      value: picked,
      suggestedValue: picked,
      candidates: [picked],
      confidence: 0.96,
      needsManualReview: false,
      bubbles,
    };
  }
  if (circled.length >= 2) {
    return {
      state: 'multiple',
      value: null,
      suggestedValue: null,
      candidates: circled.map((b) => b.label as T),
      confidence: 0.30,
      needsManualReview: true,
      reason: `${label}: Có ${circled.length} ô khoanh lại (${circled.map((b) => b.label).join(', ')})`,
      bubbles,
    };
  }

  // Standard solid bubble fill (●) — also check for multiple solid marks
  if (solid.length === 1 && crossed.length === 0) {
    const picked = solid[0].label as T;
    if (partial.length > 0) {
      return {
        state: 'multiple',
        value: null,
        suggestedValue: picked,
        candidates: [picked, ...partial.map((b) => b.label as T)],
        confidence: 0.48,
        needsManualReview: true,
        reason: `${label}: Tô đậm ${picked} nhưng còn ô tô dở (${partial.map((b) => b.label).join(', ')})`,
        bubbles,
      };
    }
    return {
      state: 'selected',
      value: picked,
      suggestedValue: picked,
      candidates: [picked],
      confidence: Number(clamp(0.84 + solid[0].coreP25Dark * 0.15, 0.84, 0.99).toFixed(2)),
      needsManualReview: false,
      bubbles,
    };
  }

  if (solid.length >= 2) {
    return {
      state: 'multiple',
      value: null,
      suggestedValue: null,
      candidates: solid.map((b) => b.label as T),
      confidence: 0.25,
      needsManualReview: true,
      reason: `${label}: Tô nhiều đáp án (${solid.map((b) => b.label).join(', ')})`,
      bubbles,
    };
  }

  // EduTest crossed-X mode (ⓧ) — single X when no solid fill
  if (crossed.length === 1 && solid.length === 0) {
    const picked = crossed[0].label as T;
    if (partial.length > 0) {
      return {
        state: 'ambiguous',
        value: null,
        suggestedValue: picked,
        candidates: [picked, ...partial.map((b) => b.label as T)],
        confidence: 0.52,
        needsManualReview: true,
        reason: `${label}: Đánh X ở ${picked} kèm ô tô chưa rõ (${partial.map((b) => b.label).join(', ')})`,
        bubbles,
      };
    }
    return {
      state: 'selected',
      value: picked,
      suggestedValue: picked,
      candidates: [picked],
      confidence: 0.91,
      needsManualReview: false,
      bubbles,
    };
  }
  if (crossed.length >= 2) {
    return {
      state: 'multiple',
      value: null,
      suggestedValue: null,
      candidates: crossed.map((b) => b.label as T),
      confidence: 0.28,
      needsManualReview: true,
      reason: `${label}: Đánh nhiều dấu X (${crossed.map((b) => b.label).join(', ')})`,
      bubbles,
    };
  }

  // Special case: 1 solid (cancelled old?) + 1 crossed X -> ambiguous unless circled ◉
  if (solid.length === 1 && crossed.length === 1) {
    return {
      state: 'ambiguous',
      value: null,
      suggestedValue: crossed[0].label as T,
      candidates: [solid[0].label as T, crossed[0].label as T],
      confidence: 0.42,
      needsManualReview: true,
      reason: `${label}: Vừa có tô đen (${solid[0].label}) vừa có dấu X (${crossed[0].label}) — cần GV xác nhận`,
      bubbles,
    };
  }

  // Partial fill (tô chưa đủ)
  if (partial.length >= 1) {
    const sorted = [...partial].sort((a, b) => b.coreMeanDark - a.coreMeanDark);
    return {
      state: partial.length > 1 ? 'multiple' : 'partial',
      value: null,
      suggestedValue: partial.length === 1 ? (sorted[0].label as T) : null,
      candidates: sorted.map((b) => b.label as T),
      confidence: partial.length === 1 ? 0.56 : 0.32,
      needsManualReview: true,
      reason:
        partial.length === 1
          ? `${label}: Ô ${sorted[0].label} tô chưa đủ đậm — cần GV xác nhận`
          : `${label}: Nhiều ô tô dở (${sorted.map((b) => b.label).join(', ')})`,
      bubbles,
    };
  }

  // Faint mark (tô mờ)
  if (faint.length >= 1) {
    const sorted = [...faint].sort((a, b) => b.coreMeanDark - a.coreMeanDark);
    return {
      state: 'faint',
      value: null,
      suggestedValue: sorted[0].label as T,
      candidates: sorted.map((b) => b.label as T),
      confidence: 0.45,
      needsManualReview: true,
      reason: `${label}: Ô ${sorted.map((b) => b.label).join(', ')} tô quá mờ — cần GV kiểm tra`,
      bubbles,
    };
  }

  // Erased mark residue (tẩy/sửa)
  if (erased.length >= 1) {
    return {
      state: 'erased',
      value: null,
      suggestedValue: null,
      candidates: erased.map((b) => b.label as T),
      confidence: 0.40,
      needsManualReview: true,
      reason: `${label}: Phát hiện vết tẩy/sửa ở ô ${erased.map((b) => b.label).join(', ')} — cần GV kiểm tra`,
      bubbles,
    };
  }

  return {
    state: 'blank',
    value: null,
    suggestedValue: null,
    candidates: [],
    confidence: 0.94,
    needsManualReview: false,
    bubbles,
  };
}

// ==================== PREVIEW & CROP HELPERS (BROWSER ONLY) ====================

function rgbaToDataUrl(rgba: Uint8ClampedArray, w: number, h: number, maxW = 960, quality = 0.78): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return undefined;
  const img = new ImageData(new Uint8ClampedArray(rgba), w, h);
  ctx.putImageData(img, 0, 0);

  if (w > maxW) {
    const scale = maxW / w;
    const out = document.createElement('canvas');
    out.width = maxW;
    out.height = Math.round(h * scale);
    const octx = out.getContext('2d');
    if (!octx) return undefined;
    octx.drawImage(c, 0, 0, out.width, out.height);
    const url = out.toDataURL('image/jpeg', quality);
    c.width = 0; c.height = 0;
    out.width = 0; out.height = 0;
    return url;
  }

  const url = c.toDataURL('image/jpeg', quality);
  c.width = 0; c.height = 0;
  return url;
}

function cropCanonicalDataUrl(
  canonRgba: Uint8ClampedArray,
  xPt: number,
  yTopPt: number,
  wPt: number,
  hPt: number,
  quality = 0.85
): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const sx = clamp(Math.round(xPt * MAU_DE_CANON_SCALE), 0, MAU_DE_CANON_W - 1);
  const sy = clamp(Math.round(yTopPt * MAU_DE_CANON_SCALE), 0, MAU_DE_CANON_H - 1);
  const sw = clamp(Math.round(wPt * MAU_DE_CANON_SCALE), 1, MAU_DE_CANON_W - sx);
  const sh = clamp(Math.round(hPt * MAU_DE_CANON_SCALE), 1, MAU_DE_CANON_H - sy);

  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const ctx = c.getContext('2d');
  if (!ctx) return undefined;
  const patch = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    const srcOff = ((sy + y) * MAU_DE_CANON_W + sx) * 4;
    patch.set(canonRgba.subarray(srcOff, srcOff + sw * 4), y * sw * 4);
  }
  ctx.putImageData(new ImageData(patch, sw, sh), 0, 0);
  const url = c.toDataURL('image/jpeg', quality);
  c.width = 0; c.height = 0;
  return url;
}

function renderAnnotatedOverlay(
  canonRgba: Uint8ClampedArray,
  part1Readings: Record<number, MauDeRowReadResult<OMROptionLetter>>,
  part2Readings: Record<number, Record<OMRSubKey, MauDeRowReadResult<OMRTrueFalseValue>>>,
  pageSide: 1 | 2 | 'unknown'
): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const c = document.createElement('canvas');
  c.width = MAU_DE_CANON_W;
  c.height = MAU_DE_CANON_H;
  const ctx = c.getContext('2d');
  if (!ctx) return undefined;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(canonRgba), MAU_DE_CANON_W, MAU_DE_CANON_H), 0, 0);

  if (pageSide === 1) {
    const colorFor = (state: MauDeRowState, isPicked: boolean, isSuggested: boolean) => {
      if (isPicked && state === 'selected') return '#059669'; // emerald
      if (isSuggested) return '#d97706'; // amber
      if (state === 'multiple' || state === 'erased' || state === 'faint' || state === 'partial' || state === 'ambiguous') {
        return '#dc2626';
      }
      return 'rgba(100,116,139,0.28)';
    };

    Object.values(part1Readings).forEach((row) => {
      row.bubbles.forEach((b) => {
        const isPicked = row.value === b.label;
        const isSug = !isPicked && row.suggestedValue === b.label;
        const isCand = row.candidates.includes(b.label as OMROptionLetter);
        if (!isPicked && !isSug && !isCand && b.markType === 'blank') return;
        ctx.beginPath();
        ctx.arc(b.cx, b.cy, b.r + 3, 0, Math.PI * 2);
        ctx.lineWidth = isPicked || isSug ? 3 : 2;
        ctx.strokeStyle = colorFor(row.state, isPicked, isSug);
        ctx.stroke();
      });
    });

    Object.values(part2Readings).forEach((qMap) => {
      (['a', 'b', 'c', 'd'] as OMRSubKey[]).forEach((sk) => {
        const row = qMap[sk];
        if (!row) return;
        row.bubbles.forEach((b) => {
          const isPicked = row.value === b.label;
          const isSug = !isPicked && row.suggestedValue === b.label;
          const isCand = row.candidates.includes(b.label as OMRTrueFalseValue);
          if (!isPicked && !isSug && !isCand && b.markType === 'blank') return;
          ctx.beginPath();
          ctx.arc(b.cx, b.cy, b.r + 3, 0, Math.PI * 2);
          ctx.lineWidth = isPicked || isSug ? 3 : 2;
          ctx.strokeStyle = colorFor(row.state, isPicked, isSug);
          ctx.stroke();
        });
      });
    });
  }

  // Scale down cleanly for preview storage
  const outW = 920;
  const outH = Math.round((MAU_DE_CANON_H * outW) / MAU_DE_CANON_W);
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d');
  if (!octx) return undefined;
  octx.drawImage(c, 0, 0, outW, outH);
  const url = out.toDataURL('image/jpeg', 0.80);
  c.width = 0; c.height = 0;
  out.width = 0; out.height = 0;
  return url;
}

// ==================== MAIN SINGLE-PAGE ANALYZER ====================

export function analyzeMauDeTrangImageData(
  imageData: { data: Uint8ClampedArray; width: number; height: number },
  options: {
    id: string;
    fileName: string;
    sourcePageNumber: number;
    template?: OMRTemplateConfig | null;
    generatePreviews?: boolean;
  }
): MauDeScannedPageResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const { data, width, height } = imageData;
  const warnings: string[] = [];

  const { gray, brightness, contrast, p10, p90 } = buildInkGray(data, width, height);
  const sharpness = computeSharpness(gray, width, height);
  if (brightness < 65) warnings.push('Ảnh hơi tối — nên bật đèn hoặc chụp nơi sáng hơn.');
  if (brightness > 246) warnings.push('Ảnh hơi chói sáng — tránh ánh đèn phản chiếu.');
  if (sharpness < 7.0) warnings.push('Ảnh hơi mờ/rung tay — nên giữ chắc camera.');
  if (contrast < 38) warnings.push('Độ tương phản thấp.');

  const smooth = smooth3x3(gray, width, height);
  const intg = buildIntegral(smooth, width, height);
  const blockR = Math.max(8, Math.round(Math.min(width, height) * 0.018));
  const bin = adaptiveBin(smooth, intg, width, height, blockR, 0.86, 10);

  let cands = detectBullseyeMarkers(bin, smooth, width, height);
  let quad = selectFourCorners(cands, width, height);

  // Secondary contrast-boost pass for dim/shadowed mobile captures
  if (!quad) {
    const stretched = new Uint8Array(gray.length);
    const span = Math.max(20, p90 - p10);
    for (let i = 0; i < smooth.length; i++) {
      stretched[i] = clamp(Math.round(((smooth[i] - p10) * 255) / span), 0, 255);
    }
    const intg2 = buildIntegral(stretched, width, height);
    const bin2 = adaptiveBin(stretched, intg2, width, height, blockR, 0.83, 8);
    const cands2 = detectBullseyeMarkers(bin2, stretched, width, height);
    const quad2 = selectFourCorners(cands2, width, height);
    if (quad2 || cands2.length > cands.length) {
      cands = cands2;
      quad = quad2;
    }
  }

  // Case 1: Found 4 bullseye corner fiducials -> exact Homography warp to canonical 1191×1684!
  if (quad) {
    const dstFiducials: Pt[] = [
      { x: MAU_DE_FIDUCIALS.tl.x * MAU_DE_CANON_SCALE, y: MAU_DE_FIDUCIALS.tl.y * MAU_DE_CANON_SCALE },
      { x: MAU_DE_FIDUCIALS.tr.x * MAU_DE_CANON_SCALE, y: MAU_DE_FIDUCIALS.tr.y * MAU_DE_CANON_SCALE },
      { x: MAU_DE_FIDUCIALS.br.x * MAU_DE_CANON_SCALE, y: MAU_DE_FIDUCIALS.br.y * MAU_DE_CANON_SCALE },
      { x: MAU_DE_FIDUCIALS.bl.x * MAU_DE_CANON_SCALE, y: MAU_DE_FIDUCIALS.bl.y * MAU_DE_CANON_SCALE },
    ];

    const topW = Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y);
    const botW = Math.hypot(quad[2].x - quad[3].x, quad[2].y - quad[3].y);
    const leftH = Math.hypot(quad[3].x - quad[0].x, quad[3].y - quad[0].y);
    const rightH = Math.hypot(quad[2].x - quad[1].x, quad[2].y - quad[1].y);
    const skewRatio = Number(
      Math.max(
        Math.abs(topW - botW) / Math.max(1, topW, botW),
        Math.abs(leftH - rightH) / Math.max(1, leftH, rightH)
      ).toFixed(3)
    );
    if (skewRatio > 0.25) warnings.push('Ảnh chụp nghiêng phối cảnh lớn — đã tự căn chỉnh nhưng nên rà soát lại.');

    let activeQuad = quad;
    let invH = computeHomography(dstFiducials, activeQuad);
    if (invH) {
      let canonGray = warpGray(gray, width, height, invH, MAU_DE_CANON_W, MAU_DE_CANON_H);
      let canonRgba = options.generatePreviews
        ? warpRgba(data, width, height, invH, MAU_DE_CANON_W, MAU_DE_CANON_H)
        : null;

      // Global paper white / ink black reference from central page samples
      const histSample: number[] = [];
      for (let y = 80; y < MAU_DE_CANON_H - 80; y += 20) {
        for (let x = 80; x < MAU_DE_CANON_W - 80; x += 20) {
          histSample.push(canonGray[y * MAU_DE_CANON_W + x]);
        }
      }
      histSample.sort((a, b) => a - b);
      const blackRef = histSample[Math.floor(histSample.length * 0.02)] ?? 20;
      const paperWhite = histSample[Math.floor(histSample.length * 0.90)] ?? 242;

      // Check 180° flip via top orientation bar, mirror zone & flipped QR fallback
      let orientationDeg: 0 | 90 | 180 | 270 = 0;
      let orientInfo = detectOrientationBarScore(canonGray, paperWhite, blackRef);
      if (!orientInfo.isUpsideDown) {
        // Also check if top-left corner contains the QR code (meaning the page is upside down 180°)
        const tlQrHit = tryDecodeQrFromGray(
          canonGray,
          MAU_DE_CANON_W,
          MAU_DE_CANON_H,
          (MAU_DE_PAGE_W - (MAU_DE_QR_BOX.x + MAU_DE_QR_BOX.size) - 16) * MAU_DE_CANON_SCALE,
          (MAU_DE_PAGE_H - (MAU_DE_QR_BOX.yTop + MAU_DE_QR_BOX.size) - 16) * MAU_DE_CANON_SCALE,
          (MAU_DE_QR_BOX.size + 32) * MAU_DE_CANON_SCALE,
          (MAU_DE_QR_BOX.size + 32) * MAU_DE_CANON_SCALE
        );
        if (tlQrHit && decodeMauDeQRPayload(tlQrHit)) {
          orientInfo = { isUpsideDown: true, barSide: 'unknown' };
        }
      }
      if (orientInfo.isUpsideDown) {
        activeQuad = [quad[2], quad[3], quad[0], quad[1]];
        orientationDeg = 180;
        invH = computeHomography(dstFiducials, activeQuad);
        if (invH) {
          canonGray = warpGray(gray, width, height, invH, MAU_DE_CANON_W, MAU_DE_CANON_H);
          if (options.generatePreviews) {
            canonRgba = warpRgba(data, width, height, invH, MAU_DE_CANON_W, MAU_DE_CANON_H);
          }
          orientInfo = detectOrientationBarScore(canonGray, paperWhite, blackRef);
        }
      }

      // Decode QR code (canonical warped ROI first -> ultra reliable!)
      const qr = decodeQrRobust(data, width, height, canonGray);
      const hasAnswerGrid = detectPage1AnswerGridPresent(canonGray, paperWhite, blackRef);

      let pageSide: 1 | 2 | 'unknown' = 'unknown';
      let pageSideSource: MauDeScannedPageResult['pageSideSource'] = 'unknown';
      if (qr.payload?.pageIndex) {
        pageSide = qr.payload.pageIndex;
        pageSideSource = 'qr';
      } else if (orientInfo.barSide !== 'unknown') {
        pageSide = orientInfo.barSide;
        pageSideSource = 'orientation_bar';
      } else if (hasAnswerGrid) {
        pageSide = 1;
        pageSideSource = 'grid_detect';
      } else {
        pageSide = 2;
        pageSideSource = 'grid_detect';
      }

      let gridOffsetX = 0;
      let gridOffsetY = 0;
      const part1Readings: Record<number, MauDeRowReadResult<OMROptionLetter>> = {};
      const part2Readings: Record<number, Record<OMRSubKey, MauDeRowReadResult<OMRTrueFalseValue>>> = {};

      if (pageSide === 1) {
        const snap = findLocalGridOffset(canonGray, paperWhite, blackRef);
        gridOffsetX = snap.dx;
        gridOffsetY = snap.dy;

        const map = buildExactMauDeBubbleMap();

        // First pass: estimate adaptive PER-LETTER blank-bubble baseline (Ⓐ,Ⓑ,Ⓒ,Ⓓ,Đ,Ⓢ)
        // Each printed letter has distinct ink density (e.g. B=0.39 vs C=0.27); using 30th percentile
        // per letter adapts automatically to any printer darkness, photocopy, or dim lighting.
        const probeByLabel: Record<string, number[]> = {};
        const pushProbe = (lbl: string, val: number) => {
          if (!probeByLabel[lbl]) probeByLabel[lbl] = [];
          probeByLabel[lbl].push(val);
        };
        for (const q of map.mcQuestions) {
          for (const b of q.bubbles) {
            const m = measureBubble(canonGray, b.label, b.cx + gridOffsetX, b.cy + gridOffsetY, b.r, blackRef, paperWhite, 0);
            pushProbe(b.label, m.coreMeanDark);
          }
        }
        const subKeys: OMRSubKey[] = ['a', 'b', 'c', 'd'];
        for (const q of map.tfQuestions) {
          for (const sk of subKeys) {
            for (const b of q.subs[sk]) {
              const m = measureBubble(canonGray, b.label, b.cx + gridOffsetX, b.cy + gridOffsetY, b.r, blackRef, paperWhite, 0);
              pushProbe(b.label, m.coreMeanDark);
            }
          }
        }
        const getLabelBaseline = (lbl: string): number => {
          const arr = probeByLabel[lbl];
          if (!arr || arr.length === 0) return 0.25;
          const sorted = [...arr].sort((a, b) => a - b);
          // 25th percentile safely sits on blank printed glyphs even if up to 70% of that letter is filled
          const pctVal = sorted[Math.floor(sorted.length * 0.25)] ?? 0.25;
          return clamp(pctVal, 0.04, 0.48);
        };

        // Second pass: accurate 6-state measurement using per-letter baseline
        for (const q of map.mcQuestions) {
          const measured = q.bubbles.map((b) =>
            measureBubble(
              canonGray,
              b.label,
              b.cx + gridOffsetX,
              b.cy + gridOffsetY,
              b.r,
              blackRef,
              paperWhite,
              getLabelBaseline(b.label)
            )
          );
          part1Readings[q.questionNumber] = classifyBubbleGroup<OMROptionLetter>(
            measured,
            `Câu ${q.questionNumber}`
          );
        }

        for (const q of map.tfQuestions) {
          const qMap = {} as Record<OMRSubKey, MauDeRowReadResult<OMRTrueFalseValue>>;
          for (const sk of subKeys) {
            const measured = q.subs[sk].map((b) =>
              measureBubble(
                canonGray,
                b.label,
                b.cx + gridOffsetX,
                b.cy + gridOffsetY,
                b.r,
                blackRef,
                paperWhite,
                getLabelBaseline(b.label)
              )
            );
            qMap[sk] = classifyBubbleGroup<OMRTrueFalseValue>(
              measured,
              `Câu ${q.questionNumber} ý ${sk}`
            );
          }
          part2Readings[q.tfIndex] = qMap;
        }
      }

      const elapsed = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
      return {
        id: options.id,
        fileName: options.fileName,
        sourcePageNumber: options.sourcePageNumber,
        detected: true,
        detectionMethod: 'bullseye_homography',
        orientationDeg,
        pageSide,
        pageSideSource,
        qrPayload: qr.payload,
        qrRawText: qr.raw,
        markerCountFound: 4,
        quadCorners: activeQuad,
        gridOffsetX,
        gridOffsetY,
        brightness,
        contrast,
        sharpness,
        skewRatio,
        warnings,
        part1Readings,
        part2Readings,
        warpedPreviewDataUrl: canonRgba ? rgbaToDataUrl(canonRgba, MAU_DE_CANON_W, MAU_DE_CANON_H, 920, 0.78) : undefined,
        annotatedPreviewDataUrl: canonRgba ? renderAnnotatedOverlay(canonRgba, part1Readings, part2Readings, pageSide) : undefined,
        studentInfoCropDataUrl:
          canonRgba && pageSide === 1
            ? cropCanonicalDataUrl(
                canonRgba,
                MAU_DE_TABLE1.studentInfoCrop.x,
                MAU_DE_TABLE1.studentInfoCrop.yTop,
                MAU_DE_TABLE1.studentInfoCrop.w,
                MAU_DE_TABLE1.studentInfoCrop.h
              )
            : undefined,
        essayRegionCropDataUrl:
          canonRgba && pageSide === 2
            ? cropCanonicalDataUrl(canonRgba, 28, 36, MAU_DE_PAGE_W - 56, MAU_DE_PAGE_H - 96, 0.80)
            : canonRgba && pageSide === 1
            ? cropCanonicalDataUrl(canonRgba, 28, MAU_DE_GRID.contentStartYTop, MAU_DE_PAGE_W - 56, 560, 0.76)
            : undefined,
        processingMs: elapsed,
      };
    }
  }

  // Case 2: Fallback for UNSTAMPED original `mau de-trang.pdf` or cropped phone photos -> reuse aiSheet16 table-grid detector!
  const qrFallback = decodeQrRobust(data, width, height);
  const fallbackRes = analyzeOMRImageData(
    imageData,
    {
      schemaVersion: 2,
      sbdDigits: 4,
      examCodeDigits: 3,
      part1Count: options.template?.part1Count ?? 12,
      part2Count: options.template?.part2Count ?? 4,
      includePart3Essay: true,
      examCodes: options.template?.examCodes,
    },
    { generateWarpedPreview: Boolean(options.generatePreviews) }
  );

  if (fallbackRes.detected) {
    const part1Readings: Record<number, MauDeRowReadResult<OMROptionLetter>> = {};
    for (let q = 1; q <= 12; q++) {
      const r = fallbackRes.part1Readings[q];
      if (!r) continue;
      const isUncertain = r.state === 'ambiguous' || r.state === 'multiple';
      part1Readings[q] = {
        state: r.state,
        value: isUncertain ? null : r.value,
        suggestedValue: r.value,
        candidates: r.candidates,
        confidence: r.confidence,
        needsManualReview: isUncertain,
        reason: r.reason,
        bubbles: r.bubbles.map((b: OMRBubbleMeasurement) => ({
          label: b.label,
          cx: b.cx,
          cy: b.cy,
          r: b.r,
          markType: b.fillScore >= 0.72 ? 'solid_filled' : b.fillScore >= 0.35 ? 'partial' : 'blank',
          coreMeanDark: b.coreDarkRatio,
          coreDarkRatio: b.coreDarkRatio,
          coreP25Dark: b.coreDarkRatio,
          edgeMin8: b.coreDarkRatio,
          spokeContrast: 0,
          outerFraction: 0,
          ringResidue: 0,
          fillScore: b.fillScore,
        })),
      };
    }

    const part2Readings: Record<number, Record<OMRSubKey, MauDeRowReadResult<OMRTrueFalseValue>>> = {};
    const subKeys: OMRSubKey[] = ['a', 'b', 'c', 'd'];
    for (let tf = 1; tf <= 4; tf++) {
      const blk = fallbackRes.part2Readings[tf];
      if (!blk) continue;
      const qMap = {} as Record<OMRSubKey, MauDeRowReadResult<OMRTrueFalseValue>>;
      for (const sk of subKeys) {
        const r = blk[sk];
        const isUncertain = r?.state === 'ambiguous' || r?.state === 'multiple';
        qMap[sk] = {
          state: r?.state || 'blank',
          value: isUncertain ? null : r?.value ?? null,
          suggestedValue: r?.value ?? null,
          candidates: r?.candidates || [],
          confidence: r?.confidence ?? 0,
          needsManualReview: isUncertain,
          reason: r?.reason,
          bubbles: (r?.bubbles || []).map((b) => ({
            label: b.label,
            cx: b.cx,
            cy: b.cy,
            r: b.r,
            markType: b.fillScore >= 0.72 ? 'solid_filled' : b.fillScore >= 0.35 ? 'partial' : 'blank',
            coreMeanDark: b.coreDarkRatio,
            coreDarkRatio: b.coreDarkRatio,
            coreP25Dark: b.coreDarkRatio,
            edgeMin8: b.coreDarkRatio,
            spokeContrast: 0,
            outerFraction: 0,
            ringResidue: 0,
            fillScore: b.fillScore,
          })),
        };
      }
      part2Readings[tf] = qMap;
    }

    const elapsed = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    return {
      id: options.id,
      fileName: options.fileName,
      sourcePageNumber: options.sourcePageNumber,
      detected: true,
      detectionMethod: 'table_fallback',
      orientationDeg: Number(fallbackRes.orientation) as 0 | 90 | 180 | 270,
      pageSide: qrFallback.payload?.pageIndex || 1,
      pageSideSource: qrFallback.payload ? 'qr' : 'grid_detect',
      qrPayload: qrFallback.payload,
      qrRawText: qrFallback.raw,
      markerCountFound: cands.length,
      quadCorners: fallbackRes.quadCorners,
      gridOffsetX: 0,
      gridOffsetY: 0,
      brightness,
      contrast,
      sharpness,
      skewRatio: fallbackRes.quality.skewRatio,
      warnings: [
        ...warnings,
        'Không đủ 4 dấu góc — đã tự động nhận dạng trực tiếp theo khung bảng gốc (khuyên rà soát kỹ).',
      ],
      part1Readings,
      part2Readings,
      warpedPreviewDataUrl: fallbackRes.warpedPreviewDataUrl,
      annotatedPreviewDataUrl: fallbackRes.annotatedOverlayDataUrl,
      processingMs: elapsed,
    };
  }

  // Case 3: Page 2 unstamped with QR only (or plain essay page)
  if (qrFallback.payload?.pageIndex === 2) {
    const elapsed = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    return {
      id: options.id,
      fileName: options.fileName,
      sourcePageNumber: options.sourcePageNumber,
      detected: true,
      detectionMethod: 'bullseye_homography',
      orientationDeg: 0,
      pageSide: 2,
      pageSideSource: 'qr',
      qrPayload: qrFallback.payload,
      qrRawText: qrFallback.raw,
      markerCountFound: cands.length,
      quadCorners: null,
      gridOffsetX: 0,
      gridOffsetY: 0,
      brightness,
      contrast,
      sharpness,
      skewRatio: 0,
      warnings,
      part1Readings: {},
      part2Readings: {},
      originalPreviewDataUrl: options.generatePreviews ? rgbaToDataUrl(data, width, height, 920, 0.78) : undefined,
      essayRegionCropDataUrl: options.generatePreviews ? rgbaToDataUrl(data, width, height, 920, 0.80) : undefined,
      processingMs: elapsed,
    };
  }

  const elapsed = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
  return {
    id: options.id,
    fileName: options.fileName,
    sourcePageNumber: options.sourcePageNumber,
    detected: false,
    detectionMethod: 'failed',
    orientationDeg: 0,
    pageSide: 'unknown',
    pageSideSource: 'unknown',
    qrPayload: qrFallback.payload,
    qrRawText: qrFallback.raw,
    markerCountFound: cands.length,
    quadCorners: null,
    gridOffsetX: 0,
    gridOffsetY: 0,
    brightness,
    contrast,
    sharpness,
    skewRatio: 0,
    warnings,
    part1Readings: {},
    part2Readings: {},
    originalPreviewDataUrl: options.generatePreviews ? rgbaToDataUrl(data, width, height, 920, 0.78) : undefined,
    failureReason: 'Không tìm thấy 4 dấu định vị góc hoặc khung bảng đáp án gốc trên trang này.',
    processingMs: elapsed,
  };
}

// ==================== OUT-OF-ORDER FRONT / BACK AUTO-PAIRING ====================

/**
 * Pairs scanned Front (Page 1) and Back (Page 2) pages independent of upload order!
 * Priority:
 *   1. Exact `sheetUid` match inside QR code
 *   2. Matching `(examCode + sbd)` when both exist
 *   3. Sequential fallback ONLY flagged clearly as `needsReview` for teacher confirmation
 */
export function pairMauDeScannedPages(
  pages: MauDeScannedPageResult[],
  defaultExamCode = '101'
): MauDePairedSheet[] {
  const fronts = pages.filter((p) => p.pageSide === 1 || p.pageSide === 'unknown');
  const backs = pages.filter((p) => p.pageSide === 2);

  const usedBacks = new Set<string>();
  const paired: MauDePairedSheet[] = [];

  // Pass 1: Match by exact QR sheetUid
  for (const front of fronts) {
    const uid = front.qrPayload?.sheetUid;
    if (!uid) continue;
    const matchBack = backs.find(
      (b) => !usedBacks.has(b.id) && b.qrPayload?.sheetUid === uid
    );
    if (matchBack) {
      usedBacks.add(matchBack.id);
      paired.push(buildPairedRecord(front, matchBack, 'qr_sheet_uid', defaultExamCode));
    }
  }

  const pairedFrontIds = new Set(paired.map((p) => p.frontPage?.id).filter(Boolean));
  const remFronts = fronts.filter((f) => !pairedFrontIds.has(f.id));

  // Pass 2: Match remaining by (examCode + sbd)
  const stillRemFronts: MauDeScannedPageResult[] = [];
  for (const front of remFronts) {
    const sbd = front.qrPayload?.sbd?.trim();
    const code = front.qrPayload?.examCode?.trim();
    if (sbd && code) {
      const matchBack = backs.find(
        (b) =>
          !usedBacks.has(b.id) &&
          b.qrPayload?.sbd?.trim() === sbd &&
          b.qrPayload?.examCode?.trim() === code
      );
      if (matchBack) {
        usedBacks.add(matchBack.id);
        paired.push(buildPairedRecord(front, matchBack, 'sbd_and_code', defaultExamCode));
        continue;
      }
    }
    stillRemFronts.push(front);
  }

  // Pass 3: Unpaired fronts matched sequentially only if same fileName & sourcePageNumber + 1
  const remBacks = backs.filter((b) => !usedBacks.has(b.id));
  for (const front of stillRemFronts) {
    const adjBack = remBacks.find(
      (b) =>
        !usedBacks.has(b.id) &&
        b.fileName === front.fileName &&
        b.sourcePageNumber === front.sourcePageNumber + 1
    );
    if (adjBack) {
      usedBacks.add(adjBack.id);
      paired.push(buildPairedRecord(front, adjBack, 'adjacent_order', defaultExamCode));
    } else {
      paired.push(buildPairedRecord(front, null, 'single_page', defaultExamCode));
    }
  }

  // Pass 4: Orphan back pages (missing front page!)
  for (const b of backs) {
    if (usedBacks.has(b.id)) continue;
    paired.push(buildPairedRecord(null, b, 'single_page', defaultExamCode));
  }

  return paired;
}

function buildPairedRecord(
  front: MauDeScannedPageResult | null,
  back: MauDeScannedPageResult | null,
  pairMethod: MauDePairedSheet['pairMethod'],
  defaultExamCode: string
): MauDePairedSheet {
  const ref = front || back;
  const sheetUid =
    front?.qrPayload?.sheetUid ||
    back?.qrPayload?.sheetUid ||
    `UNP_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const examId = front?.qrPayload?.examId || back?.qrPayload?.examId || '';
  const examCode = front?.qrPayload?.examCode || back?.qrPayload?.examCode || defaultExamCode;
  const sbd = front?.qrPayload?.sbd || back?.qrPayload?.sbd || '';

  const reviewReasons: string[] = [];
  let pairStatus: MauDePairedSheet['pairStatus'] = 'paired';

  if (front && !back) {
    pairStatus = 'front_only';
    reviewReasons.push('Chưa ghép được Mặt sau (2/2 — trang tự luận).');
  } else if (!front && back) {
    pairStatus = 'back_only';
    reviewReasons.push('Chỉ có Mặt sau (2/2), thiếu Mặt trước chứa bảng tô đáp án.');
  } else if (pairMethod === 'adjacent_order') {
    reviewReasons.push('Ghép 2 mặt theo thứ tự trang (thiếu mã QR trùng) — GV xác nhận lại.');
  }

  if (front && !front.detected) {
    reviewReasons.push(front.failureReason || 'Không nhận dạng được Mặt trước.');
  }
  if (front) {
    const flaggedP1 = Object.entries(front.part1Readings)
      .filter(([, r]) => r.needsManualReview)
      .map(([q]) => `C.${q}`);
    const flaggedP2: string[] = [];
    Object.entries(front.part2Readings).forEach(([tfIdx, subMap]) => {
      (['a', 'b', 'c', 'd'] as OMRSubKey[]).forEach((sk) => {
        if (subMap[sk]?.needsManualReview) {
          flaggedP2.push(`C.${12 + Number(tfIdx)}${sk}`);
        }
      });
    });
    const allFlagged = [...flaggedP1, ...flaggedP2];
    if (allFlagged.length > 0) {
      reviewReasons.push(`Cần kiểm tra thủ công: ${allFlagged.join(', ')}`);
    }
    if (front.detectionMethod === 'table_fallback') {
      reviewReasons.push('Đọc theo khung bảng gốc (chưa có 4 dấu góc).');
    }
  }

  return {
    pairId: ref ? `pair_${sheetUid}_${ref.id}` : `pair_${sheetUid}`,
    pairStatus,
    pairMethod,
    sheetUid,
    examId,
    examCode,
    sbd,
    studentName: sbd ? `Thí sinh SBD ${sbd}` : 'Chưa xác định',
    className: '',
    frontPage: front,
    backPage: back,
    needsReview: reviewReasons.length > 0,
    reviewReasons,
  };
}
