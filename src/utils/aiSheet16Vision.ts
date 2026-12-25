import {
  OMRBubbleMeasurement,
  OMRImageQuality,
  OMROptionLetter,
  OMRRowReading,
  OMRScanAnalysis,
  OMRSubKey,
  OMRTrueFalseValue,
} from '../types/omr';
import {
  BubbleSpec,
  OMR_CANVAS_H,
  OMR_CANVAS_W,
  OMRSheetGeometry,
  Point2D,
} from './omrSheetSpec';
import { AI_SHEET_GRID_COL_WIDTHS } from './regularAnswerSheetUtils';

const GRID_W = 1530; // 10200 dxa * 0.15
const GRID_H = 240; // 5 rows * 48 px

const LEFT_TOTAL_DXA = 5740;
const SPACER_DXA = 140;
const RIGHT_START_DXA = LEFT_TOTAL_DXA + SPACER_DXA; // 5880
const TOTAL_DXA = 10200;

interface ComponentBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  w: number;
  h: number;
  area: number;
}

interface Line2D {
  // Normalized ax + by + c = 0
  a: number;
  b: number;
  c: number;
}

interface BubbleMetrics {
  label: string;
  cx: number;
  cy: number;
  r: number;
  coreDarkRatio: number;
  coreMeanDark: number;
  coreP25Dark: number;
  edgeMin8: number;
  spokeContrast: number;
  isSolidFill: boolean;
  isBorderlineFill: boolean;
  isCrossedX: boolean;
  isBorderlineX: boolean;
  isCircledOuter: boolean;
  isUncertainOuter: boolean;
  outerFraction: number;
  quadrantsHit: number;
  outerPeakMedian: number;
  medianGapDip: number;
  outerScore: number;
  xScore: number;
  fillScore: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-10) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const piv = M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= piv;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }
  return M.map((row) => row[n]);
}

function computeHomographyLocal(src: Point2D[], dst: Point2D[]): number[] | null {
  if (src.length !== 4 || dst.length !== 4) return null;
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const x = src[i].x;
    const y = src[i].y;
    const u = dst[i].x;
    const v = dst[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinearSystem(A, b);
  if (!h) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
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
  const h0 = invH[0], h1 = invH[1], h2 = invH[2];
  const h3 = invH[3], h4 = invH[4], h5 = invH[5];
  const h6 = invH[6], h7 = invH[7], h8 = invH[8];
  const maxX = srcW - 1.001;
  const maxY = srcH - 1.001;

  for (let v = 0; v < dstH; v++) {
    const rowOff = v * dstW;
    let numX = h1 * v + h2;
    let numY = h4 * v + h5;
    let den = h7 * v + h8;
    for (let u = 0; u < dstW; u++) {
      const x = numX / den;
      const y = numY / den;
      if (x >= 0 && x <= maxX && y >= 0 && y <= maxY) {
        const x0 = x | 0;
        const y0 = y | 0;
        const fx = x - x0;
        const fy = y - y0;
        const r0 = y0 * srcW;
        const r1 = r0 + srcW;
        const v00 = gray[r0 + x0];
        const v10 = gray[r0 + x0 + 1];
        const v01 = gray[r1 + x0];
        const v11 = gray[r1 + x0 + 1];
        const top = v00 + (v10 - v00) * fx;
        const bot = v01 + (v11 - v01) * fx;
        out[rowOff + u] = (top + (bot - top) * fy + 0.5) | 0;
      } else {
        out[rowOff + u] = 242;
      }
      numX += h0;
      numY += h3;
      den += h6;
    }
  }
  return out;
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

function extractComponents(
  bin: Uint8Array,
  w: number,
  h: number,
  minWOverride?: number,
  minHOverride?: number
): ComponentBox[] {
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  const boxes: ComponentBox[] = [];
  const minW = minWOverride ?? Math.max(24, Math.floor(w * 0.08));
  const minH = minHOverride ?? Math.max(12, Math.floor(h * 0.02));

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const start = rowOff + x;
      if (bin[start] === 0 || visited[start] === 1) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      let minX = x, maxX = x, minY = y, maxY = y;
      let area = 0;

      while (head < tail) {
        const idx = queue[head++];
        const py = (idx / w) | 0;
        const px = idx - py * w;
        area++;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;

        for (let dy = -1; dy <= 1; dy++) {
          const ny = py + dy;
          if (ny < 0 || ny >= h) continue;
          const nRow = ny * w;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = px + dx;
            if (nx < 0 || nx >= w) continue;
            const nIdx = nRow + nx;
            if (bin[nIdx] === 1 && visited[nIdx] === 0) {
              visited[nIdx] = 1;
              queue[tail++] = nIdx;
            }
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw >= minW && bh >= minH && area >= bw + bh) {
        boxes.push({ minX, minY, maxX, maxY, w: bw, h: bh, area });
      }
    }
  }
  return boxes;
}

function dilateBinary3x3(bin: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const r0 = (y - 1) * w;
    const r1 = y * w;
    const r2 = (y + 1) * w;
    for (let x = 1; x < w - 1; x++) {
      if (
        bin[r1 + x] ||
        bin[r1 + x - 1] ||
        bin[r1 + x + 1] ||
        bin[r0 + x] ||
        bin[r2 + x]
      ) {
        out[r1 + x] = 1;
      }
    }
  }
  return out;
}

function fitRobustLine(pts: Point2D[]): Line2D | null {
  if (pts.length < 4) return null;

  const fitOnce = (subset: Point2D[]): Line2D | null => {
    const n = subset.length;
    if (n < 2) return null;
    let mx = 0, my = 0;
    for (const p of subset) {
      mx += p.x;
      my += p.y;
    }
    mx /= n;
    my /= n;
    let sxx = 0, syy = 0, sxy = 0;
    for (const p of subset) {
      const dx = p.x - mx;
      const dy = p.y - my;
      sxx += dx * dx;
      syy += dy * dy;
      sxy += dx * dy;
    }
    if (sxx + syy < 1e-6) return null;
    // Smallest eigenvector of covariance matrix
    const trace = sxx + syy;
    const diff = sxx - syy;
    const root = Math.sqrt(diff * diff + 4 * sxy * sxy);
    const lambdaMin = 0.5 * (trace - root);
    let nx: number, ny: number;
    if (Math.abs(sxy) > 1e-8) {
      nx = lambdaMin - syy;
      ny = sxy;
    } else if (sxx < syy) {
      nx = 1;
      ny = 0;
    } else {
      nx = 0;
      ny = 1;
    }
    const norm = Math.hypot(nx, ny);
    if (norm < 1e-9) return null;
    const a = nx / norm;
    const b = ny / norm;
    const c = -(a * mx + b * my);
    return { a, b, c };
  };

  let line = fitOnce(pts);
  if (!line) return null;
  // Two rounds of inlier trimming to reject touching text/smudges
  for (let iter = 0; iter < 2; iter++) {
    const dists = pts.map((p) => Math.abs(line!.a * p.x + line!.b * p.y + line!.c));
    const sorted = [...dists].sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length * 0.5)];
    const thresh = Math.max(2.0, med * 2.2);
    const inliers = pts.filter((_, i) => dists[i] <= thresh);
    if (inliers.length >= 4) {
      const next = fitOnce(inliers);
      if (next) line = next;
    }
  }
  return line;
}

function intersectLines(l1: Line2D, l2: Line2D): Point2D | null {
  const det = l1.a * l2.b - l2.a * l1.b;
  if (Math.abs(det) < 1e-7) return null;
  return {
    x: (l1.b * l2.c - l2.b * l1.c) / det,
    y: (l2.a * l1.c - l1.a * l2.c) / det,
  };
}

function refinePairOuterQuad(
  bin: Uint8Array,
  w: number,
  h: number,
  left: ComponentBox,
  right: ComponentBox
): Point2D[] {
  const fallback = [
    { x: left.minX, y: left.minY },
    { x: right.maxX, y: right.minY },
    { x: right.maxX, y: right.maxY },
    { x: left.minX, y: left.maxY },
  ];

  const topPts: Point2D[] = [];
  const botPts: Point2D[] = [];
  const leftPts: Point2D[] = [];
  const rightPts: Point2D[] = [];

  const scanTopBot = (box: ComponentBox) => {
    const padX = Math.max(4, Math.floor(box.w * 0.05));
    const bandY = Math.max(6, Math.floor(box.h * 0.16));
    const stepX = Math.max(1, Math.floor(box.w / 60));
    for (let x = box.minX + padX; x <= box.maxX - padX; x += stepX) {
      for (let y = Math.max(0, box.minY - 2); y <= Math.min(h - 1, box.minY + bandY); y++) {
        if (bin[y * w + x] === 1) {
          topPts.push({ x, y });
          break;
        }
      }
      for (let y = Math.min(h - 1, box.maxY + 2); y >= Math.max(0, box.maxY - bandY); y--) {
        if (bin[y * w + x] === 1) {
          botPts.push({ x, y });
          break;
        }
      }
    }
  };
  scanTopBot(left);
  scanTopBot(right);

  const padYL = Math.max(3, Math.floor(left.h * 0.08));
  const bandXL = Math.max(5, Math.floor(left.w * 0.06));
  const stepYL = Math.max(1, Math.floor(left.h / 35));
  for (let y = left.minY + padYL; y <= left.maxY - padYL; y += stepYL) {
    for (let x = Math.max(0, left.minX - 2); x <= Math.min(w - 1, left.minX + bandXL); x++) {
      if (bin[y * w + x] === 1) {
        leftPts.push({ x, y });
        break;
      }
    }
  }

  const padYR = Math.max(3, Math.floor(right.h * 0.08));
  const bandXR = Math.max(5, Math.floor(right.w * 0.08));
  const stepYR = Math.max(1, Math.floor(right.h / 35));
  for (let y = right.minY + padYR; y <= right.maxY - padYR; y += stepYR) {
    for (let x = Math.min(w - 1, right.maxX + 2); x >= Math.max(0, right.maxX - bandXR); x--) {
      if (bin[y * w + x] === 1) {
        rightPts.push({ x, y });
        break;
      }
    }
  }

  const topLine = fitRobustLine(topPts);
  const botLine = fitRobustLine(botPts);
  const leftLine = fitRobustLine(leftPts);
  const rightLine = fitRobustLine(rightPts);
  if (!topLine || !botLine || !leftLine || !rightLine) return fallback;

  const tl = intersectLines(topLine, leftLine);
  const tr = intersectLines(topLine, rightLine);
  const br = intersectLines(botLine, rightLine);
  const bl = intersectLines(botLine, leftLine);
  if (!tl || !tr || !br || !bl) return fallback;

  const fullW = right.maxX - left.minX;
  const fullH = Math.max(left.h, right.h);
  const tol = Math.max(10, fullH * 0.3);
  const valid =
    tl.x >= left.minX - tol &&
    bl.x >= left.minX - tol &&
    tr.x <= right.maxX + tol &&
    br.x <= right.maxX + tol &&
    tr.x - tl.x > fullW * 0.7 &&
    br.x - bl.x > fullW * 0.7 &&
    bl.y - tl.y > fullH * 0.7 &&
    br.y - tr.y > fullH * 0.7;

  return valid ? [tl, tr, br, bl] : fallback;
}

/**
 * Scores a candidate Table-3 quad by checking 5-row horizontal borders,
 * Left (13 cols) & Right (5 cols) vertical grid lines, white central spacer,
 * and Row 0 header (#E8ECEF shading) vs Row 4 orientation.
 */
function verifyTable3Candidate(
  gray: Uint8Array,
  srcW: number,
  srcH: number,
  quad: Point2D[]
): { score: number; inverted180: boolean } {
  const miniW = 510;
  const miniH = 90;
  const testWithQuad = (q: Point2D[]) => {
    const invH = computeHomographyLocal(
      [
        { x: 0, y: 0 },
        { x: miniW - 1, y: 0 },
        { x: miniW - 1, y: miniH - 1 },
        { x: 0, y: miniH - 1 },
      ],
      q
    );
    if (!invH) return -999;
    const mini = warpGray(gray, srcW, srcH, invH, miniW, miniH);

    // Estimate local black & white levels inside mini
    const sorted = Array.from(mini).sort((a, b) => a - b);
    const blk = sorted[Math.floor(sorted.length * 0.03)];
    const wht = sorted[Math.floor(sorted.length * 0.90)];
    if (wht - blk < 28) return -999;
    const thr = blk + (wht - blk) * 0.56;

    const spacerX0 = Math.round((LEFT_TOTAL_DXA / TOTAL_DXA) * (miniW - 1));
    const spacerX1 = Math.round((RIGHT_START_DXA / TOTAL_DXA) * (miniW - 1));

    // 1. Horizontal lines at r * 18 (r = 0..5) spanning Left and Right blocks
    let horizScore = 0;
    for (let r = 0; r <= 5; r++) {
      const targetY = clamp(Math.round((r * (miniH - 1)) / 5), 0, miniH - 1);
      let bestDark = 0;
      for (let dy = -3; dy <= 3; dy++) {
        const yy = clamp(targetY + dy, 0, miniH - 1);
        let darkCount = 0;
        let samples = 0;
        for (let x = 4; x < miniW - 4; x++) {
          if (x >= spacerX0 - 1 && x <= spacerX1 + 1) continue;
          samples++;
          if (mini[yy * miniW + x] < thr) darkCount++;
        }
        bestDark = Math.max(bestDark, darkCount / Math.max(1, samples));
      }
      horizScore += bestDark;
    }
    horizScore /= 6;

    // 2. Vertical column lines along expected AI_SHEET_GRID_COL_WIDTHS
    let cum = 0;
    const expectedVXs: number[] = [0];
    for (const cw of AI_SHEET_GRID_COL_WIDTHS) {
      cum += cw;
      expectedVXs.push((cum / TOTAL_DXA) * (miniW - 1));
    }
    let vertHits = 0;
    for (const vx of expectedVXs) {
      let bestDark = 0;
      for (let dx = -3; dx <= 3; dx++) {
        const xx = clamp(Math.round(vx + dx), 0, miniW - 1);
        let darkCount = 0;
        for (let y = 4; y < miniH - 4; y++) {
          if (mini[y * miniW + xx] < thr) darkCount++;
        }
        bestDark = Math.max(bestDark, darkCount / (miniH - 8));
      }
      if (bestDark >= 0.38) vertHits++;
    }
    const vertScore = vertHits / expectedVXs.length;

    // 3. Spacer gap should be brighter than ink strokes
    let spacerSum = 0;
    let spacerN = 0;
    for (let y = 10; y < miniH - 10; y++) {
      for (let x = spacerX0 + 1; x <= spacerX1 - 1; x++) {
        spacerSum += mini[y * miniW + x];
        spacerN++;
      }
    }
    const spacerBrightness =
      spacerN > 0 ? (spacerSum / spacerN - blk) / (wht - blk) : 0.7;

    // 4. Header shading asymmetry (Row 0 has #E8ECEF shading -> slightly lower background brightness than Row 4)
    const rowBright = (y0: number, y1: number) => {
      const vals: number[] = [];
      for (let y = y0; y <= y1; y++) {
        for (let x = 28; x < spacerX0 - 4; x += 3) {
          vals.push(mini[y * miniW + x]);
        }
      }
      vals.sort((a, b) => a - b);
      return vals[Math.floor(vals.length * 0.72)] ?? wht;
    };
    const r0B = rowBright(4, 15);
    const r4B = rowBright(miniH - 16, miniH - 5);
    const hdrDiff = (r4B - r0B) / (wht - blk);

    const total = horizScore * 0.42 + vertScore * 0.43 + clamp(spacerBrightness, 0, 1) * 0.15;
    return total + (hdrDiff > 0.03 ? 0.02 : 0);
  };

  const s0 = testWithQuad(quad);
  const q180 = [quad[2], quad[3], quad[0], quad[1]];
  const s180 = testWithQuad(q180);

  if (s180 > s0 + 0.015) {
    return { score: s180, inverted180: true };
  }
  return { score: s0, inverted180: false };
}

function findBestTable3QuadInBinary(
  gray: Uint8Array,
  bin: Uint8Array,
  w: number,
  h: number
): { quad: Point2D[]; score: number; inverted180: boolean } | null {
  const passes = [bin, dilateBinary3x3(bin, w, h)];
  let best: { quad: Point2D[]; score: number; inverted180: boolean } | null = null;

  for (const activeBin of passes) {
    const comps = extractComponents(activeBin, w, h);

    // Case A: Separate Left + Right rectangular blocks
    for (let i = 0; i < comps.length; i++) {
      const L = comps[i];
      const arL = L.h / L.w;
      if (L.w < w * 0.12 || L.w > w * 0.68 || arL < 0.13 || arL > 0.50) continue;

      for (let j = 0; j < comps.length; j++) {
        if (i === j) continue;
        const R = comps[j];
        if (R.minX < L.minX + L.w * 0.65) continue;

        const wRatio = R.w / L.w;
        if (wRatio < 0.58 || wRatio > 0.94) continue;

        const hRatio = Math.min(L.h, R.h) / Math.max(L.h, R.h);
        if (hRatio < 0.74) continue;

        const ovY = Math.min(L.maxY, R.maxY) - Math.max(L.minY, R.minY);
        if (ovY < Math.max(L.h, R.h) * 0.70) continue;

        const gap = R.minX - L.maxX;
        if (gap < -0.04 * L.w || gap > 0.14 * L.w) continue;

        const quad = refinePairOuterQuad(bin, w, h, L, R);
        const res = verifyTable3Candidate(gray, w, h, quad);
        if (res.score >= 0.55 && (!best || res.score > best.score)) {
          best = { quad, score: res.score, inverted180: res.inverted180 };
        }
      }

      // Case B: Merged Left + Right into one connected component (gap filled by shadow/compression)
      if (L.w >= w * 0.24 && L.h / L.w >= 0.09 && L.h / L.w <= 0.30) {
        const splitX = L.minX + Math.round((LEFT_TOTAL_DXA / TOTAL_DXA) * L.w);
        const splitX2 = L.minX + Math.round((RIGHT_START_DXA / TOTAL_DXA) * L.w);
        const fakeL: ComponentBox = { ...L, maxX: splitX, w: splitX - L.minX + 1 };
        const fakeR: ComponentBox = { ...L, minX: splitX2, w: L.maxX - splitX2 + 1 };
        const quad = refinePairOuterQuad(bin, w, h, fakeL, fakeR);
        const res = verifyTable3Candidate(gray, w, h, quad);
        if (res.score >= 0.58 && (!best || res.score > best.score)) {
          best = { quad, score: res.score, inverted180: res.inverted180 };
        }
      }
    }

    if (best && best.score >= 0.72) break;
  }

  // Case C: Projection rescue for broken borders (e.g., strong glare cutting corners)
  if (!best || best.score < 0.55) {
    const rowScores = new Float32Array(h);
    const xStart = Math.floor(w * 0.06);
    const xEnd = Math.ceil(w * 0.94);
    const span = Math.max(1, xEnd - xStart);
    for (let y = 0; y < h; y++) {
      let c = 0;
      const off = y * w;
      for (let x = xStart; x < xEnd; x++) c += bin[off + x];
      rowScores[y] = c / span;
    }

    const peaks: number[] = [];
    for (let y = 2; y < h - 2; y++) {
      if (rowScores[y] >= 0.26 && rowScores[y] >= rowScores[y - 1] && rowScores[y] >= rowScores[y + 1]) {
        if (peaks.length === 0 || y - peaks[peaks.length - 1] >= Math.max(6, h * 0.008)) {
          peaks.push(y);
        } else if (rowScores[y] > rowScores[peaks[peaks.length - 1]]) {
          peaks[peaks.length - 1] = y;
        }
      }
    }

    for (let p = 0; p + 5 < peaks.length; p++) {
      const y0 = peaks[p];
      const y5 = peaks[p + 5];
      const totalH = y5 - y0;
      const expectedStep = totalH / 5;
      if (expectedStep < 8 || totalH > h * 0.35) continue;
      let aligned = true;
      for (let k = 1; k < 5; k++) {
        const err = Math.abs(peaks[p + k] - (y0 + k * expectedStep));
        if (err > Math.max(4, expectedStep * 0.24)) {
          aligned = false;
          break;
        }
      }
      if (!aligned) continue;

      // Find left-most & right-most vertical grid strokes inside y0..y5
      let lx = -1;
      let rx = -1;
      for (let x = 2; x < w - 2; x++) {
        let dark = 0;
        for (let y = y0; y <= y5; y++) dark += bin[y * w + x];
        if (dark / (totalH + 1) >= 0.55) {
          if (lx === -1) lx = x;
          rx = x;
        }
      }
      if (lx >= 0 && rx - lx >= w * 0.22) {
        const quad = [
          { x: lx, y: y0 },
          { x: rx, y: y0 },
          { x: rx, y: y5 },
          { x: lx, y: y5 },
        ];
        const res = verifyTable3Candidate(gray, w, h, quad);
        if (res.score >= 0.55 && (!best || res.score > best.score)) {
          best = { quad, score: res.score, inverted180: res.inverted180 };
        }
      }
    }
  }

  return best;
}

function rotateGray90CW(gray: Uint8Array, w: number, h: number): { gray: Uint8Array; w: number; h: number } {
  const nw = h;
  const nh = w;
  const out = new Uint8Array(nw * nh);
  for (let y = 0; y < h; y++) {
    const srcOff = y * w;
    const dstX = h - 1 - y;
    for (let x = 0; x < w; x++) {
      out[x * nw + dstX] = gray[srcOff + x];
    }
  }
  return { gray: out, w: nw, h: nh };
}

function rotateBinary90CW(bin: Uint8Array, w: number, h: number): Uint8Array {
  const nw = h;
  const out = new Uint8Array(nw * w);
  for (let y = 0; y < h; y++) {
    const srcOff = y * w;
    const dstX = h - 1 - y;
    for (let x = 0; x < w; x++) {
      out[x * nw + dstX] = bin[srcOff + x];
    }
  }
  return out;
}

function mapQuad90CWToOrig(pt: Point2D, origH: number): Point2D {
  // In 90CW: nx = origH - 1 - origY, ny = origX  =>  origX = ny, origY = origH - 1 - nx
  return { x: pt.y, y: origH - 1 - pt.x };
}

function refineGridLines(
  gridGray: Uint8Array,
  blackRef: number,
  paperWhite: number
): { yLines: number[]; leftXs: number[]; rightXs: number[] } {
  const thr = blackRef + (paperWhite - blackRef) * 0.50;

  // 1. 6 horizontal row boundaries yLines[0..5]
  const yLines: number[] = [0, 48, 96, 144, 192, GRID_H - 1];
  for (let r = 0; r <= 5; r++) {
    const exp = (r * (GRID_H - 1)) / 5;
    const win = r === 0 || r === 5 ? 6 : 12;
    let bestY = Math.round(exp);
    let bestScore = -1;
    for (let y = Math.max(0, Math.round(exp - win)); y <= Math.min(GRID_H - 1, Math.round(exp + win)); y++) {
      let dark = 0;
      const off = y * GRID_W;
      for (let x = 12; x < GRID_W - 12; x += 2) {
        if (x >= 840 && x <= 900) continue;
        dark += Math.max(0, thr - gridGray[off + x]);
      }
      if (dark > bestScore) {
        bestScore = dark;
        bestY = y;
      }
    }
    yLines[r] = bestY;
  }

  // 2. Vertical column lines leftXs[0..13] and rightXs[0..5]
  const leftCum: number[] = [];
  let acc = 0;
  leftCum.push(0);
  for (let i = 0; i <= 12; i++) {
    acc += AI_SHEET_GRID_COL_WIDTHS[i];
    leftCum.push((acc / TOTAL_DXA) * (GRID_W - 1));
  }
  const leftXs = leftCum.map((exp, idx) => {
    const win = idx === 0 || idx === 13 ? 7 : 10;
    let bestX = Math.round(exp);
    let bestScore = -1;
    for (let x = Math.max(0, Math.round(exp - win)); x <= Math.min(GRID_W - 1, Math.round(exp + win)); x++) {
      let dark = 0;
      for (let y = yLines[0] + 4; y <= yLines[5] - 4; y += 2) {
        dark += Math.max(0, thr - gridGray[y * GRID_W + x]);
      }
      if (dark > bestScore) {
        bestScore = dark;
        bestX = x;
      }
    }
    return bestX;
  });

  const rightCum: number[] = [];
  acc = RIGHT_START_DXA;
  rightCum.push((acc / TOTAL_DXA) * (GRID_W - 1));
  for (let i = 14; i <= 18; i++) {
    acc += AI_SHEET_GRID_COL_WIDTHS[i];
    rightCum.push((acc / TOTAL_DXA) * (GRID_W - 1));
  }
  const rightXs = rightCum.map((exp, idx) => {
    const win = idx === 0 || idx === 5 ? 7 : 12;
    let bestX = Math.round(exp);
    let bestScore = -1;
    for (let x = Math.max(0, Math.round(exp - win)); x <= Math.min(GRID_W - 1, Math.round(exp + win)); x++) {
      let dark = 0;
      for (let y = yLines[0] + 4; y <= yLines[5] - 4; y += 2) {
        dark += Math.max(0, thr - gridGray[y * GRID_W + x]);
      }
      if (dark > bestScore) {
        bestScore = dark;
        bestX = x;
      }
    }
    return bestX;
  });

  return { yLines, leftXs, rightXs };
}

function estimateLocalCellPaperWhite(
  gridGray: Uint8Array,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  fallbackWhite: number
): number {
  const samples: number[] = [];
  const ix0 = clamp(Math.round(x0 + 3), 0, GRID_W - 1);
  const ix1 = clamp(Math.round(x1 - 3), 0, GRID_W - 1);
  const iy0 = clamp(Math.round(y0 + 3), 0, GRID_H - 1);
  const iy1 = clamp(Math.round(y1 - 3), 0, GRID_H - 1);
  for (let y = iy0; y <= iy1; y += 2) {
    const off = y * GRID_W;
    for (let x = ix0; x <= ix1; x += 2) {
      samples.push(gridGray[off + x]);
    }
  }
  if (samples.length < 12) return fallbackWhite;
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length * 0.85)];
}

function findConsensusMcBubbleSpec(
  gridGray: Uint8Array,
  yLines: number[],
  leftXs: number[],
  mcActiveCols: number,
  blackRef: number,
  paperWhite: number
): { dx: number; dy: number; r: number } {
  const candidatesDx = [-3, -1.5, 0, 1.5, 3];
  const candidatesDy = [-3, -1.5, 0, 1.5, 3];
  const candidatesR = [8.5, 9.5, 10.5, 11.5, 12.5];
  const dyn = Math.max(40, paperWhite - blackRef);

  const bestHits: Array<{ dx: number; dy: number; r: number }> = [];
  const colsToCheck = Math.min(12, Math.max(1, mcActiveCols));

  for (let c = 1; c <= colsToCheck; c++) {
    const cellCx = (leftXs[c] + leftXs[c + 1]) / 2;
    for (let rIdx = 1; rIdx <= 4; rIdx++) {
      const cellCy = (yLines[rIdx] + yLines[rIdx + 1]) / 2;
      // Only calibrate from lightly inked / blank cells
      let darkCenter = 0;
      for (let yy = -5; yy <= 5; yy += 2) {
        for (let xx = -5; xx <= 5; xx += 2) {
          const val = bilinearSample(gridGray, GRID_W, GRID_H, cellCx + xx, cellCy + yy);
          if ((paperWhite - val) / dyn > 0.40) darkCenter++;
        }
      }
      if (darkCenter > 16) continue;

      let topScore = -999;
      let topSpec = { dx: 0, dy: 0, r: 10.5 };
      for (const rr of candidatesR) {
        for (const dy of candidatesDy) {
          for (const dx of candidatesDx) {
            const cx = cellCx + dx;
            const cy = cellCy + dy;
            let ringSum = 0;
            let innerGapSum = 0;
            let gapSum = 0;
            const N = 12;
            for (let k = 0; k < N; k++) {
              const ang = (k * Math.PI * 2) / N;
              const ca = Math.cos(ang);
              const sa = Math.sin(ang);
              ringSum += (paperWhite - bilinearSample(gridGray, GRID_W, GRID_H, cx + ca * rr, cy + sa * rr)) / dyn;
              innerGapSum += (paperWhite - bilinearSample(gridGray, GRID_W, GRID_H, cx + ca * Math.max(2, rr - 2.4), cy + sa * Math.max(2, rr - 2.4))) / dyn;
              gapSum += (paperWhite - bilinearSample(gridGray, GRID_W, GRID_H, cx + ca * (rr + 2.8), cy + sa * (rr + 2.8))) / dyn;
            }
            const score = (ringSum - (innerGapSum + gapSum) * 0.45) / N;
            if (score > topScore) {
              topScore = score;
              topSpec = { dx, dy, r: rr };
            }
          }
        }
      }
      if (topScore > 0.08) bestHits.push(topSpec);
    }
  }

  if (bestHits.length === 0) return { dx: 0, dy: 0, r: 10.5 };
  const med = (arr: number[]) => {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  return {
    dx: med(bestHits.map((h) => h.dx)),
    dy: med(bestHits.map((h) => h.dy)),
    r: med(bestHits.map((h) => h.r)),
  };
}

function findConsensusTfBubbleSpec(
  gridGray: Uint8Array,
  yLines: number[],
  rightXs: number[],
  tfActiveRows: number,
  blackRef: number,
  paperWhite: number
): { halfGap: number; dy: number; r: number } {
  const halfGaps = [17, 20, 23, 26, 29];
  const dys = [-2, 0, 2];
  const rs = [8.5, 9.5, 10.5, 11.5];
  const dyn = Math.max(40, paperWhite - blackRef);
  const rowsToCheck = Math.min(4, Math.max(1, tfActiveRows));
  const bestHits: Array<{ halfGap: number; dy: number; r: number }> = [];

  for (let rIdx = 1; rIdx <= rowsToCheck; rIdx++) {
    const cellCy = (yLines[rIdx] + yLines[rIdx + 1]) / 2;
    for (let c = 1; c <= 4; c++) {
      const cellCx = (rightXs[c] + rightXs[c + 1]) / 2;
      let bestScore = -999;
      let bestSpec = { halfGap: 23, dy: 0, r: 9.8 };
      for (const hg of halfGaps) {
        for (const rr of rs) {
          for (const dy of dys) {
            let ringSum = 0;
            let outerSum = 0;
            let valid = 0;
            for (const side of [-1, 1]) {
              const cx = cellCx + side * hg;
              const cy = cellCy + dy;
              for (let k = 0; k < 10; k++) {
                const ang = (k * Math.PI * 2) / 10;
                const ca = Math.cos(ang);
                const sa = Math.sin(ang);
                ringSum += (paperWhite - bilinearSample(gridGray, GRID_W, GRID_H, cx + ca * rr, cy + sa * rr)) / dyn;
                outerSum += (paperWhite - bilinearSample(gridGray, GRID_W, GRID_H, cx + ca * (rr + 2.8), cy + sa * (rr + 2.8))) / dyn;
                valid++;
              }
            }
            const score = (ringSum - outerSum * 0.75) / Math.max(1, valid);
            if (score > bestScore) {
              bestScore = score;
              bestSpec = { halfGap: hg, dy, r: rr };
            }
          }
        }
      }
      if (bestScore > 0.08) bestHits.push(bestSpec);
    }
  }

  if (bestHits.length === 0) return { halfGap: 23, dy: 0, r: 9.8 };
  const med = (arr: number[]) => {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  return {
    halfGap: med(bestHits.map((h) => h.halfGap)),
    dy: med(bestHits.map((h) => h.dy)),
    r: med(bestHits.map((h) => h.r)),
  };
}

function measureSingleBubbleRaw(
  gridGray: Uint8Array,
  cx: number,
  cy: number,
  r: number,
  cellBounds: { x0: number; x1: number; y0: number; y1: number },
  siblingCx: number | null,
  blackRef: number,
  localPaperWhite: number
): Omit<
  BubbleMetrics,
  'isSolidFill' | 'isBorderlineFill' | 'isCrossedX' | 'isBorderlineX' | 'isCircledOuter' | 'isUncertainOuter'
> & {
  label: string;
} {
  const dyn = Math.max(38, localPaperWhite - blackRef);

  // 1. Core measurements inside u <= 0.78
  const coreSamples: number[] = [];
  const coreR = r * 0.76;
  const step = Math.max(1.2, coreR / 5);
  let sumDark = 0;
  let darkCount = 0;
  for (let dy = -coreR; dy <= coreR + 0.01; dy += step) {
    for (let dx = -coreR; dx <= coreR + 0.01; dx += step) {
      if (dx * dx + dy * dy <= coreR * coreR) {
        const sx = cx + dx;
        const sy = cy + dy;
        const gVal = bilinearSample(gridGray, GRID_W, GRID_H, sx, sy);
        const nd = clamp((localPaperWhite - gVal) / dyn, 0, 1);
        coreSamples.push(nd);
        sumDark += nd;
        if (nd >= 0.34) darkCount++;
      }
    }
  }
  coreSamples.sort((a, b) => a - b);
  const coreMeanDark = coreSamples.length > 0 ? sumDark / coreSamples.length : 0;
  const coreDarkRatio = coreSamples.length > 0 ? darkCount / coreSamples.length : 0;
  // 25th percentile from lightest => 75% of pixels in core are at least this dark!
  const coreP25Dark =
    coreSamples.length > 0 ? coreSamples[Math.floor(coreSamples.length * 0.25)] : 0;

  // 1b. 8-spoke interior ring at u = 0.72 to separate thick X/+ marks (white wedges) from solid ● fill
  const spokeVals: number[] = [];
  for (let k = 0; k < 8; k++) {
    const ang = (k * Math.PI) / 4;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    let maxSpoke = 0;
    for (const u of [0.64, 0.74]) {
      const gVal = bilinearSample(gridGray, GRID_W, GRID_H, cx + ca * r * u, cy + sa * r * u);
      const nd = clamp((localPaperWhite - gVal) / dyn, 0, 1);
      if (nd > maxSpoke) maxSpoke = nd;
    }
    spokeVals.push(maxSpoke);
  }
  const evenMean = (spokeVals[0] + spokeVals[2] + spokeVals[4] + spokeVals[6]) / 4;
  const oddMean = (spokeVals[1] + spokeVals[3] + spokeVals[5] + spokeVals[7]) / 4;
  const spokeContrast = Math.abs(oddMean - evenMean);
  const edgeMin8 = Math.min(...spokeVals);

  // 2. Outer detached circle probe across 16 angular rays
  const numRays = 16;
  const gapDips: number[] = [];
  const outerPeaks: number[] = [];
  const detachedHitQuad = [false, false, false, false];
  const emptyHitQuad = [false, false, false, false];
  let validRays = 0;
  let detachedHitCount = 0;
  let emptyRingHitCount = 0;

  const borderPad = 2.6;
  const halfSibDist = siblingCx !== null ? Math.abs(siblingCx - cx) * 0.48 : 999;

  for (let k = 0; k < numRays; k++) {
    const ang = (k * Math.PI * 2) / numRays;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const quadIdx = ca >= 0 ? (sa >= 0 ? 0 : 3) : sa >= 0 ? 1 : 2;

    // Max allowable radial multiplier along this ray before hitting border or sibling bubble
    let maxAllowedU = 1.98;
    const checkPos = (u: number) => {
      const px = cx + ca * r * u;
      const py = cy + sa * r * u;
      if (
        px < cellBounds.x0 + borderPad ||
        px > cellBounds.x1 - borderPad ||
        py < cellBounds.y0 + borderPad ||
        py > cellBounds.y1 - borderPad
      ) {
        return false;
      }
      if (siblingCx !== null && Math.abs(px - siblingCx) < halfSibDist) {
        return false;
      }
      return true;
    };

    while (maxAllowedU > 1.25 && !checkPos(maxAllowedU)) {
      maxAllowedU -= 0.08;
    }
    if (maxAllowedU < 1.32) continue;
    validRays++;

    // Walk u from 1.06 to min(1.50, maxAllowedU - 0.14) to find brightest gap dip outside printed bubble rim
    let minGapDark = 1.0;
    let minGapU = 1.24;
    const gapLimit = Math.min(1.50, maxAllowedU - 0.14);
    for (let u = 1.06; u <= gapLimit + 0.001; u += 0.07) {
      const gVal = bilinearSample(gridGray, GRID_W, GRID_H, cx + ca * r * u, cy + sa * r * u);
      const nd = clamp((localPaperWhite - gVal) / dyn, 0, 1);
      if (nd < minGapDark) {
        minGapDark = nd;
        minGapU = u;
      }
    }

    // Walk u from max(1.34, minGapU + 0.10) to maxAllowedU to find outer ring stroke peak
    let peakOuterDark = 0;
    const outerStart = Math.max(1.34, minGapU + 0.10);
    for (let u = outerStart; u <= maxAllowedU + 0.001; u += 0.07) {
      const gVal = bilinearSample(gridGray, GRID_W, GRID_H, cx + ca * r * u, cy + sa * r * u);
      const nd = clamp((localPaperWhite - gVal) / dyn, 0, 1);
      if (nd > peakOuterDark) peakOuterDark = nd;
    }

    const gapDip = peakOuterDark - minGapDark;
    gapDips.push(gapDip);
    outerPeaks.push(peakOuterDark);

    // Clear detached outer stroke (works both when solid black and when hollow inside)
    if (peakOuterDark >= 0.35 && gapDip >= 0.16) {
      detachedHitCount++;
      detachedHitQuad[quadIdx] = true;
    }
    // General outer ring stroke strictly beyond the printed rim (u >= 1.36) when interior is NOT solid black
    let anyOuterStroke = 0;
    for (let u = 1.36; u <= maxAllowedU + 0.001; u += 0.07) {
      const gVal = bilinearSample(gridGray, GRID_W, GRID_H, cx + ca * r * u, cy + sa * r * u);
      const nd = clamp((localPaperWhite - gVal) / dyn, 0, 1);
      if (nd > anyOuterStroke) anyOuterStroke = nd;
    }
    if (anyOuterStroke >= 0.34) {
      emptyRingHitCount++;
      emptyHitQuad[quadIdx] = true;
    }
  }

  gapDips.sort((a, b) => a - b);
  outerPeaks.sort((a, b) => a - b);
  const medianGapDip =
    gapDips.length > 0 ? gapDips[Math.floor(gapDips.length * 0.5)] : 0;
  const outerPeakMedian =
    outerPeaks.length > 0 ? outerPeaks[Math.floor(outerPeaks.length * 0.5)] : 0;

  const detachedFrac = validRays > 0 ? detachedHitCount / validRays : 0;
  const emptyFrac = validRays > 0 ? emptyRingHitCount / validRays : 0;
  const detachedQuadHits = detachedHitQuad.filter(Boolean).length;
  const emptyQuadHits = emptyHitQuad.filter(Boolean).length;

  const isCoreSolidRough = coreDarkRatio >= 0.68 && coreP25Dark >= 0.38;
  const outerFraction = isCoreSolidRough ? detachedFrac : Math.max(detachedFrac, emptyFrac);
  const quadrantsHit = isCoreSolidRough ? detachedQuadHits : Math.max(detachedQuadHits, emptyQuadHits);
  const outerScore = clamp(
    0.55 * outerFraction + 0.35 * outerPeakMedian + 0.25 * clamp(medianGapDip, 0, 0.5),
    0,
    1
  );
  const xScore = clamp(coreDarkRatio * 0.6 + coreMeanDark * 0.4, 0, 1);

  return {
    label: '',
    cx,
    cy,
    r,
    coreDarkRatio,
    coreMeanDark,
    coreP25Dark,
    edgeMin8,
    spokeContrast,
    outerFraction,
    quadrantsHit,
    outerPeakMedian,
    medianGapDip,
    outerScore,
    xScore,
    fillScore: Number(Math.max(coreMeanDark, outerFraction * 0.85).toFixed(3)),
  };
}

function finalizeBubbleMetrics(
  rawList: Array<
    ReturnType<typeof measureSingleBubbleRaw> & { label: string }
  >,
  blankCoreRatio: number,
  blankCoreMean: number
): BubbleMetrics[] {
  return rawList.map((b) => {
    // An X or + mark leaves bright cardinal/diagonal wedges at u=0.64..0.74; a solid ● fills all 8 spokes
    const hasWhiteWedges = b.spokeContrast >= 0.22 || b.edgeMin8 <= 0.30;
    const isSolidFill = !hasWhiteWedges && b.coreDarkRatio >= 0.72 && b.coreP25Dark >= 0.40;
    const isBorderlineFill =
      !isSolidFill &&
      !hasWhiteWedges &&
      ((b.coreDarkRatio >= 0.54 && b.coreP25Dark >= 0.22) ||
        (b.coreDarkRatio >= 0.64 && b.coreP25Dark >= 0.16));

    const excessRatio = b.coreDarkRatio - blankCoreRatio;
    const excessMean = b.coreMeanDark - blankCoreMean;

    const isCrossedX =
      !isSolidFill &&
      !isBorderlineFill &&
      b.coreDarkRatio >= Math.max(0.28, blankCoreRatio + 0.08) &&
      b.coreMeanDark >= Math.max(0.15, blankCoreMean + 0.065);

    const isBorderlineX =
      !isSolidFill &&
      !isBorderlineFill &&
      !isCrossedX &&
      b.coreDarkRatio >= Math.max(0.22, blankCoreRatio + 0.045) &&
      excessMean >= 0.035;

    let isCircledOuter = false;
    let isUncertainOuter = false;

    if (isSolidFill) {
      // Must have a genuine detached outer circle around the solid black fill (● → ◉)
      if (b.outerFraction >= 0.54 && b.quadrantsHit >= 3 && b.medianGapDip >= 0.14) {
        isCircledOuter = true;
      } else if (
        (b.outerFraction >= 0.20 && b.quadrantsHit >= 2) ||
        (b.outerPeakMedian >= 0.34 && b.medianGapDip >= 0.05 && b.medianGapDip < 0.14 && b.quadrantsHit >= 2)
      ) {
        isUncertainOuter = true;
      }
    } else if (isBorderlineFill) {
      if (b.outerFraction >= 0.54 && b.quadrantsHit >= 3 && b.medianGapDip >= 0.12) {
        isCircledOuter = true;
      } else if (b.outerFraction >= 0.20) {
        isUncertainOuter = true;
      }
    } else {
      // Empty or X interior with bold outer circle (Ⓑ → ◉)
      if (b.outerFraction >= 0.54 && b.quadrantsHit >= 3) {
        isCircledOuter = true;
      } else if (b.outerFraction >= 0.24 && b.quadrantsHit >= 2) {
        isUncertainOuter = true;
      }
    }

    return {
      ...b,
      isSolidFill,
      isBorderlineFill,
      isCrossedX,
      isBorderlineX,
      isCircledOuter,
      isUncertainOuter,
    };
  });
}

function classifyGroupWithPriority<T extends string>(
  metrics: BubbleMetrics[],
  codeLabel: string,
  warningCodes: string[]
): OMRRowReading<T> {
  const toMeasurement = (m: BubbleMetrics): OMRBubbleMeasurement => ({
    label: m.label,
    cx: m.cx,
    cy: m.cy,
    r: m.r,
    fillScore: Number(
      clamp(
        m.isCircledOuter
          ? 0.90 + m.outerScore * 0.1
          : m.isCrossedX
          ? 0.65 + m.xScore * 0.25
          : m.isSolidFill
          ? 0.20
          : m.coreMeanDark,
        0,
        1
      ).toFixed(3)
    ),
    coreDarkRatio: Number(m.coreDarkRatio.toFixed(3)),
  });

  const bubbles = metrics.map(toMeasurement);

  // Priority 1: Bold outer circle around bubble (◉), including when solid inside (● → ◉)
  const p1 = metrics.filter((m) => m.isCircledOuter).sort((a, b) => b.outerScore - a.outerScore);
  // Priority 2: X cross inside (ⓧ) and NOT solid black fill
  const p2 = metrics.filter((m) => m.isCrossedX && !m.isSolidFill).sort((a, b) => b.xScore - a.xScore);
  // Uncertain / smudged bubbles
  const uncertain = metrics
    .filter((m) => !m.isCircledOuter && (m.isUncertainOuter || m.isBorderlineFill))
    .sort((a, b) => Math.max(b.outerScore, b.xScore) - Math.max(a.outerScore, a.xScore));
  const borderlineX = metrics
    .filter((m) => m.isBorderlineX)
    .sort((a, b) => b.xScore - a.xScore);

  const flagWarning = (
    best: T,
    cands: T[],
    reason: string,
    confidence = 0.42
  ): OMRRowReading<T> => {
    if (!warningCodes.includes(codeLabel)) {
      warningCodes.push(codeLabel);
    }
    return {
      state: 'ambiguous',
      value: best,
      candidates: cands.length > 0 ? cands : [best],
      confidence,
      bubbles,
      reason: `${codeLabel}: ${reason}`,
    };
  };

  if (p1.length === 1) {
    if (uncertain.length > 0) {
      return flagWarning(
        p1[0].label as T,
        [p1[0].label as T, ...uncertain.map((u) => u.label as T)],
        `Ô ${uncertain.map((u) => u.label).join(', ')} lem/nhòe giữa tô đen (●) và khoanh lại (◉) — dự đoán ${p1[0].label}`,
        0.55
      );
    }
    return {
      state: 'selected',
      value: p1[0].label as T,
      candidates: [p1[0].label as T],
      confidence: Number(clamp(0.75 + p1[0].outerScore * 0.25, 0.75, 0.99).toFixed(2)),
      bubbles,
    };
  }

  if (p1.length >= 2) {
    return flagWarning(
      p1[0].label as T,
      p1.map((m) => m.label as T),
      `Có ${p1.length} ô có vòng khoanh (${p1.map((m) => m.label).join(', ')}) — dự đoán ${p1[0].label}`,
      0.38
    );
  }

  // No clear Priority 1 (◉)
  if (uncertain.length > 0) {
    // Smudged / ambiguous between ● and ◉ or messy fill
    const pool = [...uncertain, ...p2].sort(
      (a, b) => Math.max(b.outerScore, b.xScore) - Math.max(a.outerScore, a.xScore)
    );
    const best = pool[0];
    return flagWarning(
      best.label as T,
      pool.map((m) => m.label as T),
      `Mực lem/rối khó phân biệt giữa tô đen (●) và khoanh lại (◉) — dự đoán ${best.label}`,
      0.40
    );
  }

  if (p2.length === 1) {
    if (borderlineX.length > 0) {
      return flagWarning(
        p2[0].label as T,
        [p2[0].label as T, ...borderlineX.map((b) => b.label as T)],
        `Có dấu gạch mờ ở ô ${borderlineX.map((b) => b.label).join(', ')} — dự đoán ${p2[0].label}`,
        0.52
      );
    }
    return {
      state: 'selected',
      value: p2[0].label as T,
      candidates: [p2[0].label as T],
      confidence: Number(clamp(0.72 + p2[0].xScore * 0.25, 0.72, 0.96).toFixed(2)),
      bubbles,
    };
  }

  if (p2.length >= 2) {
    return flagWarning(
      p2[0].label as T,
      p2.map((m) => m.label as T),
      `Có nhiều hơn 1 ô gạch chéo X (${p2.map((m) => m.label).join(', ')}) — dự đoán ${p2[0].label}`,
      0.36
    );
  }

  if (borderlineX.length > 0) {
    return flagWarning(
      borderlineX[0].label as T,
      borderlineX.map((m) => m.label as T),
      `Dấu gạch mờ ở ô ${borderlineX[0].label} — cần GV kiểm tra`,
      0.38
    );
  }

  return {
    state: 'blank',
    value: null,
    candidates: [],
    confidence: 0.9,
    bubbles,
  };
}

/**
 * Lightweight 3-digit Exam Code extraction from Table 1 (`Mã đề: [ XXX ]`) above Table 3.
 * Falls back cleanly to single template code if template only defines one exam code.
 */
function resolveExamCodeForAISheet(
  gridGray: Uint8Array,
  gray: Uint8Array,
  srcW: number,
  srcH: number,
  table3Quad: Point2D[],
  templateExamCodes?: string[]
): { digits: OMRRowReading<string>[]; value: string; needsReview: boolean } {
  const cleanCandidates = (templateExamCodes || [])
    .map((c) => (typeof c === 'string' ? c.trim() : ''))
    .filter(Boolean);

  // Sample Table 1 bottom-left band right above Table 2/3 for printed digits in `[ XXX ]`
  let recognizedDigits = '';
  const invH = computeHomographyLocal(
    [
      { x: 0, y: 0 },
      { x: GRID_W - 1, y: 0 },
      { x: GRID_W - 1, y: GRID_H - 1 },
      { x: 0, y: GRID_H - 1 },
    ],
    table3Quad
  );
  if (invH) {
    const projectSrc = (u: number, v: number): Point2D => {
      const d = invH[6] * u + invH[7] * v + invH[8];
      return {
        x: (invH[0] * u + invH[1] * v + invH[2]) / d,
        y: (invH[3] * u + invH[4] * v + invH[5]) / d,
      };
    };
    // Band roughly covering `Mã đề: [ ... ]` in Table 1: u in [500..885], v in [-105..-34]
    const bandW = 240;
    const bandH = 44;
    const bandInv = computeHomographyLocal(
      [
        { x: 0, y: 0 },
        { x: bandW - 1, y: 0 },
        { x: bandW - 1, y: bandH - 1 },
        { x: 0, y: bandH - 1 },
      ],
      [
        projectSrc(500, -105),
        projectSrc(885, -105),
        projectSrc(885, -34),
        projectSrc(500, -34),
      ]
    );
    if (bandInv) {
      const band = warpGray(gray, srcW, srcH, bandInv, bandW, bandH);
      const sorted = Array.from(band).sort((a, b) => a - b);
      const blk = sorted[Math.floor(sorted.length * 0.04)];
      const wht = sorted[Math.floor(sorted.length * 0.85)];
      if (wht - blk > 35) {
        const thr = blk + (wht - blk) * 0.48;
        const binBand = new Uint8Array(bandW * bandH);
        for (let i = 0; i < band.length; i++) {
          binBand[i] = band[i] < thr ? 1 : 0;
        }
        // Extract blobs in the right sub-band where `[ XXX ]` sits (x >= 115)
        const comps = extractComponents(binBand, bandW, bandH, 2, 7)
          .filter(
            (c) =>
              c.minX >= 115 &&
              c.maxX <= bandW - 4 &&
              c.h >= 7 &&
              c.h <= 28 &&
              c.w >= 2 &&
              c.w <= 20
          )
          .sort((a, b) => a.minX - b.minX);

        // Trim leading `[` and trailing `]` tall thin bracket strokes if present
        const filtered = comps.filter((c, idx) => {
          const isBracket = c.w <= 5 && c.h / Math.max(1, c.w) >= 2.6;
          if (isBracket && (idx === 0 || idx === comps.length - 1)) return false;
          return true;
        });

        if (filtered.length >= 2 && filtered.length <= 5) {
          // 5x7 normalized coarse digit templates for 0..9
          const TEMPLATES: Record<string, string> = {
            '0': '01110100011000110001100011000101110',
            '1': '00100011000010000100001000010001110',
            '2': '01110100010000100110010001000011111',
            '3': '11110000010000101110000010000111110',
            '4': '00010001100101010010111110001000010',
            '5': '11111100001111000001000011000101110',
            '6': '01110100001111010001100011000101110',
            '7': '11111000010001000100010000100001000',
            '8': '01110100011000101110100011000101110',
            '9': '01110100011000101111000010000101110',
          };
          const matchedChars = filtered.map((c) => {
            if (c.w <= 3 && c.h / Math.max(1, c.w) >= 2.2) return '1';
            let bestDigit = '?';
            let bestScore = -1e9;
            for (const [digit, tpl] of Object.entries(TEMPLATES)) {
              let score = 0;
              for (let gy = 0; gy < 7; gy++) {
                const sy = Math.min(bandH - 1, Math.round(c.minY + ((gy + 0.5) / 7) * (c.h - 1)));
                for (let gx = 0; gx < 5; gx++) {
                  const sx = Math.min(bandW - 1, Math.round(c.minX + ((gx + 0.5) / 5) * (c.w - 1)));
                  const px = binBand[sy * bandW + sx];
                  const exp = tpl[gy * 5 + gx] === '1' ? 1 : 0;
                  score += px === exp ? 1 : -0.6;
                }
              }
              if (score > bestScore) {
                bestScore = score;
                bestDigit = digit;
              }
            }
            return bestScore >= 14 ? bestDigit : '?';
          });
          const rawStr = matchedChars.join('');
          if (cleanCandidates.length > 0 && !rawStr.includes('?')) {
            const exact = cleanCandidates.find((cd) => cd === rawStr);
            if (exact) recognizedDigits = exact;
          } else if (cleanCandidates.length === 0 && !rawStr.includes('?')) {
            recognizedDigits = rawStr;
          }
        } else if (filtered.length === 0 && cleanCandidates.length === 1) {
          recognizedDigits = cleanCandidates[0];
        }
      }
    }
  }

  // If template defines exactly 1 examCode, select it reliably; otherwise preserve matched/first candidate hint
  const resolved =
    recognizedDigits || (cleanCandidates.length === 1 ? cleanCandidates[0] : '');

  if (resolved) {
    const chars = resolved.slice(0, 3).padEnd(3, '?').split('');
    return {
      value: resolved,
      needsReview: resolved.includes('?'),
      digits: chars.map((ch) => ({
        state: ch === '?' ? 'blank' : 'selected',
        value: ch === '?' ? null : ch,
        candidates: ch === '?' ? [] : [ch],
        confidence: ch === '?' ? 0 : 0.88,
        bubbles: [],
      })),
    };
  }

  return {
    value: cleanCandidates.length === 0 ? '101' : '',
    needsReview: cleanCandidates.length > 1,
    digits: [0, 1, 2].map(() => ({
      state: 'blank',
      value: null,
      candidates: [],
      confidence: 0,
      bubbles: [],
    })),
  };
}

/**
 * Builds canonical OMRSheetGeometry mapped to Table-3 inside canonical 1000 x 1414 space
 * so OMRSheetInteractiveViewer, drawOMROverlayHUD, and warped overlays stay pixel-aligned.
 */
function buildAISheetCanonicalGeometry(
  yLines: number[],
  leftXs: number[],
  rightXs: number[],
  mcActiveCols: number,
  tfActiveRows: number,
  mcBubbles: BubbleSpec[][],
  tfBubbles: Array<Array<{ đ: BubbleSpec; s: BubbleSpec }>>
): OMRSheetGeometry {
  const CANON_X0 = 50;
  const CANON_W = 900; // 50..950
  const CANON_Y0 = 320;
  const CANON_H = Math.round((CANON_W * GRID_H) / GRID_W); // ~141 px

  const toCanonX = (gx: number) => CANON_X0 + (gx / GRID_W) * CANON_W;
  const toCanonY = (gy: number) => CANON_Y0 + (gy / GRID_H) * CANON_H;
  const scaleR = CANON_W / GRID_W;

  const mcLetters: OMROptionLetter[] = ['A', 'B', 'C', 'D'];
  const subKeys: OMRSubKey[] = ['a', 'b', 'c', 'd'];

  const p1Rows = Array.from({ length: mcActiveCols }).map((_, cIdx) => {
    const qNum = cIdx + 1;
    const colBubbles: BubbleSpec<OMROptionLetter>[] = mcLetters.map((lbl, rIdx) => {
      const b = mcBubbles[cIdx][rIdx];
      return {
        label: lbl,
        cx: toCanonX(b.cx),
        cy: toCanonY(b.cy),
        r: Math.max(4, b.r * scaleR),
      };
    });
    const avgCy =
      colBubbles.reduce((acc, b) => acc + b.cy, 0) / Math.max(1, colBubbles.length);
    return {
      questionNumber: qNum,
      colIndex: 0,
      rowInCol: cIdx,
      labelX: colBubbles[0]?.cx ?? toCanonX((leftXs[qNum] + leftXs[qNum + 1]) / 2),
      cy: avgCy,
      bubbles: colBubbles,
    };
  });

  const p2Blocks = Array.from({ length: tfActiveRows }).map((_, rIdx) => {
    const tfNum = rIdx + 1;
    const rowY0 = toCanonY(yLines[rIdx + 1]);
    const rowY1 = toCanonY(yLines[rIdx + 2]);
    const rows = subKeys.map((sk, sIdx) => {
      const pair = tfBubbles[rIdx][sIdx];
      const bD: BubbleSpec<OMRTrueFalseValue> = {
        label: 'Đ',
        cx: toCanonX(pair.đ.cx),
        cy: toCanonY(pair.đ.cy),
        r: Math.max(4, pair.đ.r * scaleR),
      };
      const bS: BubbleSpec<OMRTrueFalseValue> = {
        label: 'S',
        cx: toCanonX(pair.s.cx),
        cy: toCanonY(pair.s.cy),
        r: Math.max(4, pair.s.r * scaleR),
      };
      return {
        subKey: sk,
        cy: (bD.cy + bS.cy) / 2,
        bubbles: [bD, bS],
      };
    });
    return {
      questionNumber: tfNum,
      boxX: toCanonX(rightXs[0]),
      boxY: rowY0,
      boxW: toCanonX(rightXs[5]) - toCanonX(rightXs[0]),
      boxH: rowY1 - rowY0,
      rows,
    };
  });

  return {
    width: OMR_CANVAS_W,
    height: OMR_CANVAS_H,
    metaFlags: {
      schemaVersion: 2,
      showScoreBox: true,
      showSignature: false,
      showBubbleGuide: true,
      essaySectionLabel: 'PHẦN III',
      paperSize: 'A4',
      style: 'minimal',
    },
    fiducials: {
      tl: { x: CANON_X0, y: CANON_Y0 },
      tr: { x: CANON_X0 + CANON_W, y: CANON_Y0 },
      br: { x: CANON_X0 + CANON_W, y: CANON_Y0 + CANON_H },
      bl: { x: CANON_X0, y: CANON_Y0 + CANON_H },
      outerSize: 0,
      innerWhiteSize: 0,
      innerCoreSize: 0,
    },
    orientationBar: {
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      oppositeBlankRect: { x: 0, y: 0, w: 0, h: 0 },
    },
    headerBox: { x: CANON_X0, y: 40, w: CANON_W, h: 80 },
    studentInfoBox: { x: CANON_X0, y: 120, w: CANON_W, h: 120 },
    scoreBox: { x: CANON_X0 + 520, y: 120, w: 380, h: 120 },
    sbdSection: { boxX: 0, boxY: 0, boxW: 0, boxH: 0, columns: [] },
    examCodeSection: { boxX: 0, boxY: 0, boxW: 0, boxH: 0, columns: [] },
    part1Section: {
      boxX: toCanonX(leftXs[0]),
      boxY: toCanonY(yLines[0]),
      boxW: toCanonX(leftXs[13]) - toCanonX(leftXs[0]),
      boxH: CANON_H,
      columnBoxes: [
        {
          x: toCanonX(leftXs[0]),
          y: toCanonY(yLines[0]),
          w: toCanonX(leftXs[13]) - toCanonX(leftXs[0]),
          h: CANON_H,
          startQ: 1,
          endQ: mcActiveCols,
        },
      ],
      rows: p1Rows,
    },
    part2Section: {
      visible: tfActiveRows > 0,
      boxX: toCanonX(rightXs[0]),
      boxY: toCanonY(yLines[0]),
      boxW: toCanonX(rightXs[5]) - toCanonX(rightXs[0]),
      boxH: CANON_H,
      blocks: p2Blocks,
    },
    part3ShortSection: {
      visible: false,
      boxX: 0,
      boxY: 0,
      boxW: 0,
      boxH: 0,
      blocks: [],
    },
    part3Section: {
      visible: false,
      boxX: 0,
      boxY: 0,
      boxW: 0,
      boxH: 0,
      lineSpacing: 24,
    },
  };
}

function renderWarpedCanonicalDataUrl(warped: Uint8Array): string {
  if (typeof document === 'undefined') return '';
  const c = document.createElement('canvas');
  c.width = OMR_CANVAS_W;
  c.height = OMR_CANVAS_H;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(OMR_CANVAS_W, OMR_CANVAS_H);
  const dst = img.data;
  for (let i = 0, p = 0; i < warped.length; i++, p += 4) {
    const v = warped[i];
    dst[p] = v;
    dst[p + 1] = v;
    dst[p + 2] = v;
    dst[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const url = c.toDataURL('image/jpeg', 0.85);
  c.width = 0;
  c.height = 0;
  return url;
}

/**
 * Detects and grades the Page-1 16-question horizontal merged AI sheet
 * (Left: Câu 1..12 A/B/C/D; Right: Câu 13..16 Ý a..d Đ/S).
 * Works with or without the optional top title line (`Tên đề · Môn · Khối`).
 */
export function detectAndAnalyzeAISheet16(params: {
  rgbaData: Uint8ClampedArray;
  gray: Uint8Array;
  smoothGray: Uint8Array;
  binary: Uint8Array;
  binaryAlt?: Uint8Array | null;
  width: number;
  height: number;
  part1Count: number;
  part2Count: number;
  templateExamCodes?: string[];
  quality: OMRImageQuality;
  generateWarpedPreview?: boolean;
  t0: number;
}): OMRScanAnalysis | null {
  const {
    gray,
    smoothGray,
    binary,
    binaryAlt,
    width,
    height,
    part1Count,
    part2Count,
    templateExamCodes,
    quality,
    generateWarpedPreview,
    t0,
  } = params;

  let orientation: '0' | '90' | '180' | '270' = '0';
  let found = findBestTable3QuadInBinary(gray, binary, width, height);

  if ((!found || found.score < 0.62) && binaryAlt) {
    const altFound = findBestTable3QuadInBinary(gray, binaryAlt, width, height);
    if (altFound && (!found || altFound.score > found.score)) {
      found = altFound;
    }
  }

  // Fallback for 90 / 270 deg sideways mobile captures
  if (!found || found.score < 0.56) {
    const rotG = rotateGray90CW(gray, width, height);
    const rotB = rotateBinary90CW(binary, width, height);
    const rotFound = findBestTable3QuadInBinary(rotG.gray, rotB, rotG.w, rotG.h);
    if (rotFound && (!found || rotFound.score > found.score)) {
      const mappedQuad = rotFound.quad.map((pt) => mapQuad90CWToOrig(pt, height));
      found = {
        quad: mappedQuad,
        score: rotFound.score,
        inverted180: rotFound.inverted180,
      };
      orientation = rotFound.inverted180 ? '270' : '90';
    }
  }

  if (!found) return null;

  let table3Quad = found.quad;
  if (found.inverted180) {
    table3Quad = [table3Quad[2], table3Quad[3], table3Quad[0], table3Quad[1]];
    if (orientation === '0') orientation = '180';
  }

  // Warp Table 3 into high-res 1530 x 240 inspection space
  const gridInvH = computeHomographyLocal(
    [
      { x: 0, y: 0 },
      { x: GRID_W - 1, y: 0 },
      { x: GRID_W - 1, y: GRID_H - 1 },
      { x: 0, y: GRID_H - 1 },
    ],
    table3Quad
  );
  if (!gridInvH) return null;

  const gridGray = warpGray(gray, width, height, gridInvH, GRID_W, GRID_H);
  const histVals = Array.from(gridGray).sort((a, b) => a - b);
  const blackRef = histVals[Math.floor(histVals.length * 0.03)] ?? 25;
  const paperWhite = histVals[Math.floor(histVals.length * 0.88)] ?? 238;
  if (paperWhite - blackRef < 28) return null;

  const { yLines, leftXs, rightXs } = refineGridLines(gridGray, blackRef, paperWhite);

  const mcActiveCols = Math.min(12, Math.max(0, part1Count > 0 ? part1Count : 12));
  const tfActiveRows = Math.min(4, Math.max(0, Number.isFinite(part2Count) ? part2Count : 4));

  const mcCal = findConsensusMcBubbleSpec(
    gridGray,
    yLines,
    leftXs,
    mcActiveCols,
    blackRef,
    paperWhite
  );
  const tfCal = findConsensusTfBubbleSpec(
    gridGray,
    yLines,
    rightXs,
    tfActiveRows,
    blackRef,
    paperWhite
  );

  // Measure all MC bubbles and TF bubbles
  const mcRawCells: Array<Array<ReturnType<typeof measureSingleBubbleRaw>>> = [];
  const mcBubbleSpecs: BubbleSpec[][] = [];
  const mcLetters: OMROptionLetter[] = ['A', 'B', 'C', 'D'];

  for (let c = 0; c < mcActiveCols; c++) {
    const colRaw: Array<ReturnType<typeof measureSingleBubbleRaw>> = [];
    const colSpecs: BubbleSpec[] = [];
    const cellX0 = leftXs[c + 1];
    const cellX1 = leftXs[c + 2];
    const cellCx = (cellX0 + cellX1) / 2 + mcCal.dx;

    for (let r = 0; r < 4; r++) {
      const cellY0 = yLines[r + 1];
      const cellY1 = yLines[r + 2];
      const cellCy = (cellY0 + cellY1) / 2 + mcCal.dy;
      const cellWhite = estimateLocalCellPaperWhite(
        gridGray,
        cellX0,
        cellX1,
        cellY0,
        cellY1,
        paperWhite
      );
      const measured = measureSingleBubbleRaw(
        gridGray,
        cellCx,
        cellCy,
        mcCal.r,
        { x0: cellX0, x1: cellX1, y0: cellY0, y1: cellY1 },
        null,
        blackRef,
        cellWhite
      );
      measured.label = mcLetters[r];
      colRaw.push(measured);
      colSpecs.push({ label: mcLetters[r], cx: cellCx, cy: cellCy, r: mcCal.r });
    }
    mcRawCells.push(colRaw);
    mcBubbleSpecs.push(colSpecs);
  }

  const tfRawCells: Array<
    Array<{ đ: ReturnType<typeof measureSingleBubbleRaw>; s: ReturnType<typeof measureSingleBubbleRaw> }>
  > = [];
  const tfBubbleSpecs: Array<Array<{ đ: BubbleSpec; s: BubbleSpec }>> = [];

  for (let r = 0; r < tfActiveRows; r++) {
    const rowRaw: Array<{
      đ: ReturnType<typeof measureSingleBubbleRaw>;
      s: ReturnType<typeof measureSingleBubbleRaw>;
    }> = [];
    const rowSpecs: Array<{ đ: BubbleSpec; s: BubbleSpec }> = [];
    const cellY0 = yLines[r + 1];
    const cellY1 = yLines[r + 2];
    const cellCy = (cellY0 + cellY1) / 2 + tfCal.dy;

    for (let sCol = 0; sCol < 4; sCol++) {
      const cellX0 = rightXs[sCol + 1];
      const cellX1 = rightXs[sCol + 2];
      const cellCx = (cellX0 + cellX1) / 2;
      const cxD = cellCx - tfCal.halfGap;
      const cxS = cellCx + tfCal.halfGap;
      const cellWhite = estimateLocalCellPaperWhite(
        gridGray,
        cellX0,
        cellX1,
        cellY0,
        cellY1,
        paperWhite
      );
      const mD = measureSingleBubbleRaw(
        gridGray,
        cxD,
        cellCy,
        tfCal.r,
        { x0: cellX0, x1: cellX1, y0: cellY0, y1: cellY1 },
        cxS,
        blackRef,
        cellWhite
      );
      mD.label = 'Đ';
      const mS = measureSingleBubbleRaw(
        gridGray,
        cxS,
        cellCy,
        tfCal.r,
        { x0: cellX0, x1: cellX1, y0: cellY0, y1: cellY1 },
        cxD,
        blackRef,
        cellWhite
      );
      mS.label = 'S';
      rowRaw.push({ đ: mD, s: mS });
      rowSpecs.push({
        đ: { label: 'Đ', cx: cxD, cy: cellCy, r: tfCal.r },
        s: { label: 'S', cx: cxS, cy: cellCy, r: tfCal.r },
      });
    }
    tfRawCells.push(rowRaw);
    tfBubbleSpecs.push(rowSpecs);
  }

  // Adaptive blank-bubble baseline across MC & TF cells (handles font thickness variations)
  const allCoreRatios = [
    ...mcRawCells.flat().map((b) => b.coreDarkRatio),
    ...tfRawCells.flat().flatMap((p) => [p.đ.coreDarkRatio, p.s.coreDarkRatio]),
  ].sort((a, b) => a - b);
  const allCoreMeans = [
    ...mcRawCells.flat().map((b) => b.coreMeanDark),
    ...tfRawCells.flat().flatMap((p) => [p.đ.coreMeanDark, p.s.coreMeanDark]),
  ].sort((a, b) => a - b);

  const blankCoreRatio = clamp(
    allCoreRatios[Math.floor(allCoreRatios.length * 0.28)] ?? 0.16,
    0.10,
    0.25
  );
  const blankCoreMean = clamp(
    allCoreMeans[Math.floor(allCoreMeans.length * 0.28)] ?? 0.08,
    0.04,
    0.16
  );

  const warningCodes: string[] = [];
  const part1Readings: Record<number, OMRRowReading<OMROptionLetter>> = {};
  for (let c = 0; c < mcActiveCols; c++) {
    const qNum = c + 1;
    const finalized = finalizeBubbleMetrics(mcRawCells[c], blankCoreRatio, blankCoreMean);
    part1Readings[qNum] = classifyGroupWithPriority<OMROptionLetter>(
      finalized,
      `Câu ${qNum}`,
      warningCodes
    );
  }

  const subKeys: OMRSubKey[] = ['a', 'b', 'c', 'd'];
  const part2Readings: Record<number, Record<OMRSubKey, OMRRowReading<OMRTrueFalseValue>>> = {};
  for (let r = 0; r < tfActiveRows; r++) {
    const tfNum = r + 1;
    const printedQNum = mcActiveCols + tfNum;
    const qMap = {} as Record<OMRSubKey, OMRRowReading<OMRTrueFalseValue>>;
    for (let sCol = 0; sCol < 4; sCol++) {
      const sk = subKeys[sCol];
      const pair = tfRawCells[r][sCol];
      const finalized = finalizeBubbleMetrics(
        [pair.đ, pair.s],
        blankCoreRatio,
        blankCoreMean
      );
      qMap[sk] = classifyGroupWithPriority<OMRTrueFalseValue>(
        finalized,
        `Câu ${printedQNum} ý ${sk}`,
        warningCodes
      );
    }
    part2Readings[tfNum] = qMap;
  }

  // Remap canonical bubble coordinates to the customGeometry mapped inside 1000 x 1414
  const customGeometry = buildAISheetCanonicalGeometry(
    yLines,
    leftXs,
    rightXs,
    mcActiveCols,
    tfActiveRows,
    mcBubbleSpecs,
    tfBubbleSpecs
  );

  const examCodeInfo = resolveExamCodeForAISheet(
    gridGray,
    gray,
    width,
    height,
    table3Quad,
    templateExamCodes
  );

  // Convert local reading bubble coords into canonical 1000x1414 coordinates so interactive viewer aligns 1:1
  const CANON_X0 = customGeometry.fiducials.tl.x;
  const CANON_Y0 = customGeometry.fiducials.tl.y;
  const CANON_W = customGeometry.fiducials.tr.x - CANON_X0;
  const CANON_H = customGeometry.fiducials.bl.y - CANON_Y0;
  const mapBubbleCanon = (b: OMRBubbleMeasurement): OMRBubbleMeasurement => ({
    ...b,
    cx: CANON_X0 + (b.cx / GRID_W) * CANON_W,
    cy: CANON_Y0 + (b.cy / GRID_H) * CANON_H,
    r: Math.max(4, (b.r * CANON_W) / GRID_W),
  });
  for (const q of Object.keys(part1Readings)) {
    const num = Number(q);
    part1Readings[num].bubbles = part1Readings[num].bubbles.map(mapBubbleCanon);
  }
  for (const q of Object.keys(part2Readings)) {
    const num = Number(q);
    for (const sk of subKeys) {
      part2Readings[num][sk].bubbles = part2Readings[num][sk].bubbles.map(mapBubbleCanon);
    }
  }

  let cleanWarpedDataUrl: string | undefined;
  let warpedPreviewDataUrl: string | undefined;
  if (generateWarpedPreview && typeof document !== 'undefined') {
    const canonInvH = computeHomographyLocal(
      [
        customGeometry.fiducials.tl,
        customGeometry.fiducials.tr,
        customGeometry.fiducials.br,
        customGeometry.fiducials.bl,
      ],
      table3Quad
    );
    if (canonInvH) {
      const canonWarped = warpGray(gray, width, height, canonInvH, OMR_CANVAS_W, OMR_CANVAS_H);
      cleanWarpedDataUrl = renderWarpedCanonicalDataUrl(canonWarped);
      warpedPreviewDataUrl = cleanWarpedDataUrl;
    }
  }

  const elapsed = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);

  return {
    detected: true,
    sheetFormat: 'ai_sheet_16',
    orientation,
    detectedSchemaVersion: 2,
    detectedPart1Cols: 2,
    imageWidth: width,
    imageHeight: height,
    quadCorners: table3Quad,
    markerCentersFound: 4,
    quality,
    sbdDigits: [],
    sbdValue: '',
    sbdNeedsReview: false,
    examCodeDigits: examCodeInfo.digits,
    examCodeValue: examCodeInfo.value,
    examCodeNeedsReview: examCodeInfo.needsReview,
    part1Readings,
    part2Readings,
    part3ShortReadings: {},
    customGeometry,
    warningCodes,
    cleanWarpedDataUrl,
    warpedPreviewDataUrl,
    processingMs: elapsed,
  };
}
