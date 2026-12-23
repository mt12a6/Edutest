import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PlickersStudent } from '../types';
import {
  OMRBatchItemStatus,
  OMRGradedRecord,
  OMROptionLetter,
  OMRScanAnalysis,
  OMRSubKey,
  OMRTemplateConfig,
  OMRTrueFalseValue,
} from '../types/omr';
import { analyzeOMRImageData, compressSheetCanvasToJpeg } from './omrVisionEngine';
import { decodeImageBlobToUnifiedPayload } from './omrImagePreprocess';
import { computeOMRScoreBreakdown } from './omrSheetSpec';
import { findStudentBySbd, STUDENTS_2026_ROSTER, RosterStudentRecord } from '../data/students2026Roster';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export const SUPPORTED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];
export const SUPPORTED_PDF_EXTENSIONS = ['.pdf'];

export function classifySupportedFile(fileName: string, mimeType?: string): 'image' | 'pdf' | 'unsupported' {
  const lower = (fileName || '').toLowerCase().trim();
  const mime = (mimeType || '').toLowerCase().trim();
  if (
    mime === 'application/pdf' ||
    SUPPORTED_PDF_EXTENSIONS.some((ext) => lower.endsWith(ext))
  ) {
    return 'pdf';
  }
  if (
    mime === 'image/jpeg' ||
    mime === 'image/jpg' ||
    mime === 'image/png' ||
    mime === 'image/webp' ||
    SUPPORTED_IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext))
  ) {
    return 'image';
  }
  return 'unsupported';
}

export interface DecodedImagePayload {
  imageData: { data: Uint8ClampedArray; width: number; height: number };
  previewImage: { dataUrl: string; width: number; height: number };
}

/**
 * Decodes an image File or Blob onto a bounded offscreen canvas using the unified
 * EXIF-aware preprocessor, returning raw RGBA ImageData + archival compressed JPEG.
 */
export async function decodeImageBlobToPayload(
  blob: Blob,
  maxAnalysisSide = 1600
): Promise<DecodedImagePayload> {
  const decoded = await decodeImageBlobToUnifiedPayload(blob, maxAnalysisSide);
  return {
    imageData: decoded.imageData,
    previewImage: decoded.previewImage,
  };
}

/**
 * Given a raw scanned 4-digit SBD (may contain '?' or a wrong digit) and per-column
 * vision readings, returns up to `limit` closest students from the official 358-student roster.
 * Never fabricates names — strictly filters/ranks against STUDENTS_2026_ROSTER.
 */
export function suggestOfficialStudentsForSbd(
  rawSbd: string,
  sbdDigits?: Array<{ state: string; value: string | null; candidates?: string[] }>,
  limit = 4
): RosterStudentRecord[] {
  const cleaned = (rawSbd || '').trim();
  if (!cleaned && (!sbdDigits || sbdDigits.length === 0)) return [];

  const pattern = (cleaned.length >= 4 ? cleaned.slice(0, 4) : cleaned.padEnd(4, '?'));
  const digitCount = (pattern.match(/\d/g) || []).length;
  if (digitCount < 2) return [];

  const scored: Array<{ stu: RosterStudentRecord; score: number }> = [];
  for (const stu of STUDENTS_2026_ROSTER) {
    const code = stu.sbd;
    if (code.length !== 4) continue;
    let exact = 0;
    let candHit = 0;
    let mismatch = 0;
    for (let i = 0; i < 4; i++) {
      const ch = pattern[i];
      if (ch === code[i]) {
        exact++;
      } else if (ch === '?') {
        const col = sbdDigits?.[i];
        if (col?.candidates?.includes(code[i])) {
          candHit++;
        }
      } else {
        mismatch++;
      }
    }
    // Accept only exact matches on >= 3 digits, or 2 exact + candidate hits on remaining digits
    if (mismatch === 0 && exact >= 2) {
      scored.push({ stu, score: exact * 10 + candHit * 4 });
    } else if (mismatch === 1 && exact === 3) {
      const col = sbdDigits?.[pattern.split('').findIndex((c, idx) => c !== code[idx])];
      const boost = col?.candidates?.includes(code[pattern.split('').findIndex((c, idx) => c !== code[idx])]) ? 3 : 0;
      scored.push({ stu, score: exact * 8 + boost });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.stu.sbd.localeCompare(b.stu.sbd));
  return scored.slice(0, limit).map((x) => x.stu);
}

export interface UnifiedOMRProcessOutput {
  status: OMRBatchItemStatus;
  analysis: OMRScanAnalysis;
  isBlankPage: boolean;
  isNonOMRPage: boolean;
  reviewReasons: string[];
  sbd: string;
  studentName: string;
  className: string;
  examCode: string;
  part1Edits: Record<number, OMROptionLetter | null>;
  part2Edits: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>>;
  part3ShortEdits: Record<number, string>;
  gradedRecord: OMRGradedRecord;
}

/**
 * SINGLE UNIFIED OMR PIPELINE:
 * Shared across live camera, local files/folders, multi-page PDFs, and Google Drive.
 * Never fabricates answers when markers are missing or bubbles are ambiguous.
 */
export function processImageDataThroughUnifiedOMR(
  imageData: { data: Uint8ClampedArray; width: number; height: number },
  template: OMRTemplateConfig,
  context: {
    recordId: string;
    defaultClassName: string;
    graderName: string;
    rosterStudents?: PlickersStudent[];
    existingPart3Score?: number;
    hasPreviewImage?: boolean;
    sourceLabel?: string;
    generateWarpedPreview?: boolean;
  }
): UnifiedOMRProcessOutput {
  const analysis = analyzeOMRImageData(
    imageData,
    {
      schemaVersion: template.schemaVersion,
      sbdDigits: template.sbdDigits,
      examCodeDigits: template.examCodeDigits,
      part1Count: template.part1Count,
      part2Count: template.part2Count,
      part3ShortCount: template.part3ShortCount,
      includePart3Essay: template.includePart3Essay,
      sheetLayout: template.sheetLayout,
      examCodes: template.examCodes,
    },
    { generateWarpedPreview: Boolean(context.generateWarpedPreview) }
  );

  const isAISheet16 = analysis.sheetFormat === 'ai_sheet_16';

  const isBlankPage =
    !analysis.detected &&
    analysis.quality.meanBrightness >= 245 &&
    analysis.quality.contrastSpread < 12;

  const isNonOMRPage = !analysis.detected && !isBlankPage;

  const part1Edits: Record<number, OMROptionLetter | null> = {};
  const p1States: Record<number, { state: 'selected' | 'blank' | 'multiple' | 'ambiguous' }> = {};
  for (let q = 1; q <= template.part1Count; q++) {
    const r = analysis.part1Readings[q];
    part1Edits[q] =
      r?.state === 'selected' || r?.state === 'ambiguous' ? r.value : null;
    p1States[q] = { state: r?.state || 'blank' };
  }

  const part2Edits: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>> = {};
  const p2States: Record<
    number,
    Record<OMRSubKey, { state: 'selected' | 'blank' | 'multiple' | 'ambiguous' }>
  > = {};
  const subKeys: OMRSubKey[] = ['a', 'b', 'c', 'd'];

  for (let q = 1; q <= template.part2Count; q++) {
    const rBlock = analysis.part2Readings[q];
    part2Edits[q] = { a: null, b: null, c: null, d: null };
    p2States[q] = {
      a: { state: 'blank' },
      b: { state: 'blank' },
      c: { state: 'blank' },
      d: { state: 'blank' },
    };
    for (const sk of subKeys) {
      const sr = rBlock?.[sk];
      part2Edits[q][sk] =
        sr?.state === 'selected' || sr?.state === 'ambiguous' ? sr.value : null;
      p2States[q][sk] = { state: sr?.state || 'blank' };
    }
  }

  const part3ShortEdits: Record<number, string> = {};
  const p3ShortCount = Math.max(0, template.part3ShortCount || 0);
  for (let q = 1; q <= p3ShortCount; q++) {
    const sr = analysis.part3ShortReadings?.[q];
    part3ShortEdits[q] = sr?.recognizedText ?? '';
  }

  const rawSbd = (analysis.sbdValue || '').replace(/\?/g, '');
  const cleanSbd = rawSbd.length === template.sbdDigits ? rawSbd : analysis.sbdValue || '';
  const hasValidSbd =
    analysis.detected &&
    !isAISheet16 &&
    !analysis.sbdNeedsReview &&
    !analysis.sbdValue.includes('?') &&
    rawSbd.length === template.sbdDigits;

  const rawCode = (analysis.examCodeValue || '').trim();
  const hasValidCodeDigits =
    analysis.detected && !analysis.examCodeNeedsReview && !rawCode.includes('?') && rawCode.length > 0;
  const resolvedExamCode = hasValidCodeDigits
    ? rawCode
    : isAISheet16 && template.examCodes.length === 1
    ? template.examCodes[0].code
    : '';

  const officialMatch = hasValidSbd ? findStudentBySbd(rawSbd) : null;
  const matchedStudent =
    hasValidSbd && context.rosterStudents
      ? context.rosterStudents.find(
          (st) => (st.sbd || st.studentCode || '').trim() === rawSbd.trim()
        )
      : undefined;

  const isUnknownOfficialSbd = hasValidSbd && !officialMatch && !matchedStudent;

  const studentName = officialMatch
    ? officialMatch.fullName
    : matchedStudent
    ? matchedStudent.displayName
    : hasValidSbd
    ? `Thí sinh SBD ${rawSbd}`
    : isAISheet16
    ? 'Phiếu trang 1 (16 câu)'
    : 'Chưa xác định';

  const breakdown = computeOMRScoreBreakdown({
    template,
    examCode: resolvedExamCode || '__UNREADABLE__',
    part1Answers: part1Edits,
    part1States: p1States,
    part2Answers: part2Edits,
    part2States: p2States,
    part3ShortAnswers: part3ShortEdits,
    part3ShortReadings: analysis.part3ShortReadings,
    part3EssayScore: context.existingPart3Score || 0,
  });

  const reviewReasons: string[] = [];
  if (isBlankPage) {
    reviewReasons.push('Trang trắng — không có nội dung phiếu trả lời.');
  } else if (isNonOMRPage) {
    reviewReasons.push(
      analysis.failureReason ||
        'Không tìm thấy đủ 4 dấu định vị góc A4 hoặc trang không phải phiếu OMR.'
    );
  } else {
    if (!isAISheet16 && !hasValidSbd) {
      reviewReasons.push(
        `SBD chưa rõ (${analysis.sbdValue || 'trống'}) — giáo viên kiểm tra lại.`
      );
    } else if (!isAISheet16 && isUnknownOfficialSbd) {
      reviewReasons.push(
        `CẢNH BÁO: SBD "${rawSbd}" không có trong danh sách 358 học sinh chính thức.`
      );
    }
    if (!resolvedExamCode) {
      reviewReasons.push(
        `Mã đề chưa đọc được (${analysis.examCodeValue || 'trống'}) — vui lòng chọn đúng mã đề.`
      );
    } else if (!breakdown.matchedVariant) {
      reviewReasons.push(
        `Mã đề "${resolvedExamCode}" chưa có bộ đáp án trong mẫu phiếu này.`
      );
    }
    if (analysis.warningCodes && analysis.warningCodes.length > 0) {
      reviewReasons.push(
        `Cảnh báo lem/rối (đã dự đoán đáp án tốt nhất): ${analysis.warningCodes.join(', ')}.`
      );
    } else if (breakdown.ambiguousCount > 0) {
      reviewReasons.push(`Có ${breakdown.ambiguousCount} ô tô mờ / độ đậm chưa rõ.`);
    }
    if (breakdown.multipleCount > 0) {
      reviewReasons.push(`Có ${breakdown.multipleCount} câu tô nhiều hơn 1 ô.`);
    }
    const shortPendingCount = breakdown.part3ShortResults.filter(
      (r) => r.status === 'manual_pending' || r.reading?.needsManualReview
    ).length;
    if (shortPendingCount > 0) {
      reviewReasons.push(`Có ${shortPendingCount} câu Trả lời ngắn cần GV kiểm tra / chấm tay.`);
    }
    if (analysis.quality.isBlurry && analysis.quality.blurScore < 2.0) {
      reviewReasons.push('Ảnh quá nhòe — nên đối chiếu lại trước khi chốt điểm.');
    }
    if (analysis.quality.isSkewed && analysis.quality.skewRatio > 0.42) {
      reviewReasons.push('Phiếu bị nghiêng góc nhiều — nên rà soát lại các đáp án.');
    }
  }

  const needsReview = reviewReasons.length > 0;
  const status: OMRBatchItemStatus = needsReview ? 'needs_review' : 'graded';
  const now = new Date().toISOString();

  const gradedRecord: OMRGradedRecord = {
    id: context.recordId,
    templateId: template.id,
    templateTitle: template.title,
    examId: template.linkedExamId,
    studentName,
    sbd: cleanSbd,
    className: context.defaultClassName || 'Khác',
    examCode: resolvedExamCode || '---',
    part1Results: breakdown.part1Results,
    part2Results: breakdown.part2Results,
    part3ShortResults: breakdown.part3ShortResults,
    part1Score: breakdown.part1Score,
    part1Max: breakdown.part1Max,
    part2Score: breakdown.part2Score,
    part2Max: breakdown.part2Max,
    part3ShortScore: breakdown.part3ShortScore,
    part3ShortMax: breakdown.part3ShortMax,
    part3EssayScore: breakdown.part3EssayScore,
    part3Max: breakdown.part3Max,
    totalScore: breakdown.totalScore,
    maxScore: breakdown.maxScore,
    correctCount: breakdown.correctCount,
    wrongCount: breakdown.wrongCount,
    blankCount: breakdown.blankCount,
    multipleCount: breakdown.multipleCount,
    ambiguousCount: breakdown.ambiguousCount,
    needsReview,
    hasImage: Boolean(context.hasPreviewImage),
    gradedBy: context.graderName,
    notes: context.sourceLabel ? `Chấm hàng loạt (${context.sourceLabel})` : 'Chấm hàng loạt',
    createdAt: now,
    updatedAt: now,
  };

  return {
    status,
    analysis,
    isBlankPage,
    isNonOMRPage,
    reviewReasons,
    sbd: cleanSbd,
    studentName,
    className: context.defaultClassName || 'Khác',
    examCode: resolvedExamCode,
    part1Edits,
    part2Edits,
    part3ShortEdits,
    gradedRecord,
  };
}

export type PDFDocumentProxyHandle = Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>;

/**
 * Validates and opens a multi-page PDF without decoding page bitmaps yet.
 */
export async function openPdfDocumentForOMR(
  blob: Blob
): Promise<{ pdfDoc: PDFDocumentProxyHandle; numPages: number }> {
  if (!blob || blob.size === 0) {
    throw new Error('File PDF bị rỗng hoặc hỏng.');
  }
  const buffer = await blob.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: false,
  });

  try {
    const pdfDoc = await loadingTask.promise;
    const numPages = pdfDoc.numPages || 0;
    if (numPages <= 0) {
      await closePdfDocumentForOMR(pdfDoc);
      throw new Error('File PDF không có trang nào.');
    }
    return { pdfDoc, numPages };
  } catch (err) {
    throw new Error(
      err instanceof Error
        ? `Không thể đọc file PDF: ${err.message}`
        : 'File PDF không hợp lệ hoặc bị khóa mật khẩu.'
    );
  }
}

export async function closePdfDocumentForOMR(pdfDoc: PDFDocumentProxyHandle | null | undefined): Promise<void> {
  if (!pdfDoc) return;
  try {
    await pdfDoc.cleanup();
  } catch {
    // ignore cleanup errors
  }
  try {
    const anyDoc = pdfDoc as unknown as { destroy?: () => Promise<void> | void };
    if (typeof anyDoc.destroy === 'function') {
      await anyDoc.destroy();
    }
  } catch {
    // ignore destroy errors
  }
}

/**
 * Renders ONE specific PDF page onto an offscreen canvas at OMR-optimal resolution (~1550px max side),
 * extracts ImageData + thumbnail JPEG, releases PDF page & canvas memory immediately,
 * and runs it through the unified OMR processor.
 */
export async function renderAndProcessSinglePdfPage(
  pdfDoc: PDFDocumentProxyHandle,
  pageNumber: number,
  template: OMRTemplateConfig,
  context: {
    recordId: string;
    defaultClassName: string;
    graderName: string;
    rosterStudents?: PlickersStudent[];
    sourceLabel?: string;
    generateWarpedPreview?: boolean;
  }
): Promise<{
  output: UnifiedOMRProcessOutput;
  previewImage: { dataUrl: string; width: number; height: number };
}> {
  const page = await pdfDoc.getPage(pageNumber);
  const canvas = document.createElement('canvas');

  try {
    const baseViewport = page.getViewport({ scale: 1 });
    const targetMaxSide = context.generateWarpedPreview ? 1650 : 1550; // Crisp ~195 DPI A4
    const scale = Math.max(
      1.0,
      Math.min(3.0, targetMaxSide / Math.max(baseViewport.width, baseViewport.height))
    );
    const viewport = page.getViewport({ scale });

    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error(`Không thể khởi tạo canvas cho trang ${pageNumber}.`);
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    }).promise;

    const raw = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const previewImage = compressSheetCanvasToJpeg(
      canvas,
      canvas.width,
      canvas.height,
      context.generateWarpedPreview ? 1280 : 960,
      context.generateWarpedPreview ? 0.8 : 0.72
    );

    const output = processImageDataThroughUnifiedOMR(
      { data: raw.data, width: raw.width, height: raw.height },
      template,
      {
        ...context,
        hasPreviewImage: Boolean(previewImage.dataUrl),
        generateWarpedPreview: Boolean(context.generateWarpedPreview),
      }
    );

    return { output, previewImage };
  } finally {
    try {
      page.cleanup();
    } catch {
      // ignore cleanup note
    }
    canvas.width = 0;
    canvas.height = 0;
  }
}
