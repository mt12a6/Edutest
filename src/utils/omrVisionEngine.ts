import {
  BubbleSpec,
  OMR_CANVAS_H,
  OMR_CANVAS_W,
  OMRSheetGeometry,
  Part3ShortQuestionBlockSpec,
  Point2D,
  generateOMRSheetGeometry
} from './omrSheetSpec';
import {
  OMRBubbleMeasurement,
  OMRImageQuality,
  OMROptionLetter,
  OMRPart3ShortReading,
  OMRRowReading,
  OMRScanAnalysis,
  OMRShortAnswerKey,
  OMRSubKey,
  OMRTemplateConfig,
  OMRTrueFalseValue
} from '../types/omr';
import { evaluateShortAnswer } from './grading';
import { detectAndAnalyzeAISheet16 } from './aiSheet16Vision';

interface BullseyeCandidate {
  x: number;
  y: number;
  size: number;
  score: number;
}

/**
 * Pure Computer Vision OMR analysis operating directly on raw RGBA ImageData.
 * Works identically in browser (video frame / uploaded image) and Node.js test harnesses.
 */
export function analyzeOMRImageData(
  imageData: { data: Uint8ClampedArray; width: number; height: number },
  config: Pick<
    OMRTemplateConfig,
    'sbdDigits' | 'examCodeDigits' | 'part1Count' | 'part2Count' | 'includePart3Essay'
  > & Partial<Pick<OMRTemplateConfig, 'schemaVersion' | 'part3ShortCount' | 'sheetLayout' | 'examCodes'>>,
  options: {
    generateWarpedPreview?: boolean;
  } = {}
): OMRScanAnalysis {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const { data, width, height } = imageData;
  const geometry = generateOMRSheetGeometry(config);

  if (width < 120 || height < 120 || data.length < width * height * 4) {
    return buildFailureAnalysis(
      width,
      height,
      geometry,
      'Khung hình quá nhỏ để nhận diện OMR.',
      0,
      t0
    );
  }

  // 1. Convert to Ink-Enhanced Grayscale + compute quality metrics
  const n = width * height;
  const gray = new Uint8Array(n);
  let sumLuma = 0;
  let minLuma = 255;
  let maxLuma = 0;

  // Histogram for 10th/90th percentile contrast check
  const hist = new Uint32Array(256);

  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const minCh = r < g ? (r < b ? r : b) : g < b ? g : b;
    // Weight minCh so blue/red/purple pen inks darken strongly just like black ink
    const ink = Math.round(0.60 * luma + 0.40 * minCh);
    gray[i] = ink;
    sumLuma += luma;
    const lumaByte = luma < 0 ? 0 : luma > 255 ? 255 : Math.round(luma);
    hist[lumaByte]++;
    if (lumaByte < minLuma) minLuma = lumaByte;
    if (lumaByte > maxLuma) maxLuma = lumaByte;
  }

  const meanBrightness = sumLuma / n;
  const p10 = findHistogramPercentile(hist, n, 0.1);
  const p90 = findHistogramPercentile(hist, n, 0.9);
  const contrastSpread = p90 - p10;

  // Compute top-decile edge sharpness across central sheet (invariant to blank white space)
  const blurScore = computeSharpnessScore(gray, width, height);

  // 2. Mild 3x3 smoothing for threshold stability against mobile ISO/JPEG grain, then Integral + Adaptive Threshold
  const smoothGray = smoothGray3x3(gray, width, height);
  const integral = buildIntegralImage(smoothGray, width, height);
  const blockRadius = Math.max(8, Math.round(Math.min(width, height) * 0.018));
  const binary = adaptiveThreshold(smoothGray, integral, width, height, blockRadius, 0.87, 11);

  // 3. Detect Nested Bullseye Square Fiducials & select best 4-corner A4 quadrilateral
  let activeBinary = binary;
  let binaryAlt: Uint8Array | null = null;
  let candidates = detectBullseyeMarkers(activeBinary, smoothGray, width, height);
  let quad = selectBestSheetQuad(candidates, width, height);

  // Two-pass rescue for dim / low-contrast mobile captures
  if (!quad) {
    const stretched = contrastStretchGray(smoothGray, p10, p90);
    const integral2 = buildIntegralImage(stretched, width, height);
    const binary2 = adaptiveThreshold(stretched, integral2, width, height, blockRadius, 0.84, 8);
    binaryAlt = binary2;
    const candidates2 = detectBullseyeMarkers(binary2, stretched, width, height);
    const quad2 = selectBestSheetQuad(candidates2, width, height);
    if (quad2 || candidates2.length > candidates.length) {
      activeBinary = binary2;
      candidates = candidates2;
      quad = quad2;
    }
  }

  const initialQuality: OMRImageQuality = {
    meanBrightness: Math.round(meanBrightness),
    contrastSpread: Math.round(contrastSpread),
    blurScore: Number(blurScore.toFixed(1)),
    skewRatio: 0,
    isTooDark: meanBrightness < 55,
    isTooBright: meanBrightness > 242,
    isBlurry: blurScore < 8.5,
    isSkewed: false,
    warnings: [],
  };
  if (initialQuality.isTooDark) {
    initialQuality.warnings.push('Ánh sáng quá tối, hãy bật đèn hoặc đưa ra nơi sáng hơn.');
  }
  if (initialQuality.isTooBright) {
    initialQuality.warnings.push('Ảnh bị chói sáng, hãy tránh ánh đèn chiếu trực tiếp lên giấy.');
  }
  if (initialQuality.isBlurry) {
    initialQuality.warnings.push('Hình ảnh hơi nhòe, vui lòng giữ chắc điện thoại.');
  }
  if (contrastSpread < 40) {
    initialQuality.warnings.push('Độ tương phản thấp — đưa phiếu sát hơn vào khung hình.');
  }

  if (!quad) {
    const ai16 = detectAndAnalyzeAISheet16({
      rgbaData: data,
      gray,
      smoothGray,
      binary,
      binaryAlt,
      width,
      height,
      part1Count: config.part1Count,
      part2Count: config.part2Count,
      templateExamCodes: config.examCodes
        ?.map((c) => (typeof c === 'string' ? c : c?.code))
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0),
      quality: initialQuality,
      generateWarpedPreview: options.generateWarpedPreview,
      t0,
    });
    if (ai16) {
      if (
        options.generateWarpedPreview &&
        typeof document !== 'undefined' &&
        ai16.customGeometry
      ) {
        ai16.annotatedOverlayDataUrl = renderAnnotatedOriginalOverlayDataUrl(
          data,
          width,
          height,
          ai16,
          ai16.customGeometry as OMRSheetGeometry
        );
      }
      return ai16;
    }

    const reason =
      candidates.length < 4
        ? `Mới thấy ${candidates.length}/4 dấu định vị góc. Đưa toàn bộ 4 ô vuông góc vào khung.`
        : 'Chưa khớp được khung phiếu A4 từ 4 dấu định vị.';
    return {
      ...buildFailureAnalysis(width, height, geometry, reason, candidates.length, t0),
      quality: initialQuality,
    };
  }

  // 5. Refine corner centers using local grayscale core centroid around each bullseye center & resolve orientation
  const refinedCorners = quad.map((pt) =>
    refineBullseyeCenter(smoothGray, width, height, pt.x, pt.y, pt.size)
  );

  const orientationResult = resolveSheetOrientationAndHomography(
    gray,
    width,
    height,
    refinedCorners,
    geometry
  );

  if (!orientationResult) {
    return {
      ...buildFailureAnalysis(
        width,
        height,
        geometry,
        'Không thể tính ma trận hiệu chỉnh phối cảnh từ 4 góc phiếu.',
        candidates.length,
        t0
      ),
      quality: initialQuality,
    };
  }

  const { orderedCorners, orientation, invH, skewRatio } = orientationResult;
  initialQuality.skewRatio = Number(skewRatio.toFixed(2));
  initialQuality.isSkewed = skewRatio > 0.34;
  if (initialQuality.isSkewed) {
    initialQuality.warnings.push('Phiếu đang đặt hơi nghiêng, giữ camera song song mặt giấy để đạt độ chính xác tối đa.');
  }

  // 6. Warp source ink-grayscale image into canonical 1000 x 1414 space
  const warped = warpGrayscaleCanonical(gray, width, height, invH, OMR_CANVAS_W, OMR_CANVAS_H);

  // Measure black reference level from the 4 fiducial centers in canonical coordinates
  const blackRef = measureCanonicalBlackRef(warped, geometry);

  // Auto-resolve exact printed geometry (handles v1 vs v2 & 2/4/5 col mismatches transparently)
  const resolved = resolveBestSheetGeometry(warped, config, geometry);
  const activeGeometry = resolved.geometry;

  // 7. Read SBD & Mã đề with border-anchored vertical grid alignment + per-column X/Y refinement
  const sbdDigits: OMRRowReading<string>[] = readVerticalDigitGrid(
    warped,
    activeGeometry.sbdSection,
    blackRef
  );
  const sbdValue = sbdDigits.map((r) => (r.state === 'selected' && r.value ? r.value : '?')).join('');
  const sbdNeedsReview = sbdDigits.some((r) => r.state === 'multiple' || r.state === 'ambiguous');

  const examCodeDigits: OMRRowReading<string>[] = readVerticalDigitGrid(
    warped,
    activeGeometry.examCodeSection,
    blackRef
  );
  const examCodeValue = examCodeDigits
    .map((r) => (r.state === 'selected' && r.value ? r.value : '?'))
    .join('');
  const examCodeNeedsReview = examCodeDigits.some(
    (r) => r.state === 'multiple' || r.state === 'ambiguous'
  );

  // Align Part I column-by-column (counters lens barrel bow & paper curl across A4 width)
  const part1ColShifts = new Map<number, { dx: number; dy: number }>();
  for (let cIdx = 0; cIdx < activeGeometry.part1Section.columnBoxes.length; cIdx++) {
    const colBubbles = activeGeometry.part1Section.rows
      .filter((r) => r.colIndex === cIdx)
      .flatMap((r) => r.bubbles);
    part1ColShifts.set(cIdx, findLocalRingShift(warped, colBubbles, 6));
  }

  const part1Readings: Record<number, OMRRowReading<OMROptionLetter>> = {};
  for (const row of activeGeometry.part1Section.rows) {
    const baseShift = part1ColShifts.get(row.colIndex) || { dx: 0, dy: 0 };
    const shiftedRow = applyShiftToBubbles(row.bubbles, baseShift.dx, baseShift.dy);
    const fineDy = findLocalAxisNudge(warped, shiftedRow, 'y', 1.5);
    part1Readings[row.questionNumber] = sampleAndClassifyGroup(
      warped,
      applyShiftToBubbles(shiftedRow, 0, fineDy),
      blackRef,
      { kind: 'horizontal_row' }
    );
  }

  const part2Readings: Record<
    number,
    Record<OMRSubKey, OMRRowReading<OMRTrueFalseValue>>
  > = {};
  for (const block of activeGeometry.part2Section.blocks) {
    const blkBubbles = block.rows.flatMap((sr) => sr.bubbles);
    const blkShift = findLocalRingShift(warped, blkBubbles, 6);
    const qMap = {} as Record<OMRSubKey, OMRRowReading<OMRTrueFalseValue>>;
    for (const subRow of block.rows) {
      const shiftedSub = applyShiftToBubbles(subRow.bubbles, blkShift.dx, blkShift.dy);
      const fineDy = findLocalAxisNudge(warped, shiftedSub, 'y', 1.5);
      qMap[subRow.subKey] = sampleAndClassifyGroup(
        warped,
        applyShiftToBubbles(shiftedSub, 0, fineDy),
        blackRef,
        { kind: 'horizontal_row' }
      );
    }
    part2Readings[block.questionNumber] = qMap;
  }

  const part3ShortReadings: Record<number, OMRPart3ShortReading> = {};
  if (activeGeometry.part3ShortSection.visible) {
    for (const blk of activeGeometry.part3ShortSection.blocks) {
      part3ShortReadings[blk.questionNumber] = readShortAnswerBlock(warped, blk, blackRef);
    }
  }

  let cleanWarpedDataUrl: string | undefined;
  let warpedPreviewDataUrl: string | undefined;
  let annotatedOverlayDataUrl: string | undefined;

  const partialResult: OMRScanAnalysis = {
    detected: true,
    orientation,
    detectedSchemaVersion: activeGeometry.metaFlags.schemaVersion,
    detectedPart1Cols: resolved.detectedPart1Cols,
    imageWidth: width,
    imageHeight: height,
    quadCorners: orderedCorners,
    markerCentersFound: candidates.length,
    quality: initialQuality,
    sbdDigits,
    sbdValue,
    sbdNeedsReview,
    examCodeDigits,
    examCodeValue,
    examCodeNeedsReview,
    part1Readings,
    part2Readings,
    part3ShortReadings,
    processingMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0),
  };

  if (options.generateWarpedPreview && typeof document !== 'undefined') {
    cleanWarpedDataUrl = renderCleanWarpedGrayscaleDataUrl(
      warped,
      OMR_CANVAS_W,
      OMR_CANVAS_H
    );
    warpedPreviewDataUrl = renderAnnotatedWarpedPreviewDataUrl(
      warped,
      OMR_CANVAS_W,
      OMR_CANVAS_H,
      partialResult,
      activeGeometry
    );
    annotatedOverlayDataUrl = renderAnnotatedOriginalOverlayDataUrl(
      data,
      width,
      height,
      partialResult,
      activeGeometry
    );
  }

  return {
    ...partialResult,
    cleanWarpedDataUrl,
    warpedPreviewDataUrl,
    annotatedOverlayDataUrl,
  };
}

function buildFailureAnalysis(
  width: number,
  height: number,
  geometry: OMRSheetGeometry,
  failureReason: string,
  markerCentersFound: number,
  t0: number
): OMRScanAnalysis {
  const elapsed = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
  const part1Readings: Record<number, OMRRowReading<OMROptionLetter>> = {};
  for (const row of geometry.part1Section.rows) {
    part1Readings[row.questionNumber] = {
      state: 'blank',
      value: null,
      candidates: [],
      confidence: 0,
      bubbles: [],
    };
  }
  const part2Readings: Record<
    number,
    Record<OMRSubKey, OMRRowReading<OMRTrueFalseValue>>
  > = {};
  for (const block of geometry.part2Section.blocks) {
    part2Readings[block.questionNumber] = {
      a: { state: 'blank', value: null, candidates: [], confidence: 0, bubbles: [] },
      b: { state: 'blank', value: null, candidates: [], confidence: 0, bubbles: [] },
      c: { state: 'blank', value: null, candidates: [], confidence: 0, bubbles: [] },
      d: { state: 'blank', value: null, candidates: [], confidence: 0, bubbles: [] },
    };
  }

  const part3ShortReadings: Record<number, OMRPart3ShortReading> = {};
  for (const blk of geometry.part3ShortSection.blocks) {
    part3ShortReadings[blk.questionNumber] = {
      questionNumber: blk.questionNumber,
      columns: [],
      recognizedText: '',
      rawChars: [],
      state: 'blank',
      confidence: 0,
      needsManualReview: false,
    };
  }

  return {
    detected: false,
    orientation: '0',
    imageWidth: width,
    imageHeight: height,
    quadCorners: null,
    markerCentersFound,
    quality: {
      meanBrightness: 128,
      contrastSpread: 50,
      blurScore: 15,
      skewRatio: 0,
      isTooDark: false,
      isTooBright: false,
      isBlurry: false,
      isSkewed: false,
      warnings: [],
    },
    sbdDigits: [],
    sbdValue: '',
    sbdNeedsReview: false,
    examCodeDigits: [],
    examCodeValue: '',
    examCodeNeedsReview: false,
    part1Readings,
    part2Readings,
    part3ShortReadings,
    failureReason,
    processingMs: elapsed,
  };
}

function readShortAnswerBlock(
  warped: Uint8Array,
  block: Part3ShortQuestionBlockSpec,
  blackRef: number
): OMRPart3ShortReading {
  const allBubbles = block.columns.flatMap((c) => c.bubbles);
  const blkShift = findLocalRingShift(warped, allBubbles, 6);
  const columns = block.columns.map((col) => {
    const shifted = applyShiftToBubbles(col.bubbles, blkShift.dx, blkShift.dy);
    const fineX = findLocalAxisNudge(warped, shifted, 'x', 1.5);
    return sampleAndClassifyGroup(
      warped,
      applyShiftToBubbles(shifted, fineX, 0),
      blackRef,
      { kind: 'vertical_column' }
    );
  });
  const rawChars = columns.map((c) => (c.state === 'selected' && c.value ? c.value : ''));

  const hasMultiple = columns.some((c) => c.state === 'multiple');
  const hasAmbiguous = columns.some((c) => c.state === 'ambiguous');
  const anyFilled = rawChars.some((ch) => ch !== '');

  // Check for internal blank gap between two filled columns (e.g. ['1', '', '5', ''])
  let firstNonBlank = -1;
  let lastNonBlank = -1;
  rawChars.forEach((ch, idx) => {
    if (ch !== '' || columns[idx].state === 'multiple' || columns[idx].state === 'ambiguous') {
      if (firstNonBlank === -1) firstNonBlank = idx;
      lastNonBlank = idx;
    }
  });
  let hasInternalGap = false;
  if (firstNonBlank !== -1) {
    for (let i = firstNonBlank; i <= lastNonBlank; i++) {
      if (rawChars[i] === '' && columns[i].state === 'blank') {
        hasInternalGap = true;
        break;
      }
    }
  }

  const recognizedText = columns
    .map((c, idx) => {
      if (c.state === 'selected' && c.value) return c.value;
      if (c.state === 'multiple' || c.state === 'ambiguous') return '?';
      if (hasInternalGap && idx >= firstNonBlank && idx <= lastNonBlank) return '_';
      return '';
    })
    .join('');

  if (!anyFilled && !hasMultiple && !hasAmbiguous) {
    return {
      questionNumber: block.questionNumber,
      columns,
      recognizedText: '',
      rawChars,
      state: 'blank',
      confidence: 0.9,
      needsManualReview: false,
    };
  }

  if (hasMultiple) {
    return {
      questionNumber: block.questionNumber,
      columns,
      recognizedText,
      rawChars,
      state: 'multiple',
      confidence: 0.25,
      needsManualReview: true,
      reason: `Câu ${block.questionNumber} (Trả lời ngắn): Có cột tô nhiều ô`,
    };
  }

  if (hasAmbiguous || hasInternalGap) {
    return {
      questionNumber: block.questionNumber,
      columns,
      recognizedText,
      rawChars,
      state: 'ambiguous',
      confidence: 0.4,
      needsManualReview: true,
      reason: hasInternalGap
        ? `Câu ${block.questionNumber} (Trả lời ngắn): Có cột trống xen giữa — cần GV kiểm tra`
        : `Câu ${block.questionNumber} (Trả lời ngắn): Nét tô mờ/chưa rõ — cần GV kiểm tra`,
    };
  }

  const confs = columns.filter((c) => c.state === 'selected').map((c) => c.confidence);
  const minConf = confs.length > 0 ? Math.min(...confs) : 0.8;

  return {
    questionNumber: block.questionNumber,
    columns,
    recognizedText,
    rawChars,
    state: 'selected',
    confidence: Number(minConf.toFixed(2)),
    needsManualReview: false,
  };
}

function findHistogramPercentile(hist: Uint32Array, total: number, pct: number): number {
  const target = total * pct;
  let acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= target) return i;
  }
  return 255;
}

function smoothGray3x3(gray: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  out.set(gray);
  for (let y = 1; y < h - 1; y++) {
    const rPrev = (y - 1) * w;
    const rCur = y * w;
    const rNext = (y + 1) * w;
    for (let x = 1; x < w - 1; x++) {
      const sum =
        gray[rPrev + x - 1] +
        (gray[rPrev + x] << 1) +
        gray[rPrev + x + 1] +
        (gray[rCur + x - 1] << 1) +
        (gray[rCur + x] << 2) +
        (gray[rCur + x + 1] << 1) +
        gray[rNext + x - 1] +
        (gray[rNext + x] << 1) +
        gray[rNext + x + 1];
      out[rCur + x] = (sum + 8) >> 4;
    }
  }
  return out;
}

function contrastStretchGray(gray: Uint8Array, pLow: number, pHigh: number): Uint8Array {
  const span = Math.max(20, pHigh - pLow);
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) {
    const norm = ((gray[i] - pLow) * 255) / span;
    out[i] = norm <= 0 ? 0 : norm >= 255 ? 255 : Math.round(norm);
  }
  return out;
}

function computeSharpnessScore(gray: Uint8Array, w: number, h: number): number {
  const stepX = Math.max(2, Math.floor(w / 120));
  const stepY = Math.max(2, Math.floor(h / 120));
  const d = Math.max(1, Math.round(Math.min(w, h) / 650));
  const xStart = Math.max(d + 1, Math.floor(w * 0.12));
  const xEnd = Math.min(w - d - 1, Math.floor(w * 0.88));
  const yStart = Math.max(d + 1, Math.floor(h * 0.12));
  const yEnd = Math.min(h - d - 1, Math.floor(h * 0.88));

  const edgeVals: number[] = [];
  for (let y = yStart; y < yEnd; y += stepY) {
    const row = y * w;
    for (let x = xStart; x < xEnd; x += stepX) {
      const c = gray[row + x];
      const lap =
        4 * c -
        gray[row + x - d] -
        gray[row + x + d] -
        gray[(y - d) * w + x] -
        gray[(y + d) * w + x];
      edgeVals.push(Math.abs(lap));
    }
  }
  if (edgeVals.length === 0) return 0;
  edgeVals.sort((a, b) => a - b);
  // Top-decile edge sharpness ignores blank paper regions so sparse sheets don't score falsely low
  const startIdx = Math.floor(edgeVals.length * 0.9);
  let sumTop = 0;
  for (let i = startIdx; i < edgeVals.length; i++) {
    sumTop += edgeVals[i];
  }
  return sumTop / Math.max(1, edgeVals.length - startIdx);
}

function buildIntegralImage(gray: Uint8Array, w: number, h: number): Float64Array {
  const intImg = new Float64Array((w + 1) * (h + 1));
  const stride = w + 1;
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    const gRow = (y - 1) * w;
    const iRow = y * stride;
    const prevRow = (y - 1) * stride;
    for (let x = 1; x <= w; x++) {
      rowSum += gray[gRow + x - 1];
      intImg[iRow + x] = intImg[prevRow + x] + rowSum;
    }
  }
  return intImg;
}

function adaptiveThreshold(
  gray: Uint8Array,
  intImg: Float64Array,
  w: number,
  h: number,
  radius: number,
  scaleFactor: number,
  minDelta: number
): Uint8Array {
  const bin = new Uint8Array(w * h);
  const stride = w + 1;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    const r0 = y0 * stride;
    const r1 = (y1 + 1) * stride;
    const gRow = y * w;
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum = intImg[r1 + x1 + 1] - intImg[r1 + x0] - intImg[r0 + x1 + 1] + intImg[r0 + x0];
      const mean = sum / count;
      const val = gray[gRow + x];
      if (val < mean * scaleFactor && mean - val > minDelta) {
        bin[gRow + x] = 1;
      }
    }
  }
  return bin;
}

/**
 * Evaluates square concentric bullseye structure directly on smoothed grayscale image:
 * - Solid outer square frame (including ALL 4 outer corners at ±0.39*s where circles are pure white!)
 * - Clean white inner square moat
 * - Solid dark central core
 * Rejects 100% of hollow bubbles with printed interior characters (A,B,C,D,Đ,S,0..9).
 */
function scoreSquareBullseyeCandidate(
  gray: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  s: number
): number | null {
  const half = s * 0.44;
  if (cx - half < 1 || cx + half >= w - 1 || cy - half < 1 || cy + half >= h - 1) {
    return null;
  }

  const sampleMean = (x: number, y: number, r = 1): number => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    let sum = 0;
    let cnt = 0;
    for (let dy = -r; dy <= r; dy++) {
      const yy = Math.max(0, Math.min(h - 1, yi + dy));
      const row = yy * w;
      for (let dx = -r; dx <= r; dx++) {
        const xx = Math.max(0, Math.min(w - 1, xi + dx));
        sum += gray[row + xx];
        cnt++;
      }
    }
    return sum / Math.max(1, cnt);
  };

  const patchR = s >= 28 ? 1 : 0;

  // 1. Inner white moat (midpoints ±0.21s and inner moat corners ±0.20s)
  const moatPts = [
    sampleMean(cx - 0.21 * s, cy, patchR),
    sampleMean(cx + 0.21 * s, cy, patchR),
    sampleMean(cx, cy - 0.21 * s, patchR),
    sampleMean(cx, cy + 0.21 * s, patchR),
    sampleMean(cx - 0.20 * s, cy - 0.20 * s, patchR),
    sampleMean(cx + 0.20 * s, cy - 0.20 * s, patchR),
    sampleMean(cx + 0.20 * s, cy + 0.20 * s, patchR),
    sampleMean(cx - 0.20 * s, cy + 0.20 * s, patchR),
  ];
  const moatMean = moatPts.reduce((a, b) => a + b, 0) / moatPts.length;
  const moatMin = Math.min(...moatPts);

  // 2. Inner dark square core (center + tiny cross within ±0.06s)
  const corePts = [
    sampleMean(cx, cy, patchR),
    sampleMean(cx - 0.06 * s, cy, 0),
    sampleMean(cx + 0.06 * s, cy, 0),
    sampleMean(cx, cy - 0.06 * s, 0),
    sampleMean(cx, cy + 0.06 * s, 0),
  ];
  const coreMean = corePts.reduce((a, b) => a + b, 0) / corePts.length;
  const coreMax = Math.max(...corePts);

  if (moatMean - coreMean < 30 || moatMin - coreMax < 12) {
    return null;
  }

  // 3. Outer square wall midpoints (±0.40s)
  const wallPts = [
    sampleMean(cx - 0.40 * s, cy, patchR),
    sampleMean(cx + 0.40 * s, cy, patchR),
    sampleMean(cx, cy - 0.40 * s, patchR),
    sampleMean(cx, cy + 0.40 * s, patchR),
  ];
  const wallsMax = Math.max(...wallPts);
  const wallsMean = wallPts.reduce((a, b) => a + b, 0) / wallPts.length;
  if (moatMean - wallsMax < 24) {
    return null;
  }

  // 4. Outer square corners (±0.39s, ±0.39s): radius = 0.5515*s (> 0.50*s)
  // For a SQUARE bullseye all 4 corners are solid dark ink; for ANY circle/bubble all 4 are white paper!
  const cornerPts = [
    sampleMean(cx - 0.39 * s, cy - 0.39 * s, patchR),
    sampleMean(cx + 0.39 * s, cy - 0.39 * s, patchR),
    sampleMean(cx + 0.39 * s, cy + 0.39 * s, patchR),
    sampleMean(cx - 0.39 * s, cy + 0.39 * s, patchR),
  ];
  const cornersMax = Math.max(...cornerPts);
  const cornersMean = cornerPts.reduce((a, b) => a + b, 0) / cornerPts.length;
  if (moatMean - cornersMax < 22) {
    return null;
  }

  const contrast =
    (moatMean - coreMean) * 0.35 +
    (moatMean - wallsMean) * 0.30 +
    (moatMean - cornersMean) * 0.35;
  return contrast / 180;
}

/**
 * Scans adaptive binary image for concentric nested bullseye squares (D-L-D-L-D)
 * horizontally, vertically, and verifies square-frame geometry on grayscale.
 */
function detectBullseyeMarkers(
  bin: Uint8Array,
  smoothGray: Uint8Array,
  w: number,
  h: number
): BullseyeCandidate[] {
  const rawHits: BullseyeCandidate[] = [];
  const stepY = Math.max(2, Math.floor(h / 520));
  const minMarkerSize = Math.max(12, Math.round(Math.min(w, h) * 0.017));
  const maxMarkerSize = Math.round(Math.min(w, h) * 0.14);

  // Run-length scan along horizontal lines
  for (let y = 6; y < h - 6; y += stepY) {
    const rowOffset = y * w;
    let x = 0;
    while (x < w) {
      if (bin[rowOffset + x] === 0) {
        x++;
        continue;
      }
      // Run 0: Dark left wall
      const x0 = x;
      while (x < w && bin[rowOffset + x] === 1) x++;
      const d1 = x - x0;
      if (d1 < 1) continue;

      // Run 1: Light inner left ring
      const x1 = x;
      while (x < w && bin[rowOffset + x] === 0) x++;
      const l1 = x - x1;
      if (l1 < 1 || x >= w) continue;

      // Run 2: Dark inner core
      const x2 = x;
      while (x < w && bin[rowOffset + x] === 1) x++;
      const d2 = x - x2;
      if (d2 < 2 || x >= w) continue;

      // Run 3: Light inner right ring
      const x3 = x;
      while (x < w && bin[rowOffset + x] === 0) x++;
      const l2 = x - x3;
      if (l2 < 1 || x >= w) continue;

      // Run 4: Dark right wall
      const x4 = x;
      while (x < w && bin[rowOffset + x] === 1) x++;
      const d3 = x - x4;
      if (d3 < 1) continue;

      const totalW = d1 + l1 + d2 + l2 + d3;
      if (totalW < minMarkerSize || totalW > maxMarkerSize) {
        x = x2;
        continue;
      }

      // Expected canonical proportion: [8, 7, 10, 7, 8] out of 40 = [0.20, 0.175, 0.25, 0.175, 0.20]
      const rD1 = d1 / totalW;
      const rL1 = l1 / totalW;
      const rD2 = d2 / totalW;
      const rL2 = l2 / totalW;
      const rD3 = d3 / totalW;

      const ratioValid =
        rD1 >= 0.09 &&
        rD1 <= 0.35 &&
        rD3 >= 0.09 &&
        rD3 <= 0.35 &&
        rL1 >= 0.07 &&
        rL1 <= 0.30 &&
        rL2 >= 0.07 &&
        rL2 <= 0.30 &&
        rD2 >= 0.13 &&
        rD2 <= 0.42 &&
        Math.abs(d1 - d3) <= Math.max(4, 0.65 * Math.max(d1, d3)) &&
        Math.abs(l1 - l2) <= Math.max(4, 0.65 * Math.max(l1, l2));

      if (ratioValid) {
        const cx = Math.round(x0 + totalW / 2);
        const vertCheck = verifyVerticalBullseye(bin, w, h, cx, y, totalW);
        if (vertCheck) {
          const avgSize = (totalW + vertCheck.height) * 0.5;
          const squareScore = scoreSquareBullseyeCandidate(
            smoothGray,
            w,
            h,
            cx,
            vertCheck.cy,
            avgSize
          );
          if (squareScore !== null) {
            const symmetryErr =
              Math.abs(d1 - d3) / totalW +
              Math.abs(l1 - l2) / totalW +
              Math.abs(totalW - vertCheck.height) / avgSize;
            rawHits.push({
              x: cx,
              y: vertCheck.cy,
              size: avgSize,
              score: Math.max(0.2, 1 - symmetryErr) + squareScore * 1.6,
            });
          }
        }
      }
      x = x2;
    }
  }

  // Cluster nearby detections
  const clusters: Array<{
    sumX: number;
    sumY: number;
    sumSize: number;
    sumScore: number;
    count: number;
    lastX: number;
    lastY: number;
    lastSize: number;
  }> = [];

  for (const hit of rawHits) {
    let matched = false;
    for (const cl of clusters) {
      const distVal = Math.hypot(hit.x - cl.sumX / cl.count, hit.y - cl.sumY / cl.count);
      if (distVal < Math.max(14, cl.lastSize * 0.65)) {
        cl.sumX += hit.x * hit.score;
        cl.sumY += hit.y * hit.score;
        cl.sumSize += hit.size * hit.score;
        cl.sumScore += hit.score;
        cl.count += 1;
        cl.lastX = hit.x;
        cl.lastY = hit.y;
        cl.lastSize = hit.size;
        matched = true;
        break;
      }
    }
    if (!matched) {
      clusters.push({
        sumX: hit.x * hit.score,
        sumY: hit.y * hit.score,
        sumSize: hit.size * hit.score,
        sumScore: hit.score,
        count: 1,
        lastX: hit.x,
        lastY: hit.y,
        lastSize: hit.size,
      });
    }
  }

  return clusters
    .filter((c) => c.count >= 2 || c.sumScore > 1.2)
    .map((c) => ({
      x: c.sumX / c.sumScore,
      y: c.sumY / c.sumScore,
      size: c.sumSize / c.sumScore,
      score: c.sumScore / Math.max(1, c.count) + Math.min(3, c.count * 0.35),
    }))
    .sort((a, b) => b.score - a.score);
}

function verifyVerticalBullseye(
  bin: Uint8Array,
  w: number,
  h: number,
  cx: number,
  y: number,
  expectedW: number
): { cy: number; height: number } | null {
  if (cx < 2 || cx >= w - 2) return null;
  if (bin[y * w + cx] === 0) return null;

  // Expand up and down from center dark core (cx, y)
  let topCore = y;
  while (topCore > 0 && bin[(topCore - 1) * w + cx] === 1 && y - topCore < expectedW) topCore--;
  let botCore = y;
  while (botCore < h - 1 && bin[(botCore + 1) * w + cx] === 1 && botCore - y < expectedW) botCore++;
  const coreH = botCore - topCore + 1;
  if (coreH < 2 || coreH > expectedW * 0.52) return null;

  // White inner gap up
  let topWhite = topCore - 1;
  while (topWhite > 0 && bin[topWhite * w + cx] === 0 && topCore - topWhite < expectedW * 0.45) {
    topWhite--;
  }
  const l1 = topCore - 1 - topWhite;
  if (l1 < 1) return null;

  // Top dark border
  let topBorder = topWhite;
  while (topBorder > 0 && bin[topBorder * w + cx] === 1 && topWhite - topBorder < expectedW * 0.45) {
    topBorder--;
  }
  const d1 = topWhite - topBorder;
  if (d1 < 1) return null;

  // White inner gap down
  let botWhite = botCore + 1;
  while (botWhite < h - 1 && bin[botWhite * w + cx] === 0 && botWhite - botCore < expectedW * 0.45) {
    botWhite++;
  }
  const l2 = botWhite - (botCore + 1);
  if (l2 < 1) return null;

  // Bottom dark border
  let botBorder = botWhite;
  while (botBorder < h - 1 && bin[botBorder * w + cx] === 1 && botBorder - botWhite < expectedW * 0.45) {
    botBorder++;
  }
  const d3 = botBorder - botWhite;
  if (d3 < 1) return null;

  const totalH = d1 + l1 + coreH + l2 + d3;
  const aspect = totalH / expectedW;
  if (aspect < 0.62 || aspect > 1.62) return null;

  const cy = (topBorder + 1 + botBorder - 1) * 0.5;
  return { cy, height: totalH };
}

function refineBullseyeCenter(
  smoothGray: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  size: number
): BullseyeCandidate {
  // Estimate local white moat reference around 0.21 * size so thresholding never gets biased by desk edges
  const moatR = size * 0.21;
  const moatSamples = [
    smoothGray[Math.max(0, Math.min(h - 1, Math.round(cy))) * w + Math.max(0, Math.min(w - 1, Math.round(cx - moatR)))],
    smoothGray[Math.max(0, Math.min(h - 1, Math.round(cy))) * w + Math.max(0, Math.min(w - 1, Math.round(cx + moatR)))],
    smoothGray[Math.max(0, Math.min(h - 1, Math.round(cy - moatR))) * w + Math.max(0, Math.min(w - 1, Math.round(cx)))],
    smoothGray[Math.max(0, Math.min(h - 1, Math.round(cy + moatR))) * w + Math.max(0, Math.min(w - 1, Math.round(cx)))],
  ];
  const moatMean = moatSamples.reduce((a, b) => a + b, 0) / 4;

  // Refine sub-pixel center by dark-weighted centroid of the inner core (within 0.18 * size, well inside the 0.30*size moat)
  const r = Math.max(2, Math.round(size * 0.17));
  const x0 = Math.max(0, Math.round(cx) - r);
  const x1 = Math.min(w - 1, Math.round(cx) + r);
  const y0 = Math.max(0, Math.round(cy) - r);
  const y1 = Math.min(h - 1, Math.round(cy) + r);

  let sx = 0;
  let sy = 0;
  let sumW = 0;
  for (let yy = y0; yy <= y1; yy++) {
    const row = yy * w;
    for (let xx = x0; xx <= x1; xx++) {
      const diff = moatMean - smoothGray[row + xx];
      if (diff > 28) {
        sx += xx * diff;
        sy += yy * diff;
        sumW += diff;
      }
    }
  }
  if (sumW > 0) {
    return { x: sx / sumW, y: sy / sumW, size, score: 1 };
  }
  return { x: cx, y: cy, size, score: 1 };
}

function selectBestSheetQuad(
  candidates: BullseyeCandidate[],
  imgW: number,
  imgH: number
): BullseyeCandidate[] | null {
  if (candidates.length < 4) return null;

  // Ensure candidates from all 4 image quadrants are included even if one region has noisy high counts
  const midX = imgW * 0.5;
  const midY = imgH * 0.5;
  const poolSet = new Set<BullseyeCandidate>();
  for (const c of candidates.slice(0, 8)) poolSet.add(c);
  const qPickers = [
    candidates.filter((c) => c.x <= midX && c.y <= midY).slice(0, 3),
    candidates.filter((c) => c.x >= midX && c.y <= midY).slice(0, 3),
    candidates.filter((c) => c.x >= midX && c.y >= midY).slice(0, 3),
    candidates.filter((c) => c.x <= midX && c.y >= midY).slice(0, 3),
  ];
  for (const list of qPickers) {
    for (const c of list) poolSet.add(c);
  }
  const top = Array.from(poolSet).slice(0, 20);
  const minArea = imgW * imgH * 0.04;

  let bestScore = -1;
  let bestQuad: BullseyeCandidate[] | null = null;

  for (let i = 0; i < top.length; i++) {
    for (let j = i + 1; j < top.length; j++) {
      for (let k = j + 1; k < top.length; k++) {
        for (let l = k + 1; l < top.length; l++) {
          const pts = [top[i], top[j], top[k], top[l]];
          const sizes = pts.map((p) => p.size);
          const minS = Math.min(...sizes);
          const maxS = Math.max(...sizes);
          if (maxS / Math.max(1, minS) > 2.3) continue;

          const ordered = sortClockwise(pts);
          if (!isConvexQuad(ordered)) continue;

          const area = quadArea(ordered);
          if (area < minArea) continue;

          const e01 = dist(ordered[0], ordered[1]);
          const e12 = dist(ordered[1], ordered[2]);
          const e23 = dist(ordered[2], ordered[3]);
          const e30 = dist(ordered[3], ordered[0]);

          const pair1 = (e01 + e23) * 0.5;
          const pair2 = (e12 + e30) * 0.5;
          const shortSide = Math.min(pair1, pair2);
          const longSide = Math.max(pair1, pair2);
          if (shortSide < 40) continue;

          // Canonical bullseye outerSize = 40 vs shortSpan = 924 -> ratio = 0.0433
          const avgMarkerSize = sizes.reduce((a, b) => a + b, 0) / 4;
          const sizeRatio = avgMarkerSize / shortSide;
          if (sizeRatio < 0.022 || sizeRatio > 0.095) continue;

          const aspect = longSide / shortSide;
          // Canonical fiducial box is (962-38)=924 by (1376-38)=1338 -> ratio 1.448
          if (aspect < 1.08 || aspect > 1.92) continue;

          const oppRatio1 = Math.max(e01, e23) / Math.max(1, Math.min(e01, e23));
          const oppRatio2 = Math.max(e12, e30) / Math.max(1, Math.min(e12, e30));
          if (oppRatio1 > 1.75 || oppRatio2 > 1.75) continue;

          const aspectPenalty = Math.abs(aspect - 1.448);
          const sizeRatioPenalty = Math.abs(sizeRatio - 0.0433) * 18;
          const markerBonus = pts.reduce((s, p) => s + p.score, 0);
          const totalScore =
            (area / (imgW * imgH)) * 12 + markerBonus * 0.45 - aspectPenalty * 2.2 - sizeRatioPenalty;

          if (totalScore > bestScore) {
            bestScore = totalScore;
            bestQuad = ordered;
          }
        }
      }
    }
  }

  return bestQuad;
}

function sortClockwise(pts: BullseyeCandidate[]): BullseyeCandidate[] {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  return [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
}

function isConvexQuad(pts: Point2D[]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % 4];
    const p2 = pts[(i + 2) % 4];
    const cross = (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x);
    if (Math.abs(cross) < 1e-3) return false;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }
  return true;
}

function quadArea(pts: Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % 4];
    sum += p1.x * p2.y - p2.x * p1.y;
  }
  return Math.abs(sum) * 0.5;
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Determines exact correspondence [TL, TR, BR, BL] by checking short/long edge ratio
 * and testing the asymmetric Top-Left Orientation Anchor Bar.
 */
function resolveSheetOrientationAndHomography(
  gray: Uint8Array,
  imgW: number,
  imgH: number,
  clockwiseQuad: BullseyeCandidate[],
  geometry: OMRSheetGeometry
): {
  orderedCorners: Array<{ x: number; y: number }>;
  orientation: '0' | '90' | '180' | '270';
  invH: number[];
  skewRatio: number;
} | null {
  const canonicalDst = [
    geometry.fiducials.tl,
    geometry.fiducials.tr,
    geometry.fiducials.br,
    geometry.fiducials.bl,
  ];

  // Test all 4 cyclic shifts of clockwiseQuad (pruning invalid portrait aspect shifts when clear)
  const e01 = dist(clockwiseQuad[0], clockwiseQuad[1]);
  const e12 = dist(clockwiseQuad[1], clockwiseQuad[2]);
  const e23 = dist(clockwiseQuad[2], clockwiseQuad[3]);
  const e30 = dist(clockwiseQuad[3], clockwiseQuad[0]);

  const pair02 = (e01 + e23) * 0.5;
  const pair13 = (e12 + e30) * 0.5;

  const candidateShifts =
    Math.abs(pair02 - pair13) / Math.max(pair02, pair13) > 0.14
      ? pair02 < pair13
        ? [0, 2]
        : [1, 3]
      : [0, 1, 2, 3];

  let bestContrast = -999;
  let bestResult: {
    orderedCorners: Array<{ x: number; y: number }>;
    orientation: '0' | '90' | '180' | '270';
    invH: number[];
    skewRatio: number;
  } | null = null;

  for (const shift of candidateShifts) {
    const candidateCorners = [
      clockwiseQuad[shift % 4],
      clockwiseQuad[(shift + 1) % 4],
      clockwiseQuad[(shift + 2) % 4],
      clockwiseQuad[(shift + 3) % 4],
    ];

    // Homography mapping canonical (u,v) -> image (x,y)
    const invH = computeHomography(canonicalDst, candidateCorners);
    if (!invH) continue;

    // Sample Orientation Bar vs Opposite Blank Control Rect
    const barMean = sampleCanonicalRectMean(
      gray,
      imgW,
      imgH,
      invH,
      geometry.orientationBar.x + 6,
      geometry.orientationBar.y + 3,
      geometry.orientationBar.w - 12,
      geometry.orientationBar.h - 6
    );
    const blankMean = sampleCanonicalRectMean(
      gray,
      imgW,
      imgH,
      invH,
      geometry.orientationBar.oppositeBlankRect.x + 6,
      geometry.orientationBar.oppositeBlankRect.y + 3,
      geometry.orientationBar.oppositeBlankRect.w - 12,
      geometry.orientationBar.oppositeBlankRect.h - 6
    );

    // Top-left Orientation Bar is dark (low luma), opposite blank is white (high luma)
    const barContrast = blankMean - barMean;

    // Secondary orientation guard: SBD/Mã đề title banner at top-right vs opposite bottom-left blank area
    const codeBannerMean = sampleCanonicalRectMean(
      gray,
      imgW,
      imgH,
      invH,
      geometry.examCodeSection.boxX + 8,
      geometry.examCodeSection.boxY + 4,
      geometry.examCodeSection.boxW - 16,
      14
    );
    const oppBottomLeftMean = sampleCanonicalRectMean(
      gray,
      imgW,
      imgH,
      invH,
      Math.max(74, geometry.headerBox.x + 4),
      OMR_CANVAS_H - geometry.examCodeSection.boxY - 18,
      geometry.examCodeSection.boxW - 16,
      14
    );
    const bannerContrast = (oppBottomLeftMean - codeBannerMean) * 0.25;

    const topEdge = dist(candidateCorners[0], candidateCorners[1]);
    const rightEdge = dist(candidateCorners[1], candidateCorners[2]);
    const botEdge = dist(candidateCorners[2], candidateCorners[3]);
    const leftEdge = dist(candidateCorners[3], candidateCorners[0]);

    const aspect = ((leftEdge + rightEdge) * 0.5) / Math.max(1, (topEdge + botEdge) * 0.5);
    const aspectBonus = aspect >= 1.1 && aspect <= 1.85 ? 25 : -100;
    const totalScore = barContrast + bannerContrast + aspectBonus;

    if (totalScore > bestContrast) {
      bestContrast = totalScore;
      const d1 = dist(candidateCorners[0], candidateCorners[2]);
      const d2 = dist(candidateCorners[1], candidateCorners[3]);
      const diagSkew = Math.abs(d1 - d2) / Math.max(1, Math.max(d1, d2));
      const edgeSkew = Math.max(
        Math.abs(topEdge - botEdge) / Math.max(1, Math.max(topEdge, botEdge)),
        Math.abs(leftEdge - rightEdge) / Math.max(1, Math.max(leftEdge, rightEdge))
      );
      const skewRatio = Math.max(diagSkew, edgeSkew);

      const dxTop = candidateCorners[1].x - candidateCorners[0].x;
      const dyTop = candidateCorners[1].y - candidateCorners[0].y;
      const deg = (Math.atan2(dyTop, dxTop) * 180) / Math.PI;
      let detectedOrientation: '0' | '90' | '180' | '270' = '0';
      if (deg >= -45 && deg < 45) detectedOrientation = '0';
      else if (deg >= 45 && deg < 135) detectedOrientation = '90';
      else if (deg >= -135 && deg < -45) detectedOrientation = '270';
      else detectedOrientation = '180';

      bestResult = {
        orderedCorners: candidateCorners.map((c) => ({ x: c.x, y: c.y })),
        orientation: detectedOrientation,
        invH,
        skewRatio,
      };
    }
  }

  return bestResult;
}

/**
 * Solves 8x8 linear system for planar 3x3 perspective homography H mapping src[i] -> dst[i].
 */
export function computeHomography(src: Point2D[], dst: Point2D[]): number[] | null {
  const A: number[][] = [];
  const B: number[] = [];

  for (let i = 0; i < 4; i++) {
    const sx = src[i].x;
    const sy = src[i].y;
    const dx = dst[i].x;
    const dy = dst[i].y;

    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    B.push(dx);
    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    B.push(dy);
  }

  const h = solveLinearSystem8x8(A, B);
  if (!h) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

function solveLinearSystem8x8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, idx) => [...row, b[idx]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > maxVal) {
        maxVal = Math.abs(M[r][col]);
        pivotRow = r;
      }
    }
    if (maxVal < 1e-10) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / pivot;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n];
    for (let j = i + 1; j < n; j++) {
      sum -= M[i][j] * x[j];
    }
    x[i] = sum / M[i][i];
  }
  return x;
}

function sampleCanonicalRectMean(
  gray: Uint8Array,
  imgW: number,
  imgH: number,
  invH: number[],
  rx: number,
  ry: number,
  rw: number,
  rh: number
): number {
  let sum = 0;
  let cnt = 0;
  const stepsX = 6;
  const stepsY = 3;
  for (let iy = 0; iy < stepsY; iy++) {
    const v = ry + ((iy + 0.5) / stepsY) * rh;
    for (let ix = 0; ix < stepsX; ix++) {
      const u = rx + ((ix + 0.5) / stepsX) * rw;
      const denom = invH[6] * u + invH[7] * v + invH[8];
      if (Math.abs(denom) < 1e-6) continue;
      const x = (invH[0] * u + invH[1] * v + invH[2]) / denom;
      const y = (invH[3] * u + invH[4] * v + invH[5]) / denom;
      if (x >= 0 && x < imgW - 1 && y >= 0 && y < imgH - 1) {
        sum += bilinearGray(gray, imgW, x, y);
        cnt++;
      }
    }
  }
  return cnt > 0 ? sum / cnt : 128;
}

function bilinearGray(gray: Uint8Array, w: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const row0 = y0 * w;
  const row1 = row0 + w;
  const v00 = gray[row0 + x0];
  const v10 = gray[row0 + x0 + 1];
  const v01 = gray[row1 + x0];
  const v11 = gray[row1 + x0 + 1];
  const top = v00 + (v10 - v00) * fx;
  const bot = v01 + (v11 - v01) * fx;
  return top + (bot - top) * fy;
}

function warpGrayscaleCanonical(
  gray: Uint8Array,
  srcW: number,
  srcH: number,
  invH: number[],
  dstW: number,
  dstH: number
): Uint8Array {
  const out = new Uint8Array(dstW * dstH);
  const h0 = invH[0],
    h1 = invH[1],
    h2 = invH[2];
  const h3 = invH[3],
    h4 = invH[4],
    h5 = invH[5];
  const h6 = invH[6],
    h7 = invH[7],
    h8 = invH[8];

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
        out[rowOff + u] = 240;
      }
      numX += h0;
      numY += h3;
      den += h6;
    }
  }
  return out;
}

function measureCanonicalBlackRef(warped: Uint8Array, geometry: OMRSheetGeometry): number {
  const pts = [
    geometry.fiducials.tl,
    geometry.fiducials.tr,
    geometry.fiducials.br,
    geometry.fiducials.bl,
  ];
  const samples: number[] = [];
  for (const pt of pts) {
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const xx = Math.round(pt.x + dx);
        const yy = Math.round(pt.y + dy);
        if (xx >= 0 && xx < OMR_CANVAS_W && yy >= 0 && yy < OMR_CANVAS_H) {
          samples.push(warped[yy * OMR_CANVAS_W + xx]);
        }
      }
    }
  }
  if (samples.length === 0) return 25;
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length * 0.25)];
}

/**
 * Auto-detects printed sheet layout (v1 vs v2, and Part I columns 2/4/5) against the warped image
 * using the dark SBD/Mã đề title banners and actual printed Part I bubble ring outlines.
 */
function resolveBestSheetGeometry(
  warped: Uint8Array,
  config: Pick<
    OMRTemplateConfig,
    'sbdDigits' | 'examCodeDigits' | 'part1Count' | 'part2Count' | 'includePart3Essay'
  > & Partial<Pick<OMRTemplateConfig, 'schemaVersion' | 'part3ShortCount' | 'sheetLayout'>>,
  requestedGeom: OMRSheetGeometry
): { geometry: OMRSheetGeometry; detectedPart1Cols: 2 | 4 | 5 } {
  const candidates: Array<{
    geom: OMRSheetGeometry;
    cols: 2 | 4 | 5;
    isRequested: boolean;
  }> = [];

  const reqCols: 2 | 4 | 5 =
    requestedGeom.part1Section.columnBoxes.length === 5
      ? 5
      : requestedGeom.part1Section.columnBoxes.length === 2
      ? 2
      : 4;
  candidates.push({ geom: requestedGeom, cols: reqCols, isRequested: true });

  const p3ShortCount = config.part3ShortCount || 0;
  const p1Count = config.part1Count || 0;
  const reqSchema = requestedGeom.metaFlags.schemaVersion;

  if (p3ShortCount === 0) {
    const altSchema: 1 | 2 = reqSchema === 2 ? 1 : 2;
    candidates.push({
      geom: generateOMRSheetGeometry({ ...config, schemaVersion: altSchema }),
      cols: reqCols,
      isRequested: false,
    });
  }

  if (p1Count > 0 && p1Count <= 30) {
    const altCols: 2 | 4 = reqCols === 2 ? 4 : 2;
    candidates.push({
      geom: generateOMRSheetGeometry({
        ...config,
        schemaVersion: 2,
        sheetLayout: { ...(config.sheetLayout || {}), part1Cols: altCols },
      }),
      cols: altCols,
      isRequested: false,
    });
    if (p3ShortCount === 0 && altCols === 4) {
      candidates.push({
        geom: generateOMRSheetGeometry({
          ...config,
          schemaVersion: 1,
          sheetLayout: { ...(config.sheetLayout || {}), part1Cols: 4 },
        }),
        cols: 4,
        isRequested: false,
      });
    }
  } else if (p1Count > 30 && p1Count <= 40) {
    const altCols: 4 | 5 = reqCols === 5 ? 4 : 5;
    candidates.push({
      geom: generateOMRSheetGeometry({
        ...config,
        sheetLayout: { ...(config.sheetLayout || {}), part1Cols: altCols },
      }),
      cols: altCols,
      isRequested: false,
    });
  }

  if (candidates.length === 1) {
    return { geometry: requestedGeom, detectedPart1Cols: reqCols };
  }

  let bestScore = -1e9;
  let best = candidates[0];

  for (const cand of candidates) {
    const s = scoreGeometryAlignment(warped, cand.geom) + (cand.isRequested ? 3.5 : 0);
    if (s > bestScore) {
      bestScore = s;
      best = cand;
    }
  }

  return { geometry: best.geom, detectedPart1Cols: best.cols };
}

function scoreGeometryAlignment(warped: Uint8Array, geom: OMRSheetGeometry): number {
  let score = 0;

  // 1. SBD & Mã đề dark title banner contrast vs empty paper strip right above/below header
  const sampleBanner = (bx: number, by: number, bw: number) => {
    let darkSum = 0;
    let cnt = 0;
    const y0 = Math.round(by + 5);
    const y1 = Math.round(by + 16);
    for (let y = y0; y <= y1; y += 3) {
      const row = y * OMR_CANVAS_W;
      for (let x = Math.round(bx + 12); x <= Math.round(bx + bw - 12); x += 8) {
        if (x >= 0 && x < OMR_CANVAS_W && y >= 0 && y < OMR_CANVAS_H) {
          darkSum += warped[row + x];
          cnt++;
        }
      }
    }
    return cnt > 0 ? 255 - darkSum / cnt : 0;
  };

  score += sampleBanner(geom.sbdSection.boxX, geom.sbdSection.boxY, geom.sbdSection.boxW) * 0.12;
  score += sampleBanner(geom.examCodeSection.boxX, geom.examCodeSection.boxY, geom.examCodeSection.boxW) * 0.12;

  // 2. Ring outline alignment across SBD (top+bottom rows across first & last cols) + Mã đề + Part I samples
  const sampleBubbles: BubbleSpec<string>[] = [];
  if (geom.sbdSection.columns.length > 0) {
    const cFirst = geom.sbdSection.columns[0];
    const cLast = geom.sbdSection.columns[geom.sbdSection.columns.length - 1];
    sampleBubbles.push(...cFirst.bubbles.filter((_, idx) => idx % 2 === 0));
    if (cLast !== cFirst) {
      sampleBubbles.push(...cLast.bubbles.filter((_, idx) => idx % 2 === 1));
    }
  }
  if (geom.examCodeSection.columns.length > 0) {
    sampleBubbles.push(...geom.examCodeSection.columns[0].bubbles.filter((_, idx) => idx % 3 === 0));
  }
  const step = Math.max(1, Math.floor(geom.part1Section.rows.length / 8));
  for (let i = 0; i < geom.part1Section.rows.length; i += step) {
    sampleBubbles.push(...geom.part1Section.rows[i].bubbles);
  }
  if (sampleBubbles.length > 0) {
    const shift = findLocalRingShift(warped, sampleBubbles, 3.5);
    score += evaluateRingContrast(warped, sampleBubbles, shift.dx, shift.dy);
  }

  return score;
}

const RING_COS = [1, 0.7071, 0, -0.7071, -1, -0.7071, 0, 0.7071];
const RING_SIN = [0, 0.7071, 1, 0.7071, 0, -0.7071, -1, -0.7071];

// Rotationally symmetric 25-point normalized disk offsets (invariant to fractional subpixel coordinates)
const BUBBLE_CORE_OFFSETS: ReadonlyArray<readonly [number, number]> = (() => {
  const pts: Array<[number, number]> = [[0, 0]];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    pts.push([0.38 * Math.cos(a), 0.38 * Math.sin(a)]);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    pts.push([0.66 * Math.cos(a), 0.66 * Math.sin(a)]);
  }
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5;
    pts.push([0.92 * Math.cos(a), 0.92 * Math.sin(a)]);
  }
  return pts;
})();

function evaluateRingContrast(
  warped: Uint8Array,
  bubbles: BubbleSpec<string>[],
  dx: number,
  dy: number
): number {
  if (bubbles.length === 0) return 0;
  const maxCheck = Math.min(bubbles.length, 32);
  const stride = Math.max(1, Math.floor(bubbles.length / maxCheck));

  let ringSum = 0;
  let outSum = 0;
  let cnt = 0;

  for (let i = 0; i < bubbles.length; i += stride) {
    const b = bubbles[i];
    const cx = b.cx + dx;
    const cy = b.cy + dy;
    const rOn = b.r;
    const rOut = Math.min(b.r + 2.5, b.r * 1.38);

    for (let k = 0; k < 8; k++) {
      const rx = Math.round(cx + RING_COS[k] * rOn);
      const ry = Math.round(cy + RING_SIN[k] * rOn);
      const ox = Math.round(cx + RING_COS[k] * rOut);
      const oy = Math.round(cy + RING_SIN[k] * rOut);
      if (
        rx >= 1 && rx < OMR_CANVAS_W - 1 && ry >= 1 && ry < OMR_CANVAS_H - 1 &&
        ox >= 1 && ox < OMR_CANVAS_W - 1 && oy >= 1 && oy < OMR_CANVAS_H - 1
      ) {
        // Take local min around stroke pixel (handles 1px sub-pixel anti-aliasing cleanly)
        const pCenter = warped[ry * OMR_CANVAS_W + rx];
        const pIn = warped[Math.round(cy + RING_SIN[k] * (rOn - 0.8)) * OMR_CANVAS_W + Math.round(cx + RING_COS[k] * (rOn - 0.8))];
        ringSum += Math.min(pCenter, pIn);
        outSum += warped[oy * OMR_CANVAS_W + ox];
        cnt++;
      }
    }
  }

  return cnt > 0 ? (outSum - ringSum) / cnt : 0;
}

function findLocalRingShift(
  warped: Uint8Array,
  bubbles: BubbleSpec<string>[],
  maxShift = 4,
  penaltyWeight = 0.35
): { dx: number; dy: number } {
  if (bubbles.length === 0) return { dx: 0, dy: 0 };

  let bestDx = 0;
  let bestDy = 0;
  let bestScore = evaluateRingContrast(warped, bubbles, 0, 0);

  // Coarse 2px grid
  const bound = Math.round(maxShift);
  for (let dy = -bound; dy <= bound; dy += 2) {
    for (let dx = -bound; dx <= bound; dx += 2) {
      if (dx === 0 && dy === 0) continue;
      const sc = evaluateRingContrast(warped, bubbles, dx, dy) - penaltyWeight * (dx * dx + dy * dy);
      if (sc > bestScore) {
        bestScore = sc;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }

  // Fine 1px refinement around best coarse shift
  const cDx = bestDx;
  const cDy = bestDy;
  for (let dy = cDy - 1; dy <= cDy + 1; dy += 1) {
    for (let dx = cDx - 1; dx <= cDx + 1; dx += 1) {
      if (Math.abs(dx) > maxShift || Math.abs(dy) > maxShift) continue;
      const sc = evaluateRingContrast(warped, bubbles, dx, dy) - penaltyWeight * (dx * dx + dy * dy);
      if (sc > bestScore) {
        bestScore = sc;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }

  return { dx: bestDx, dy: bestDy };
}

function findLocalAxisNudge(
  warped: Uint8Array,
  bubbles: BubbleSpec<string>[],
  axis: 'x' | 'y',
  maxNudge = 1.5,
  penaltyWeight = 0.8
): number {
  if (bubbles.length === 0) return 0;
  let bestOffset = 0;
  let bestScore = evaluateRingContrast(warped, bubbles, 0, 0);
  const step = maxNudge >= 2 ? 0.5 : 0.75;
  for (let d = -maxNudge; d <= maxNudge + 1e-6; d += step) {
    if (Math.abs(d) < 0.1) continue;
    const dx = axis === 'x' ? d : 0;
    const dy = axis === 'y' ? d : 0;
    const sc = evaluateRingContrast(warped, bubbles, dx, dy) - penaltyWeight * d * d;
    if (sc > bestScore) {
      bestScore = sc;
      bestOffset = d;
    }
  }
  return bestOffset;
}

/**
 * Anchors a vertical digit grid (SBD / Mã đề) to its printed dark top title bar & vertical edges
 * first, then refines with wide ring-contrast search + per-column X/Y micro-nudges.
 * Eliminates row-offset errors caused by A4 print scaling, slight curl, or filled-bubble skew.
 */
function findDigitGridBoxShift(
  warped: Uint8Array,
  section: { boxX: number; boxY: number; boxW: number; boxH: number }
): { dx: number; dy: number } {
  const bx = section.boxX;
  const by = section.boxY;
  const bw = section.boxW;

  // 1. Detect top edge of the dark title banner (y ≈ boxY) by vertical brightness drop
  let bestYOffset = 0;
  let bestYGrad = 0;
  const sampleXs: number[] = [];
  for (let x = Math.round(bx + 18); x <= Math.round(bx + bw - 18); x += 8) {
    if (x >= 2 && x < OMR_CANVAS_W - 2) sampleXs.push(x);
  }
  if (sampleXs.length >= 4) {
    for (let dy = -12; dy <= 12; dy++) {
      const yAbove = Math.round(by + dy - 3);
      const yInside = Math.round(by + dy + 5);
      if (yAbove < 2 || yInside >= OMR_CANVAS_H - 2) continue;
      let diffSum = 0;
      for (const x of sampleXs) {
        diffSum += warped[yAbove * OMR_CANVAS_W + x] - warped[yInside * OMR_CANVAS_W + x];
      }
      const avgGrad = diffSum / sampleXs.length;
      const pen = Math.abs(dy) * 1.2;
      if (avgGrad - pen > bestYGrad) {
        bestYGrad = avgGrad - pen;
        bestYOffset = dy;
      }
    }
  }
  const dyBox = bestYGrad >= 28 ? bestYOffset : 0;

  // 2. Detect left & right vertical edges of the dark title banner (y ≈ boxY + 6..16)
  let bestXOffset = 0;
  let bestXGrad = 0;
  const bandYs = [Math.round(by + dyBox + 6), Math.round(by + dyBox + 11), Math.round(by + dyBox + 16)].filter(
    (y) => y >= 2 && y < OMR_CANVAS_H - 2
  );
  if (bandYs.length > 0) {
    for (let dx = -12; dx <= 12; dx++) {
      const lxOut = Math.round(bx + dx - 3);
      const lxIn = Math.round(bx + dx + 3);
      const rxIn = Math.round(bx + bw + dx - 3);
      const rxOut = Math.round(bx + bw + dx + 3);
      if (lxOut < 2 || rxOut >= OMR_CANVAS_W - 2) continue;
      let diffSum = 0;
      for (const y of bandYs) {
        const row = y * OMR_CANVAS_W;
        const leftEdge = warped[row + lxOut] - warped[row + lxIn];
        const rightEdge = warped[row + rxOut] - warped[row + rxIn];
        diffSum += (leftEdge + rightEdge) * 0.5;
      }
      const avgGrad = diffSum / bandYs.length;
      const pen = Math.abs(dx) * 1.2;
      if (avgGrad - pen > bestXGrad) {
        bestXGrad = avgGrad - pen;
        bestXOffset = dx;
      }
    }
  }
  const dxBox = bestXGrad >= 28 ? bestXOffset : 0;

  return { dx: dxBox, dy: dyBox };
}

/**
 * Measures vertical pitch scale (ratio) inside a digit grid by testing small uniform vertical stretch
 * around row 0..9 against bubble ring outlines. Handles printer "Fit to printable area" scaling!
 */
function findBestVerticalPitchScale(
  warped: Uint8Array,
  columns: Array<{ bubbles: BubbleSpec<string>[] }>,
  baseDx: number,
  baseDy: number
): number {
  if (columns.length === 0 || columns[0].bubbles.length < 10) return 1;
  const anchorY = columns[0].bubbles[0].cy + baseDy;
  const evalAtScale = (scaleY: number): number => {
    const testBubbles: BubbleSpec<string>[] = [];
    for (const col of columns) {
      for (let i = 0; i < col.bubbles.length; i += 2) {
        const b = col.bubbles[i];
        testBubbles.push({
          ...b,
          cx: b.cx + baseDx,
          cy: anchorY + (b.cy + baseDy - anchorY) * scaleY,
        });
      }
    }
    return evaluateRingContrast(warped, testBubbles, 0, 0) - 220 * (scaleY - 1) * (scaleY - 1);
  };

  let bestScale = 1;
  let bestScore = evalAtScale(1);
  for (let s = 0.94; s <= 1.061; s += 0.015) {
    if (Math.abs(s - 1) < 0.005) continue;
    const sc = evalAtScale(s);
    if (sc > bestScore) {
      bestScore = sc;
      bestScale = s;
    }
  }
  return bestScale;
}

function readVerticalDigitGrid(
  warped: Uint8Array,
  section: {
    boxX: number;
    boxY: number;
    boxW: number;
    boxH: number;
    columns: Array<{ colIndex: number; boxX: number; boxY: number; bubbles: BubbleSpec<string>[] }>;
  },
  blackRef: number
): OMRRowReading<string>[] {
  if (section.columns.length === 0) return [];

  // Step A: Lock onto dark title header box border
  const boxShift = findDigitGridBoxShift(warped, section);
  const allBubblesBoxShifted = section.columns.flatMap((c) =>
    applyShiftToBubbles(c.bubbles, boxShift.dx, boxShift.dy)
  );

  // Step B: Wide ring-contrast refinement around box-locked position (gentle penalty so 3-7px curl snaps cleanly)
  const ringShift = findLocalRingShift(warped, allBubblesBoxShifted, 7, 0.08);
  const baseDx = boxShift.dx + ringShift.dx;
  const baseDy = boxShift.dy + ringShift.dy;

  // Step C: Auto-compensate minor vertical print scaling ("Fit to page" / A4 shrink)
  const scaleY = findBestVerticalPitchScale(warped, section.columns, baseDx, baseDy);
  const anchorY = section.columns[0].bubbles[0].cy + baseDy;

  // Step D: Per-column independent X & Y fine alignment + ring-safe sampling
  return section.columns.map((col) => {
    const preAligned = col.bubbles.map((b) => ({
      ...b,
      cx: b.cx + baseDx,
      cy: anchorY + (b.cy + baseDy - anchorY) * scaleY,
    }));
    const colFineX = findLocalAxisNudge(warped, preAligned, 'x', 2.5, 0.25);
    const shiftedX = applyShiftToBubbles(preAligned, colFineX, 0);
    const colFineY = findLocalAxisNudge(warped, shiftedX, 'y', 2.0, 0.30);
    const finalBubbles = applyShiftToBubbles(shiftedX, 0, colFineY);

    return sampleAndClassifyGroup(warped, finalBubbles, blackRef, {
      kind: 'vertical_column',
    });
  });
}

function applyShiftToBubbles<T extends string>(
  bubbles: BubbleSpec<T>[],
  dx: number,
  dy: number
): BubbleSpec<T>[] {
  if (dx === 0 && dy === 0) return bubbles;
  return bubbles.map((b) => ({
    ...b,
    cx: b.cx + dx,
    cy: b.cy + dy,
  }));
}

/**
 * Samples local white paper baseline around the bubble group (eliminating shadow bias),
 * measures mean, median (immune to thin printed interior letters A/B/C/D/0..9/Đ/S),
 * and dark-pixel ratio inside each bubble's core (r * 0.62, strictly inside border stroke),
 * then classifies into: selected / blank / multiple / ambiguous using both absolute & relative signals.
 */
function sampleAndClassifyGroup<T extends string>(
  warped: Uint8Array,
  bubbles: BubbleSpec<T>[],
  blackRef: number,
  _opts: { kind: 'horizontal_row' | 'vertical_column' }
): OMRRowReading<T> {
  if (bubbles.length === 0) {
    return {
      state: 'blank',
      value: null,
      candidates: [],
      confidence: 0,
      bubbles: [],
    };
  }

  // 1. Estimate local white paper baseline from surrounding bright pixels (avoiding printed lines/bubbles)
  const xs = bubbles.map((b) => b.cx);
  const ys = bubbles.map((b) => b.cy);
  const r = bubbles[0].r;
  const minX = Math.max(4, Math.floor(Math.min(...xs) - r * 2.0));
  const maxX = Math.min(OMR_CANVAS_W - 5, Math.ceil(Math.max(...xs) + r * 2.0));
  const minY = Math.max(4, Math.floor(Math.min(...ys) - r * 1.6));
  const maxY = Math.min(OMR_CANVAS_H - 5, Math.ceil(Math.max(...ys) + r * 1.6));

  const paperSamples: number[] = [];
  for (let yy = minY; yy <= maxY; yy += 3) {
    const rowOff = yy * OMR_CANVAS_W;
    for (let xx = minX; xx <= maxX; xx += 3) {
      let insideAny = false;
      for (let k = 0; k < bubbles.length; k++) {
        const dx = xx - bubbles[k].cx;
        const dy = yy - bubbles[k].cy;
        if (dx * dx + dy * dy <= (r + 2.2) * (r + 2.2)) {
          insideAny = true;
          break;
        }
      }
      if (!insideAny) {
        paperSamples.push(warped[rowOff + xx]);
      }
    }
  }

  let groupPaperWhite = 230;
  if (paperSamples.length >= 8) {
    paperSamples.sort((a, b) => a - b);
    groupPaperWhite = paperSamples[Math.floor(paperSamples.length * 0.8)];
  }

  // 2. Measure each bubble core using PER-BUBBLE local annular paper background
  const measurements: OMRBubbleMeasurement[] = bubbles.map((b) => {
    const ringInner2 = (b.r * 1.32) * (b.r * 1.32);
    const ringOuter2 = (b.r * 2.30) * (b.r * 2.30);
    const rx0 = Math.max(2, Math.floor(b.cx - b.r * 2.30));
    const rx1 = Math.min(OMR_CANVAS_W - 3, Math.ceil(b.cx + b.r * 2.30));
    const ry0 = Math.max(2, Math.floor(b.cy - b.r * 2.30));
    const ry1 = Math.min(OMR_CANVAS_H - 3, Math.ceil(b.cy + b.r * 2.30));
    const localRing: number[] = [];

    for (let yy = ry0; yy <= ry1; yy += 2) {
      const rowOff = yy * OMR_CANVAS_W;
      const dy = yy - b.cy;
      for (let xx = rx0; xx <= rx1; xx += 2) {
        const dx = xx - b.cx;
        const d2 = dx * dx + dy * dy;
        if (d2 >= ringInner2 && d2 <= ringOuter2) {
          let hitsOtherBubble = false;
          for (let k = 0; k < bubbles.length; k++) {
            const ob = bubbles[k];
            const odx = xx - ob.cx;
            const ody = yy - ob.cy;
            if (odx * odx + ody * ody <= (ob.r + 2.2) * (ob.r + 2.2)) {
              hitsOtherBubble = true;
              break;
            }
          }
          if (!hitsOtherBubble) {
            localRing.push(warped[rowOff + xx]);
          }
        }
      }
    }

    let localPaperWhite = groupPaperWhite;
    if (localRing.length >= 10) {
      localRing.sort((a, bVal) => a - bVal);
      localPaperWhite = localRing[Math.floor(localRing.length * 0.78)];
    }

    const dynamicRange = Math.max(38, localPaperWhite - blackRef);
    const darkPixelCutoff = localPaperWhite - dynamicRange * 0.30;

    // Keep coreR strictly inside the printed black circle border (r - 1.1) and sample
    // symmetrically using continuous bilinear interpolation to prevent subpixel aliasing.
    // For vertical digit columns (smaller 7.6px SBD/Mã đề circles touching header box border), stay slightly tighter.
    const isVertCol = _opts.kind === 'vertical_column';
    const coreR = isVertCol
      ? Math.max(2.0, Math.min(b.r - 1.4, b.r * 0.56))
      : Math.max(2.2, Math.min(b.r - 1.1, b.r * 0.62));
    let sumVal = 0;
    let darkCount = 0;
    const coreVals: number[] = [];

    for (let k = 0; k < BUBBLE_CORE_OFFSETS.length; k++) {
      const sx = b.cx + BUBBLE_CORE_OFFSETS[k][0] * coreR;
      const sy = b.cy + BUBBLE_CORE_OFFSETS[k][1] * coreR;
      if (sx >= 0 && sx < OMR_CANVAS_W - 1 && sy >= 0 && sy < OMR_CANVAS_H - 1) {
        const val = bilinearGray(warped, OMR_CANVAS_W, sx, sy);
        sumVal += val;
        coreVals.push(val);
        if (val < darkPixelCutoff) darkCount++;
      }
    }

    if (coreVals.length === 0) {
      return { label: b.label, cx: b.cx, cy: b.cy, r: b.r, fillScore: 0, coreDarkRatio: 0 };
    }

    coreVals.sort((a, c) => a - c);
    const medianVal = coreVals[Math.floor(coreVals.length * 0.52)];
    const p68Val = coreVals[Math.floor(coreVals.length * 0.68)];
    const coreMean = sumVal / coreVals.length;
    const normMeanDarkness = Math.max(0, Math.min(1, (localPaperWhite - coreMean) / dynamicRange));
    const normMedianDarkness = Math.max(0, Math.min(1, (localPaperWhite - medianVal) / dynamicRange));
    const normP68Darkness = Math.max(0, Math.min(1, (localPaperWhite - p68Val) / dynamicRange));
    const coreDarkRatio = darkCount / coreVals.length;
    // p52 + p68 reject thin printed interior letters (A,B,C,D,Đ,S,0..9) even in tiny P3S/SBD bubbles while boosting pencil/pen fills
    const fillScore = Math.max(
      0,
      Math.min(
        1,
        isVertCol
          ? 0.25 * normMeanDarkness +
              0.38 * normMedianDarkness +
              0.22 * normP68Darkness +
              0.15 * coreDarkRatio
          : 0.30 * normMeanDarkness +
              0.35 * normMedianDarkness +
              0.20 * normP68Darkness +
              0.15 * coreDarkRatio
      )
    );

    return {
      label: b.label,
      cx: b.cx,
      cy: b.cy,
      r: b.r,
      fillScore: Number(fillScore.toFixed(3)),
      coreDarkRatio: Number(coreDarkRatio.toFixed(3)),
    };
  });

  // 3. Classify group using both absolute density & group unfilled baseline
  const sorted = [...measurements].sort((a, b) => b.fillScore - a.fillScore);
  const top1 = sorted[0];
  const top2 = sorted[1];
  const minScore = sorted[sorted.length - 1].fillScore;

  // Estimate unfilled baseline in this specific row/column:
  // For 10/12-bubble columns use 60th-percentile-from-top unfilled (immune to 1-2 erased/smudged marks);
  // for 4-bubble rows use 3rd-highest; for 2-bubble use lower.
  const isVertCol = _opts.kind === 'vertical_column';
  const baseline =
    sorted.length >= 8
      ? sorted[Math.floor(sorted.length * 0.60)].fillScore
      : sorted.length >= 4
      ? sorted[Math.floor(sorted.length * 0.72)].fillScore
      : minScore;

  const excess1 = top1.fillScore - baseline;
  const excess2 = top2 ? top2.fillScore - baseline : 0;

  const MARKED_HIGH = isVertCol ? 0.24 : 0.27;
  const MARKED_LOW = isVertCol ? 0.145 : 0.165;
  const MIN_EXCESS = isVertCol ? 0.11 : 0.13;
  const MIN_GAP = isVertCol ? 0.095 : 0.11;

  // For 2-bubble groups (Đ/S), if BOTH are strongly filled, minScore itself is >= 0.40
  if (sorted.length <= 2 && minScore >= 0.40) {
    const allLabels = sorted.map((m) => m.label as T);
    return {
      state: 'multiple',
      value: null,
      candidates: allLabels,
      confidence: 0.2,
      bubbles: measurements,
      reason: `Tô nhiều ô (${allLabels.join(', ')})`,
    };
  }

  // A bubble is genuinely marked only if it clearly stands out above the group's unfilled baseline
  // OR reaches dense saturation in small groups where multiple bubbles may shift the baseline.
  const highCandidates = sorted
    .filter((m) => {
      const ex = m.fillScore - baseline;
      const exMin = m.fillScore - minScore;
      if (sorted.length <= 2) {
        return m.fillScore >= 0.40 || (m.fillScore >= 0.29 && ex >= 0.14);
      }
      return (
        (m.fillScore >= 0.30 && ex >= 0.14) ||
        (m.fillScore >= 0.55 && exMin >= 0.18)
      );
    })
    .map((m) => m.label as T);

  const lowCandidates = sorted
    .filter((m) => m.fillScore >= MARKED_LOW && m.fillScore - baseline >= 0.08)
    .map((m) => m.label as T);

  if (
    top1.fillScore < MARKED_LOW ||
    (excess1 < 0.095 && (sorted.length > 2 ? top1.fillScore < 0.44 : top1.fillScore < 0.26))
  ) {
    return {
      state: 'blank',
      value: null,
      candidates: [],
      confidence: Number(
        Math.min(1, Math.max(0.6, (0.14 - Math.min(0.14, Math.max(0, excess1))) / 0.14 + 0.65)).toFixed(2)
      ),
      bubbles: measurements,
    };
  }

  if (highCandidates.length >= 2) {
    return {
      state: 'multiple',
      value: null,
      candidates: highCandidates,
      confidence: 0.2,
      bubbles: measurements,
      reason: `Tô nhiều ô (${highCandidates.join(', ')})`,
    };
  }

  const gap = top2 ? top1.fillScore - top2.fillScore : top1.fillScore;
  const top2IsUnmarked =
    !top2 ||
    (excess2 < 0.10 && top2.fillScore < 0.42) ||
    (gap >= 0.34 && top1.fillScore >= 0.62 && top2.fillScore < 0.42 && excess2 < 0.15);

  if (
    top1.fillScore >= MARKED_HIGH &&
    excess1 >= MIN_EXCESS &&
    gap >= MIN_GAP &&
    top2IsUnmarked
  ) {
    const conf = Math.max(0.58, Math.min(1, gap / 0.32));
    return {
      state: 'selected',
      value: top1.label as T,
      candidates: [top1.label as T],
      confidence: Number(conf.toFixed(2)),
      bubbles: measurements,
    };
  }

  return {
    state: 'ambiguous',
    value: null,
    candidates: lowCandidates.length > 0 ? lowCandidates : [top1.label as T],
    confidence: 0.35,
    bubbles: measurements,
    reason:
      top1.fillScore < MARKED_HIGH || excess1 < MIN_EXCESS
        ? `Tô mờ ô ${top1.label} (${Math.round(top1.fillScore * 100)}%) — cần GV kiểm tra`
        : `Hai ô ${top1.label} & ${top2?.label} có độ đậm gần nhau — cần GV kiểm tra`,
  };
}

function renderCleanWarpedGrayscaleDataUrl(
  warped: Uint8Array,
  w: number,
  h: number
): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const imgData = ctx.createImageData(w, h);
  const dst = imgData.data;
  for (let i = 0, p = 0; i < warped.length; i++, p += 4) {
    const v = warped[i];
    dst[p] = v;
    dst[p + 1] = v;
    dst[p + 2] = v;
    dst[p + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  const url = canvas.toDataURL('image/jpeg', 0.86);
  canvas.width = 0;
  canvas.height = 0;
  return url;
}

function renderAnnotatedWarpedPreviewDataUrl(
  warped: Uint8Array,
  w: number,
  h: number,
  analysis: OMRScanAnalysis,
  geometry: OMRSheetGeometry
): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const imgData = ctx.createImageData(w, h);
  const dst = imgData.data;
  for (let i = 0, p = 0; i < warped.length; i++, p += 4) {
    const v = warped[i];
    dst[p] = v;
    dst[p + 1] = v;
    dst[p + 2] = v;
    dst[p + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);

  // Draw zone outlines & detected bubble highlights directly in canonical coordinates
  ctx.save();
  ctx.strokeStyle = 'rgba(14, 165, 233, 0.7)';
  ctx.lineWidth = 2;
  ctx.strokeRect(geometry.sbdSection.boxX, geometry.sbdSection.boxY, geometry.sbdSection.boxW, geometry.sbdSection.boxH);
  ctx.strokeRect(
    geometry.examCodeSection.boxX,
    geometry.examCodeSection.boxY,
    geometry.examCodeSection.boxW,
    geometry.examCodeSection.boxH
  );
  if (geometry.part1Section.rows.length > 0) {
    ctx.strokeRect(geometry.part1Section.boxX, geometry.part1Section.boxY, geometry.part1Section.boxW, geometry.part1Section.boxH);
  }
  if (geometry.part2Section.visible) {
    ctx.strokeRect(geometry.part2Section.boxX, geometry.part2Section.boxY, geometry.part2Section.boxW, geometry.part2Section.boxH);
  }
  if (geometry.part3ShortSection.visible) {
    ctx.strokeRect(
      geometry.part3ShortSection.boxX,
      geometry.part3ShortSection.boxY,
      geometry.part3ShortSection.boxW,
      geometry.part3ShortSection.boxH
    );
  }

  const markBubble = (cx: number, cy: number, r: number, color: string) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r + 2, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.25;
    ctx.fill();
    ctx.globalAlpha = 1;
  };

  geometry.sbdSection.columns.forEach((col, idx) => {
    const r = analysis.sbdDigits[idx];
    if (!r) return;
    if (r.state === 'selected' && r.value) {
      const b = col.bubbles.find((bb) => bb.label === r.value);
      if (b) markBubble(b.cx, b.cy, b.r, '#0284c7');
    } else if (r.state === 'multiple' || r.state === 'ambiguous') {
      r.candidates.forEach((c) => {
        const b = col.bubbles.find((bb) => bb.label === c);
        if (b) markBubble(b.cx, b.cy, b.r, '#f59e0b');
      });
    }
  });

  geometry.examCodeSection.columns.forEach((col, idx) => {
    const r = analysis.examCodeDigits[idx];
    if (!r) return;
    if (r.state === 'selected' && r.value) {
      const b = col.bubbles.find((bb) => bb.label === r.value);
      if (b) markBubble(b.cx, b.cy, b.r, '#6366f1');
    } else if (r.state === 'multiple' || r.state === 'ambiguous') {
      r.candidates.forEach((c) => {
        const b = col.bubbles.find((bb) => bb.label === c);
        if (b) markBubble(b.cx, b.cy, b.r, '#f59e0b');
      });
    }
  });

  for (const row of geometry.part1Section.rows) {
    const r = analysis.part1Readings[row.questionNumber];
    if (!r) continue;
    if (r.state === 'selected' && r.value) {
      const b = row.bubbles.find((bb) => bb.label === r.value);
      if (b) markBubble(b.cx, b.cy, b.r, '#10b981');
    } else if (r.state === 'multiple' || r.state === 'ambiguous') {
      r.candidates.forEach((c) => {
        const b = row.bubbles.find((bb) => bb.label === c);
        if (b) markBubble(b.cx, b.cy, b.r, '#f59e0b');
      });
    }
  }

  for (const blk of geometry.part2Section.blocks) {
    const qr = analysis.part2Readings[blk.questionNumber];
    if (!qr) continue;
    for (const subRow of blk.rows) {
      const r = qr[subRow.subKey];
      if (!r) continue;
      if (r.state === 'selected' && r.value) {
        const b = subRow.bubbles.find((bb) => bb.label === r.value);
        if (b) markBubble(b.cx, b.cy, b.r, '#10b981');
      } else if (r.state === 'multiple' || r.state === 'ambiguous') {
        r.candidates.forEach((c) => {
          const b = subRow.bubbles.find((bb) => bb.label === c);
          if (b) markBubble(b.cx, b.cy, b.r, '#f59e0b');
        });
      }
    }
  }

  for (const blk of geometry.part3ShortSection.blocks) {
    const sr = analysis.part3ShortReadings?.[blk.questionNumber];
    if (!sr) continue;
    blk.columns.forEach((col, cIdx) => {
      const colReading = sr.columns[cIdx];
      if (!colReading) return;
      if (colReading.state === 'selected' && colReading.value) {
        const b = col.bubbles.find((bb) => bb.label === colReading.value);
        if (b) markBubble(b.cx, b.cy, b.r, sr.needsManualReview ? '#f59e0b' : '#0ea5e9');
      } else if (colReading.state === 'multiple' || colReading.state === 'ambiguous') {
        colReading.candidates.forEach((c) => {
          const b = col.bubbles.find((bb) => bb.label === c);
          if (b) markBubble(b.cx, b.cy, b.r, '#f59e0b');
        });
      }
    });
  }

  ctx.restore();
  const url = canvas.toDataURL('image/jpeg', 0.85);
  canvas.width = 0;
  canvas.height = 0;
  return url;
}

function renderAnnotatedOriginalOverlayDataUrl(
  rgbaData: Uint8ClampedArray,
  w: number,
  h: number,
  analysis: OMRScanAnalysis,
  geometry: OMRSheetGeometry
): string {
  const maxSide = 1050;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const dw = Math.max(1, Math.round(w * scale));
  const dh = Math.max(1, Math.round(h * scale));

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = w;
  srcCanvas.height = h;
  const sCtx = srcCanvas.getContext('2d');
  if (!sCtx) return '';
  const imgData = sCtx.createImageData(w, h);
  imgData.data.set(rgbaData);
  sCtx.putImageData(imgData, 0, 0);

  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = dw;
  dstCanvas.height = dh;
  const dCtx = dstCanvas.getContext('2d');
  if (!dCtx) {
    srcCanvas.width = 0;
    srcCanvas.height = 0;
    return '';
  }

  dCtx.drawImage(srcCanvas, 0, 0, dw, dh);
  srcCanvas.width = 0;
  srcCanvas.height = 0;

  if (analysis.quadCorners && analysis.quadCorners.length === 4) {
    const qPts = analysis.quadCorners.map((p) => ({ x: p.x * scale, y: p.y * scale }));
    dCtx.save();
    dCtx.beginPath();
    dCtx.moveTo(qPts[0].x, qPts[0].y);
    dCtx.lineTo(qPts[1].x, qPts[1].y);
    dCtx.lineTo(qPts[2].x, qPts[2].y);
    dCtx.lineTo(qPts[3].x, qPts[3].y);
    dCtx.closePath();
    dCtx.strokeStyle = '#10b981';
    dCtx.lineWidth = 3;
    dCtx.stroke();

    qPts.forEach((p, idx) => {
      dCtx.beginPath();
      dCtx.arc(p.x, p.y, 6, 0, Math.PI * 2);
      dCtx.fillStyle = idx === 0 ? '#0284c7' : '#10b981';
      dCtx.fill();
      dCtx.strokeStyle = '#ffffff';
      dCtx.lineWidth = 2;
      dCtx.stroke();
    });

    const canonicalSrc = [
      geometry.fiducials.tl,
      geometry.fiducials.tr,
      geometry.fiducials.br,
      geometry.fiducials.bl,
    ];
    const H = computeHomography(canonicalSrc, qPts);
    if (H) {
      const project = (u: number, v: number) => {
        const d = H[6] * u + H[7] * v + H[8];
        return {
          x: (H[0] * u + H[1] * v + H[2]) / d,
          y: (H[3] * u + H[4] * v + H[5]) / d,
        };
      };
      const avgScale = dist(qPts[0], qPts[1]) / (geometry.fiducials.tr.x - geometry.fiducials.tl.x);

      const drawDot = (u: number, v: number, r: number, color: string) => {
        const pt = project(u, v);
        dCtx.beginPath();
        dCtx.arc(pt.x, pt.y, Math.max(3, r * avgScale), 0, Math.PI * 2);
        dCtx.strokeStyle = color;
        dCtx.lineWidth = 2;
        dCtx.stroke();
      };

      geometry.sbdSection.columns.forEach((col, idx) => {
        const r = analysis.sbdDigits[idx];
        if (r?.state === 'selected' && r.value) {
          const b = col.bubbles.find((bb) => bb.label === r.value);
          if (b) drawDot(b.cx, b.cy, b.r, '#0284c7');
        }
      });
      geometry.examCodeSection.columns.forEach((col, idx) => {
        const r = analysis.examCodeDigits[idx];
        if (r?.state === 'selected' && r.value) {
          const b = col.bubbles.find((bb) => bb.label === r.value);
          if (b) drawDot(b.cx, b.cy, b.r, '#6366f1');
        }
      });
      for (const row of geometry.part1Section.rows) {
        const r = analysis.part1Readings[row.questionNumber];
        if (!r) continue;
        if (r.state === 'selected' && r.value) {
          const b = row.bubbles.find((bb) => bb.label === r.value);
          if (b) drawDot(b.cx, b.cy, b.r, '#10b981');
        } else if (r.state === 'multiple' || r.state === 'ambiguous') {
          r.candidates.forEach((c) => {
            const b = row.bubbles.find((bb) => bb.label === c);
            if (b) drawDot(b.cx, b.cy, b.r, '#f59e0b');
          });
        }
      }
      for (const blk of geometry.part2Section.blocks) {
        const qr = analysis.part2Readings[blk.questionNumber];
        if (!qr) continue;
        for (const subRow of blk.rows) {
          const r = qr[subRow.subKey];
          if (!r) continue;
          if (r.state === 'selected' && r.value) {
            const b = subRow.bubbles.find((bb) => bb.label === r.value);
            if (b) drawDot(b.cx, b.cy, b.r, '#10b981');
          } else if (r.state === 'multiple' || r.state === 'ambiguous') {
            r.candidates.forEach((c) => {
              const b = subRow.bubbles.find((bb) => bb.label === c);
              if (b) drawDot(b.cx, b.cy, b.r, '#f59e0b');
            });
          }
        }
      }
      for (const blk of geometry.part3ShortSection.blocks) {
        const sr = analysis.part3ShortReadings?.[blk.questionNumber];
        if (!sr) continue;
        blk.columns.forEach((col, cIdx) => {
          const colReading = sr.columns[cIdx];
          if (!colReading) return;
          if (colReading.state === 'selected' && colReading.value) {
            const b = col.bubbles.find((bb) => bb.label === colReading.value);
            if (b) drawDot(b.cx, b.cy, b.r, sr.needsManualReview ? '#f59e0b' : '#0ea5e9');
          } else if (colReading.state === 'multiple' || colReading.state === 'ambiguous') {
            colReading.candidates.forEach((c) => {
              const b = col.bubbles.find((bb) => bb.label === c);
              if (b) drawDot(b.cx, b.cy, b.r, '#f59e0b');
            });
          }
        });
      }
    }
    dCtx.restore();
  }

  const url = dstCanvas.toDataURL('image/jpeg', 0.8);
  dstCanvas.width = 0;
  dstCanvas.height = 0;
  return url;
}

/**
 * Renders live HUD overlay on top of the camera video canvas:
 * - Static TNMaker-style 4-corner alignment bracket guide
 * - Detected sheet polygon + reprojected corner markers
 * - Color-coded live bubble markers (Green = Correct, Red = Wrong, Amber = Ambiguous/Multiple, Gray = Blank)
 */
export function drawOMROverlayHUD(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  analysis: OMRScanAnalysis | null,
  geometry: OMRSheetGeometry,
  activeKeyVariant?: {
    part1Keys?: Record<number, OMROptionLetter>;
    part2Keys?: Record<number, Record<OMRSubKey, OMRTrueFalseValue>>;
    part3ShortKeys?: Record<number, OMRShortAnswerKey>;
  } | null
) {
  ctx.clearRect(0, 0, canvasW, canvasH);

  // 1. Static Alignment Guide Frame (A4 Portrait centered inside viewfinder)
  const guideMarginY = canvasH * 0.05;
  const guideH = canvasH - guideMarginY * 2;
  const guideW = Math.min(canvasW * 0.9, guideH / 1.414);
  const gx = (canvasW - guideW) / 2;
  const gy = (canvasH - guideH) / 2;
  const bracketLen = Math.min(guideW, guideH) * 0.09;

  ctx.save();
  ctx.strokeStyle = analysis?.detected ? 'rgba(16, 185, 129, 0.85)' : 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = analysis?.detected ? 3 : 2.5;
  ctx.setLineDash(analysis?.detected ? [] : [8, 6]);
  ctx.strokeRect(gx, gy, guideW, guideH);
  ctx.setLineDash([]);

  // Corner target brackets for TNMaker feel
  const corners = [
    { x: gx, y: gy, dx: 1, dy: 1 },
    { x: gx + guideW, y: gy, dx: -1, dy: 1 },
    { x: gx + guideW, y: gy + guideH, dx: -1, dy: -1 },
    { x: gx, y: gy + guideH, dx: 1, dy: -1 },
  ];
  ctx.lineWidth = 4;
  ctx.strokeStyle = analysis?.detected ? '#10b981' : '#38bdf8';
  for (const c of corners) {
    ctx.beginPath();
    ctx.moveTo(c.x, c.y + c.dy * bracketLen);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(c.x + c.dx * bracketLen, c.y);
    ctx.stroke();
  }

  // 2. If sheet detected, draw exact reprojected quad + live graded bubbles
  if (analysis?.detected && analysis.quadCorners && analysis.quadCorners.length === 4) {
    const scaleX = canvasW / analysis.imageWidth;
    const scaleY = canvasH / analysis.imageHeight;
    const qPts = analysis.quadCorners.map((p) => ({ x: p.x * scaleX, y: p.y * scaleY }));

    // Draw detected quadrilateral boundary
    ctx.beginPath();
    ctx.moveTo(qPts[0].x, qPts[0].y);
    ctx.lineTo(qPts[1].x, qPts[1].y);
    ctx.lineTo(qPts[2].x, qPts[2].y);
    ctx.lineTo(qPts[3].x, qPts[3].y);
    ctx.closePath();
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = 'rgba(16, 185, 129, 0.06)';
    ctx.fill();

    // Draw corner bullseye locks
    for (const p of qPts) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#10b981';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Reproject bubbles from canonical -> canvas using Homography
    const canonicalSrc = [
      geometry.fiducials.tl,
      geometry.fiducials.tr,
      geometry.fiducials.br,
      geometry.fiducials.bl,
    ];
    const H = computeHomography(canonicalSrc, qPts);
    if (H) {
      const project = (u: number, v: number) => {
        const d = H[6] * u + H[7] * v + H[8];
        return {
          x: (H[0] * u + H[1] * v + H[2]) / d,
          y: (H[3] * u + H[4] * v + H[5]) / d,
        };
      };

      const avgScale = dist(qPts[0], qPts[1]) / (geometry.fiducials.tr.x - geometry.fiducials.tl.x);
      const drawBubbleDot = (u: number, v: number, r: number, color: string, fillAlpha = 0.14) => {
        const pt = project(u, v);
        const rad = Math.max(3.5, r * avgScale);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
        if (fillAlpha > 0) {
          ctx.fillStyle = color;
          ctx.globalAlpha = fillAlpha;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.stroke();
      };

      // Part I bubble overlays (Green=correct, Red=wrong, Blue=standard key, Yellow=needs review, Gray=blank)
      for (const row of geometry.part1Section.rows) {
        const reading = analysis.part1Readings[row.questionNumber];
        const keyOpt = activeKeyVariant?.part1Keys?.[row.questionNumber];
        if (!reading) continue;

        if (reading.state === 'selected' && reading.value) {
          const chosen = row.bubbles.find((b) => b.label === reading.value);
          const correctBubble = keyOpt ? row.bubbles.find((b) => b.label === keyOpt) : undefined;
          const isCorrect = keyOpt ? reading.value === keyOpt : true;
          if (chosen) {
            drawBubbleDot(chosen.cx, chosen.cy, chosen.r, isCorrect ? '#16a34a' : '#dc2626', 0.12);
          }
          if (!isCorrect && correctBubble) {
            drawBubbleDot(correctBubble.cx, correctBubble.cy, correctBubble.r, '#2563eb', 0.08);
          }
        } else if (reading.state === 'multiple' || reading.state === 'ambiguous') {
          for (const cand of reading.candidates) {
            const b = row.bubbles.find((bb) => bb.label === cand);
            if (b) {
              drawBubbleDot(b.cx, b.cy, b.r, '#eab308', 0.14);
            }
          }
          if (keyOpt) {
            const correctBubble = row.bubbles.find((b) => b.label === keyOpt);
            if (correctBubble) {
              drawBubbleDot(correctBubble.cx, correctBubble.cy, correctBubble.r, '#2563eb', 0.05);
            }
          }
        } else if (keyOpt) {
          const correctBubble = row.bubbles.find((b) => b.label === keyOpt);
          if (correctBubble) {
            drawBubbleDot(correctBubble.cx, correctBubble.cy, correctBubble.r, '#2563eb', 0.06);
          }
        }
      }

      // Part II bubble overlays (independent a, b, c, d sub-items)
      for (const block of geometry.part2Section.blocks) {
        const qReading = analysis.part2Readings[block.questionNumber];
        const qKey = activeKeyVariant?.part2Keys?.[block.questionNumber];
        if (!qReading) continue;
        for (const subRow of block.rows) {
          const r = qReading[subRow.subKey];
          const expected = qKey?.[subRow.subKey];
          if (!r) continue;
          if (r.state === 'selected' && r.value) {
            const b = subRow.bubbles.find((bb) => bb.label === r.value);
            const ok = expected ? r.value === expected : true;
            if (b) drawBubbleDot(b.cx, b.cy, b.r, ok ? '#16a34a' : '#dc2626', 0.12);
            if (!ok && expected) {
              const kb = subRow.bubbles.find((bb) => bb.label === expected);
              if (kb) drawBubbleDot(kb.cx, kb.cy, kb.r, '#2563eb', 0.08);
            }
          } else if (r.state === 'multiple' || r.state === 'ambiguous') {
            for (const cand of r.candidates) {
              const b = subRow.bubbles.find((bb) => bb.label === cand);
              if (b) drawBubbleDot(b.cx, b.cy, b.r, '#eab308', 0.14);
            }
            if (expected) {
              const kb = subRow.bubbles.find((bb) => bb.label === expected);
              if (kb) drawBubbleDot(kb.cx, kb.cy, kb.r, '#2563eb', 0.06);
            }
          } else if (expected) {
            const kb = subRow.bubbles.find((bb) => bb.label === expected);
            if (kb) drawBubbleDot(kb.cx, kb.cy, kb.r, '#2563eb', 0.06);
          }
        }
      }
      // Part III Short Answer bubble overlays
      for (const blk of geometry.part3ShortSection.blocks) {
        const sr = analysis.part3ShortReadings?.[blk.questionNumber];
        const key = activeKeyVariant?.part3ShortKeys?.[blk.questionNumber];
        if (!sr) continue;
        let isShortCorrect: boolean | null = null;
        if (!sr.needsManualReview && sr.recognizedText && key && (key.acceptableAnswers || []).length > 0) {
          const ev = evaluateShortAnswer(sr.recognizedText, {
            acceptableAnswers: key.acceptableAnswers,
            shortAnswerConfig: {
              dataType: key.dataType,
              scoringMode: key.scoringMode,
              maxChars: key.maxChars,
              tolerance: key.tolerance,
              caseSensitive: key.caseSensitive,
            },
          });
          isShortCorrect = ev.needsManualReview ? null : ev.isCorrect;
        }
        blk.columns.forEach((col, cIdx) => {
          const colReading = sr.columns[cIdx];
          if (!colReading) return;
          if (colReading.state === 'selected' && colReading.value) {
            const b = col.bubbles.find((bb) => bb.label === colReading.value);
            const dotColor = sr.needsManualReview
              ? '#eab308'
              : isShortCorrect === true
              ? '#16a34a'
              : isShortCorrect === false
              ? '#dc2626'
              : '#2563eb';
            if (b) drawBubbleDot(b.cx, b.cy, b.r, dotColor, 0.12);
          } else if (colReading.state === 'multiple' || colReading.state === 'ambiguous') {
            for (const cand of colReading.candidates) {
              const b = col.bubbles.find((bb) => bb.label === cand);
              if (b) drawBubbleDot(b.cx, b.cy, b.r, '#eab308', 0.14);
            }
          }
        });
      }
    }
  }

  ctx.restore();
}

/**
 * Compresses a captured HTMLCanvasElement or video frame into a crisp archival JPEG (<160KB)
 * safe for Firestore omrSheetImages document storage.
 */
export function compressSheetCanvasToJpeg(
  source: HTMLCanvasElement | HTMLVideoElement,
  srcW: number,
  srcH: number,
  maxSide = 1000,
  quality = 0.72
): { dataUrl: string; width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));
  const c = document.createElement('canvas');
  c.width = targetW;
  c.height = targetH;
  const ctx = c.getContext('2d');
  if (!ctx) return { dataUrl: '', width: targetW, height: targetH };
  ctx.drawImage(source, 0, 0, targetW, targetH);
  let dataUrl = c.toDataURL('image/jpeg', quality);
  // Ensure under ~250KB so Firestore doc stays small and fast
  if (dataUrl.length > 260000) {
    dataUrl = c.toDataURL('image/jpeg', 0.52);
  }
  return { dataUrl, width: targetW, height: targetH };
}
