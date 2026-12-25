import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Upload,
  Printer,
  FileDown,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  RefreshCw,
  Save,
  Eye,
  Trash2,
  KeyRound,
  Plus,
  Layers,
  QrCode,
  FileText,
  X,
  UserCheck,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Exam, Question, SchoolClass } from '../../types';
import { findStudentBySbd } from '../../data/students2026Roster';
import {
  OMRGradedRecord,
  OMROptionLetter,
  OMRPart1QuestionResult,
  OMRPart2QuestionResult,
  OMRSubKey,
  OMRTemplateConfig,
  OMRTrueFalseValue,
} from '../../types/omr';
import {
  buildExactMauDeBubbleMap,
  fetchOriginalMauDeTrangPdfBytes,
  generateMauDeSheetUid,
  MAU_DE_FIDUCIAL_SIZE,
  MAU_DE_FIDUCIALS,
  MAU_DE_ORIENTATION_BARS,
  MAU_DE_PAGE_H,
  MAU_DE_PAGE_W,
  MAU_DE_PDF_URL,
  MAU_DE_QR_BOX,
  MAU_DE_TEMPLATE_ID,
  MAU_DE_TEMPLATE_VERSION,
  MauDeCopySpec,
  renderExamContentOverlaysForMauDe,
  stampOriginalMauDeTrangPdf,
} from '../../utils/mauDeTrangSpec';
import {
  analyzeMauDeTrangImageData,
  MauDePairedSheet,
  MauDeRowState,
  MauDeScannedPageResult,
  pairMauDeScannedPages,
} from '../../utils/mauDeTrangVision';
import {
  buildVariantKeyFromExam,
  findMatchingExamCodeVariant,
  getTrueFalseRatio,
  resolveCanonicalOptionLetter,
} from '../../utils/omrSheetSpec';
import { decodeImageBlobToUnifiedPayload } from '../../utils/omrImagePreprocess';
import { exportOMRMultiClassWorkbook } from '../../utils/omrExportUtils';
import { exportBatchResultsReportPdf } from '../../utils/omrSheetExportUtils';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

interface MauDeTrangOMRStudioProps {
  template: OMRTemplateConfig;
  exams: Exam[];
  linkedQuestions: Question[];
  classes: SchoolClass[];
  graderName: string;
  existingResults: OMRGradedRecord[];
  onUpdateTemplate: (next: OMRTemplateConfig) => Promise<void>;
  onSaveResult: (
    record: OMRGradedRecord,
    sheetImage: { dataUrl: string; width: number; height: number } | null
  ) => Promise<void>;
}

interface EditableSheetState {
  studentName: string;
  className: string;
  sbd: string;
  examCode: string;
  mcEdits: Record<number, OMROptionLetter | null>; // 1..12
  tfEdits: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>>; // 1..4
  essayScores: Record<number, number>; // question idx 1..N (e.g. 17, 18, 19)
  notes: string;
  savedRecordId?: string;
}

const ROW_STATE_LABEL: Record<MauDeRowState, string> = {
  selected: 'Đã tô rõ',
  blank: 'Bỏ trống',
  multiple: 'Tô nhiều ô',
  faint: 'Tô mờ',
  partial: 'Tô chưa đủ',
  erased: 'Tẩy / sửa',
  ambiguous: 'Không rõ',
};

function downloadBytes(bytes: Uint8Array, fileName: string, mime = 'application/pdf') {
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const MauDeTrangOMRStudio: React.FC<MauDeTrangOMRStudioProps> = ({
  template,
  exams,
  linkedQuestions,
  classes,
  graderName,
  existingResults,
  onUpdateTemplate,
  onSaveResult,
}) => {
  const [innerTab, setInnerTab] = useState<'print' | 'scan' | 'review'>('print');

  // Exam & Scoring Configuration (default matches mau de-trang.pdf: 12 MC = 3đ, 16 TF = 4đ, 3 Essay = 3đ)
  const linkedExam = useMemo(
    () => exams.find((e) => e.id === template.linkedExamId) || null,
    [exams, template.linkedExamId]
  );

  const [p1MaxScore, setP1MaxScore] = useState<number>(template.part1Count === 12 ? template.part1TotalScore : 3);
  const [p2MaxScore, setP2MaxScore] = useState<number>(template.part2Count === 4 ? template.part2TotalScore : 4);
  const [p3MaxScore, setP3MaxScore] = useState<number>(template.includePart3Essay ? template.part3MaxScore : 3);
  const [p2ScoringMode, setP2ScoringMode] = useState<'equal' | 'moet_2025'>('equal'); // mau de-trang: "mỗi ý đúng 0,25đ" = equal!
  const [selectedClass, setSelectedClass] = useState<string>(classes[0]?.name || '6A1');

  // Print Studio State
  const [printMode, setPrintMode] = useState<'clean_master' | 'exam_overlay'>('clean_master');
  const [copyCount, setCopyCount] = useState<number>(1);
  const [printCodeChoice, setPrintCodeChoice] = useState<string>(template.examCodes[0]?.code || '101');
  const [showOverlayGrid, setShowOverlayGrid] = useState<boolean>(true);
  const [previewSide, setPreviewSide] = useState<1 | 2>(1);
  const [pdfPreviewUrls, setPdfPreviewUrls] = useState<{ p1: string | null; p2: string | null }>({
    p1: null,
    p2: null,
  });
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [newCodeText, setNewCodeText] = useState<string>('');
  const [statusBanner, setStatusBanner] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  // Scan State (Camera + PDF/Images)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [scanProgress, setScanProgress] = useState<string>('');

  const [scannedPages, setScannedPages] = useState<MauDeScannedPageResult[]>([]);
  const [editsByPair, setEditsByPair] = useState<Record<string, EditableSheetState>>({});
  const [activePairId, setActivePairId] = useState<string | null>(null);
  const [viewerSide, setViewerSide] = useState<'front_annotated' | 'front_warped' | 'back_essay'>('front_annotated');
  const [aiBusy, setAiBusy] = useState<'header' | 'essay' | null>(null);
  const [aiEssayNote, setAiEssayNote] = useState<string | null>(null);
  const [isSavingOne, setIsSavingOne] = useState<boolean>(false);

  const bubbleMap = useMemo(() => buildExactMauDeBubbleMap(), []);

  // Derive essay questions list from linked exam OR default 3 questions (Câu 17, 18, 19 = 1đ each)
  const essayQuestionsMeta = useMemo(() => {
    const linkedEssays = linkedQuestions.filter((q) => q.type === 'essay');
    if (linkedEssays.length > 0) {
      return linkedEssays.map((q, idx) => ({
        number: 17 + idx,
        prompt: q.prompt.replace(/<[^>]+>/g, ''),
        sampleAnswer: q.sampleAnswer || '',
        maxPoints: Number(q.points || Number((p3MaxScore / linkedEssays.length).toFixed(2))),
      }));
    }
    const per = Number((p3MaxScore / 3).toFixed(2));
    return [
      { number: 17, prompt: 'Câu tự luận 1', sampleAnswer: '', maxPoints: per },
      { number: 18, prompt: 'Câu tự luận 2', sampleAnswer: '', maxPoints: per },
      { number: 19, prompt: 'Câu tự luận 3', sampleAnswer: '', maxPoints: Number((p3MaxScore - per * 2).toFixed(2)) },
    ];
  }, [linkedQuestions, p3MaxScore]);

  // Render exact preview of original `mau_de-trang_32982eff.pdf` Page 1 & Page 2 once
  useEffect(() => {
    let cancelled = false;
    const loadPreview = async () => {
      try {
        const bytes = await fetchOriginalMauDeTrangPdfBytes();
        const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
        const renderPage = async (pNum: number) => {
          const page = await doc.getPage(pNum);
          const vp = page.getViewport({ scale: 1.5 });
          const c = document.createElement('canvas');
          c.width = Math.round(vp.width);
          c.height = Math.round(vp.height);
          const ctx = c.getContext('2d')!;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, c.width, c.height);
          await page.render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
          const url = c.toDataURL('image/png');
          c.width = 0;
          c.height = 0;
          return url;
        };
        const p1 = await renderPage(1);
        const p2 = doc.numPages >= 2 ? await renderPage(2) : null;
        if (!cancelled) setPdfPreviewUrls({ p1, p2 });
        await (doc as unknown as { destroy?: () => Promise<void> }).destroy?.();
      } catch (err) {
        console.warn('Preview mau_de-trang.pdf failed:', err);
      }
    };
    loadPreview();
    return () => {
      cancelled = true;
    };
  }, []);

  // Cleanup camera on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // Auto-pair all scanned pages independent of upload order!
  const pairedSheets: MauDePairedSheet[] = useMemo(
    () => pairMauDeScannedPages(scannedPages, template.examCodes[0]?.code || '101'),
    [scannedPages, template.examCodes]
  );

  // Initialize edit state for every new paired sheet
  useEffect(() => {
    setEditsByPair((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const p of pairedSheets) {
        if (next[p.pairId]) continue;
        changed = true;
        const mcEdits: Record<number, OMROptionLetter | null> = {};
        for (let q = 1; q <= 12; q++) {
          const r = p.frontPage?.part1Readings[q];
          mcEdits[q] = r?.value ?? null;
        }
        const tfEdits: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>> = {};
        const subKeys: OMRSubKey[] = ['a', 'b', 'c', 'd'];
        for (let tf = 1; tf <= 4; tf++) {
          tfEdits[tf] = { a: null, b: null, c: null, d: null };
          for (const sk of subKeys) {
            const r = p.frontPage?.part2Readings[tf]?.[sk];
            tfEdits[tf][sk] = r?.value ?? null;
          }
        }
        const essayScores: Record<number, number> = {};
        essayQuestionsMeta.forEach((eq) => {
          essayScores[eq.number] = 0;
        });
        const official = p.sbd ? findStudentBySbd(p.sbd) : null;
        next[p.pairId] = {
          studentName: official ? official.fullName : (p.sbd ? `Thí sinh SBD ${p.sbd}` : ''),
          className: official ? official.className : selectedClass,
          sbd: p.sbd || '',
          examCode: p.examCode || template.examCodes[0]?.code || '101',
          mcEdits,
          tfEdits,
          essayScores,
          notes: '',
        };
      }
      return changed ? next : prev;
    });
    if (!activePairId && pairedSheets.length > 0) {
      setActivePairId(pairedSheets[0].pairId);
    }
  }, [pairedSheets, selectedClass, template.examCodes, essayQuestionsMeta, activePairId]);

  const computeScoreForPair = (pair: MauDePairedSheet) => {
    const ed = editsByPair[pair.pairId];
    const code = (ed?.examCode || pair.examCode || '101').trim();
    const variant = findMatchingExamCodeVariant(template.examCodes, code);
    const mcPerQ = p1MaxScore / 12;
    const tfPerQ = p2MaxScore / 4;

    let p1Score = 0;
    let correctCount = 0;
    let wrongCount = 0;
    let blankCount = 0;
    let multipleCount = 0;
    let ambiguousCount = 0;

    const p1Results: OMRPart1QuestionResult[] = [];
    for (let q = 1; q <= 12; q++) {
      const reading = pair.frontPage?.part1Readings[q];
      const rawSelected = ed ? ed.mcEdits[q] : reading?.value ?? null;
      const selected = resolveCanonicalOptionLetter(rawSelected);
      const correctOpt = resolveCanonicalOptionLetter(variant?.part1Keys?.[q]) ?? undefined;
      let status: OMRPart1QuestionResult['status'] = 'blank';
      let earned = 0;

      const wasEdited = Boolean(reading && ed && ed.mcEdits[q] !== reading.value);
      if (!wasEdited && reading?.state === 'multiple') {
        status = 'multiple';
        multipleCount++;
      } else if (!wasEdited && reading && reading.needsManualReview && selected === null) {
        status = 'ambiguous';
        ambiguousCount++;
      } else if (!selected) {
        status = 'blank';
        blankCount++;
      } else if (!correctOpt) {
        status = 'no_key';
      } else if (selected === correctOpt) {
        status = 'correct';
        earned = mcPerQ;
        p1Score += earned;
        correctCount++;
      } else {
        status = 'wrong';
        wrongCount++;
      }

      p1Results.push({
        questionNumber: q,
        reading: {
          state: status === 'multiple' ? 'multiple' : status === 'ambiguous' ? 'ambiguous' : selected ? 'selected' : 'blank',
          value: selected,
          candidates: reading?.candidates || (selected ? [selected] : []),
          confidence: reading?.confidence ?? (selected ? 1 : 0),
          bubbles: [],
          reason: reading?.reason,
        },
        selectedOption: selected,
        correctOption: correctOpt,
        status,
        earnedPoints: Number(earned.toFixed(3)),
        maxPoints: Number(mcPerQ.toFixed(3)),
      });
    }

    let p2Score = 0;
    const p2Results: OMRPart2QuestionResult[] = [];
    const subKeys: OMRSubKey[] = ['a', 'b', 'c', 'd'];
    for (let tf = 1; tf <= 4; tf++) {
      const qKey = variant?.part2Keys?.[tf];
      let matched = 0;
      let hasFlag = false;
      const items = {} as OMRPart2QuestionResult['items'];
      for (const sk of subKeys) {
        const reading = pair.frontPage?.part2Readings[tf]?.[sk];
        const selected = ed ? ed.tfEdits[tf]?.[sk] ?? null : reading?.value ?? null;
        const correctVal = qKey?.[sk];
        const wasEdited = Boolean(reading && ed && ed.tfEdits[tf]?.[sk] !== reading.value);
        let status: OMRPart1QuestionResult['status'] = 'blank';
        if (!wasEdited && reading?.state === 'multiple') {
          status = 'multiple';
          multipleCount++;
          hasFlag = true;
        } else if (!wasEdited && reading && reading.needsManualReview && selected === null) {
          status = 'ambiguous';
          ambiguousCount++;
          hasFlag = true;
        } else if (!selected) {
          status = 'blank';
          blankCount++;
        } else if (!correctVal) {
          status = 'no_key';
        } else if (selected === correctVal) {
          status = 'correct';
          matched++;
          correctCount++;
        } else {
          status = 'wrong';
          wrongCount++;
        }
        items[sk] = {
          subKey: sk,
          reading: {
            state: status === 'multiple' ? 'multiple' : status === 'ambiguous' ? 'ambiguous' : selected ? 'selected' : 'blank',
            value: selected,
            candidates: reading?.candidates || (selected ? [selected] : []),
            confidence: reading?.confidence ?? (selected ? 1 : 0),
            bubbles: [],
            reason: reading?.reason,
          },
          selectedValue: selected,
          correctValue: correctVal,
          status,
        };
      }
      const ratio = getTrueFalseRatio(matched, p2ScoringMode);
      const earnedQ = tfPerQ * ratio;
      p2Score += earnedQ;
      p2Results.push({
        questionNumber: tf,
        items,
        matchedSubCount: matched,
        earnedPoints: Number(earnedQ.toFixed(3)),
        maxPoints: Number(tfPerQ.toFixed(3)),
        hasAmbiguousOrMultiple: hasFlag,
      });
    }

    const p3Score = Math.min(
      p3MaxScore,
      Object.values(ed?.essayScores || {}).reduce((acc, v) => acc + (Number(v) || 0), 0)
    );
    const totalScore = Number((p1Score + p2Score + p3Score).toFixed(2));
    const maxScore = Number((p1MaxScore + p2MaxScore + p3MaxScore).toFixed(2));

    return {
      variant,
      p1Results,
      p2Results,
      p1Score: Number(p1Score.toFixed(2)),
      p2Score: Number(p2Score.toFixed(2)),
      p3Score: Number(p3Score.toFixed(2)),
      totalScore,
      maxScore,
      correctCount,
      wrongCount,
      blankCount,
      multipleCount,
      ambiguousCount,
      needsReview: !variant || ambiguousCount > 0 || multipleCount > 0 || pair.pairStatus !== 'paired',
    };
  };

  // ==================== PRINT & EXPORT HANDLERS ====================

  const handleAddShuffledCode = async () => {
    const clean = newCodeText.trim().replace(/\D/g, '').slice(0, 3);
    const code = clean.length === 3 ? clean : String(101 + template.examCodes.length).padStart(3, '0');
    if (template.examCodes.some((v) => v.code === code)) {
      setStatusBanner({ type: 'warn', text: `Mã đề ${code} đã tồn tại.` });
      return;
    }
    const newVar =
      linkedExam && linkedQuestions.length > 0
        ? buildVariantKeyFromExam(linkedExam, linkedQuestions, code)
        : {
            code,
            part1Keys: { ...(template.examCodes[0]?.part1Keys || {}) },
            part2Keys: { ...(template.examCodes[0]?.part2Keys || {}) },
          };
    await onUpdateTemplate({
      ...template,
      examCodes: [...template.examCodes, newVar],
    });
    setNewCodeText('');
    setPrintCodeChoice(code);
    setStatusBanner({
      type: 'ok',
      text: `Đã tạo mã đề ${code} và tự động đồng bộ bản đồ đáp án.`,
    });
  };

  const handleExportStampedPdf = async () => {
    setIsExportingPdf(true);
    setStatusBanner(null);
    try {
      const baseBytes = await fetchOriginalMauDeTrangPdfBytes();
      const copies: MauDeCopySpec[] = [];
      const count = Math.max(1, Math.min(40, copyCount));
      const examId = linkedExam?.id || template.id;

      let p1Overlay: Uint8Array | undefined;
      let p2Overlay: Uint8Array | undefined;
      if (printMode === 'exam_overlay' && linkedExam && linkedQuestions.length > 0) {
        const rendered = await renderExamContentOverlaysForMauDe(
          linkedExam,
          linkedQuestions,
          printCodeChoice
        );
        p1Overlay = rendered.page1Png;
        p2Overlay = rendered.page2Png;
      }

      for (let i = 0; i < count; i++) {
        copies.push({
          examId,
          examCode: printCodeChoice,
          templateId: MAU_DE_TEMPLATE_ID,
          templateVersion: MAU_DE_TEMPLATE_VERSION,
          sheetUid: generateMauDeSheetUid(`M${i + 1}`),
          className: selectedClass,
          page1ContentOverlayPng: p1Overlay,
          page2ContentOverlayPng: p2Overlay,
        });
      }

      const outBytes = await stampOriginalMauDeTrangPdf(baseBytes, copies);
      downloadBytes(
        outBytes,
        `MauDeTrang_OMR_MaDe${printCodeChoice}_${count}ban.pdf`
      );
      setStatusBanner({
        type: 'ok',
        text: `Đã xuất file PDF chuẩn mẫu gốc (${count} bộ × 2 trang A4 = ${count * 2} trang) có gắn 4 dấu góc, thanh mặt 1/2 – 2/2 và mã QR định danh.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể xuất file PDF.',
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  // ==================== CAMERA & FILE / PDF SCANNING ====================

  const startCamera = async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch (err) {
      setCameraError(
        err instanceof Error ? `Không thể mở camera: ${err.message}` : 'Không có quyền truy cập camera.'
      );
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  const handleCaptureFromCamera = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    const imgData = ctx.getImageData(0, 0, c.width, c.height);
    c.width = 0;
    c.height = 0;

    const id = `cam_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const res = analyzeMauDeTrangImageData(
      { data: imgData.data, width: imgData.width, height: imgData.height },
      {
        id,
        fileName: `Camera_${new Date().toLocaleTimeString('vi-VN').replace(/:/g, '-')}.jpg`,
        sourcePageNumber: scannedPages.length + 1,
        template,
        generatePreviews: true,
      }
    );
    setScannedPages((prev) => [...prev, res]);
    setInnerTab('review');
    setStatusBanner({
      type: res.detected ? 'ok' : 'warn',
      text: res.detected
        ? `Đã chụp & nhận dạng Mặt ${res.pageSide === 'unknown' ? '?' : res.pageSide}/2 (${res.detectionMethod === 'bullseye_homography' ? '4 dấu góc + Homography' : 'Khung bảng gốc'})${res.qrPayload ? ` · QR Mã đề ${res.qrPayload.examCode} (${res.qrPayload.sheetUid})` : ''}.`
        : 'Chụp xong nhưng chưa bắt được 4 dấu góc. Hãy đặt tờ giấy phẳng, đủ sáng và thấy rõ 4 góc đen.',
    });
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsScanning(true);
    setStatusBanner(null);
    const newPages: MauDeScannedPageResult[] = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
          setScanProgress(`Đang mở PDF: ${file.name}...`);
          const buf = await file.arrayBuffer();
          const pdfDoc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
          for (let p = 1; p <= pdfDoc.numPages; p++) {
            setScanProgress(`Đang quét ${file.name} — trang ${p}/${pdfDoc.numPages}...`);
            const page = await pdfDoc.getPage(p);
            const baseVp = page.getViewport({ scale: 1 });
            const scale = Math.max(1.2, Math.min(3.0, 1650 / Math.max(baseVp.width, baseVp.height)));
            const vp = page.getViewport({ scale });
            const c = document.createElement('canvas');
            c.width = Math.round(vp.width);
            c.height = Math.round(vp.height);
            const ctx = c.getContext('2d', { willReadFrequently: true })!;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, c.width, c.height);
            await page.render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
            const raw = ctx.getImageData(0, 0, c.width, c.height);
            c.width = 0;
            c.height = 0;
            page.cleanup();
            newPages.push(
              analyzeMauDeTrangImageData(
                { data: raw.data, width: raw.width, height: raw.height },
                {
                  id: `pdf_${Date.now().toString(36)}_${i}_${p}_${Math.random().toString(36).slice(2, 5)}`,
                  fileName: file.name,
                  sourcePageNumber: p,
                  template,
                  generatePreviews: true,
                }
              )
            );
          }
          await (pdfDoc as unknown as { destroy?: () => Promise<void> }).destroy?.();
        } else {
          setScanProgress(`Đang xử lý ảnh: ${file.name}...`);
          const decoded = await decodeImageBlobToUnifiedPayload(file, 1650);
          newPages.push(
            analyzeMauDeTrangImageData(
              decoded.imageData,
              {
                id: `img_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 5)}`,
                fileName: file.name,
                sourcePageNumber: 1,
                template,
                generatePreviews: true,
              }
            )
          );
        }
      }
      setScannedPages((prev) => [...prev, ...newPages]);
      setInnerTab('review');
      const okCount = newPages.filter((x) => x.detected).length;
      const qrCount = newPages.filter((x) => Boolean(x.qrPayload)).length;
      setStatusBanner({
        type: okCount === newPages.length ? 'ok' : 'warn',
        text: `Đã quét ${newPages.length} trang (${okCount} trang nhận dạng thành công, ${qrCount} trang đọc được QR). Đã tự động ghép Mặt 1/2 & Mặt 2/2 bất kể thứ tự tải lên.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Lỗi khi đọc tệp quét.',
      });
    } finally {
      setIsScanning(false);
      setScanProgress('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // ==================== AI HELPERS (OPTIONAL) ====================

  const handleAiReadHeader = async (pair: MauDePairedSheet) => {
    const imgUrl = pair.frontPage?.studentInfoCropDataUrl;
    if (!imgUrl) {
      setStatusBanner({ type: 'warn', text: 'Không có ảnh vùng thông tin học sinh (Table 1) để đọc.' });
      return;
    }
    setAiBusy('header');
    try {
      const res = await fetch('/api/omr/read-student-header', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageDataUrl: imgUrl }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không thể đọc bằng AI.');
      const d = json.data || {};
      setEditsByPair((prev) => {
        const cur = prev[pair.pairId];
        if (!cur) return prev;
        return {
          ...prev,
          [pair.pairId]: {
            ...cur,
            studentName: d.studentName || cur.studentName,
            className: d.className || cur.className,
            sbd: d.sbd || cur.sbd,
            examCode: d.examCode || cur.examCode,
          },
        };
      });
      setStatusBanner({
        type: d.needsReview ? 'warn' : 'ok',
        text: `AI đã đọc tiêu đề: ${d.studentName || '—'} · Lớp ${d.className || '—'} · SBD ${d.sbd || '—'} · Mã đề ${d.examCode || '—'}${d.needsReview ? ' (vui lòng đối chiếu lại chữ viết tay)' : ''}.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'warn',
        text: err instanceof Error ? err.message : 'AI chưa sẵn sàng.',
      });
    } finally {
      setAiBusy(null);
    }
  };

  const handleAiSuggestEssay = async (pair: MauDePairedSheet) => {
    const imgUrl = pair.backPage?.essayRegionCropDataUrl || pair.frontPage?.essayRegionCropDataUrl;
    if (!imgUrl) {
      setStatusBanner({ type: 'warn', text: 'Chưa có ảnh bài làm tự luận (Mặt 2/2).' });
      return;
    }
    setAiBusy('essay');
    setAiEssayNote(null);
    try {
      const res = await fetch('/api/omr/suggest-essay-score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: imgUrl,
          essayQuestions: essayQuestionsMeta,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không thể gợi ý điểm bằng AI.');
      const items = Array.isArray(json.data?.items) ? json.data.items : [];
      const summary = items
        .map((it: any) => `Câu ${it.questionNumber}: gợi ý ${it.suggestedScore}đ (${it.feedback})`)
        .join(' · ');
      setAiEssayNote(summary || json.data?.overallNote || 'AI đã đọc xong bài làm.');
    } catch (err) {
      setStatusBanner({
        type: 'warn',
        text: err instanceof Error ? err.message : 'AI gợi ý tự luận chưa sẵn sàng.',
      });
    } finally {
      setAiBusy(null);
    }
  };

  // ==================== SAVE RECORD INTO EDUTEST ====================

  const handleConfirmAndSave = async (pair: MauDePairedSheet) => {
    const ed = editsByPair[pair.pairId];
    if (!ed) return;
    const calc = computeScoreForPair(pair);
    const now = new Date().toISOString();
    const recordId = ed.savedRecordId || `omr_md_${pair.sheetUid}_${Date.now().toString(36).slice(-4)}`;

    const record: OMRGradedRecord = {
      id: recordId,
      templateId: template.id,
      templateTitle: template.title,
      examId: linkedExam?.id || pair.examId || undefined,
      studentName: ed.studentName.trim() || (ed.sbd ? `Thí sinh SBD ${ed.sbd}` : 'Chưa xác định'),
      sbd: ed.sbd.trim(),
      className: ed.className.trim() || selectedClass,
      examCode: ed.examCode.trim() || pair.examCode || '101',
      part1Results: calc.p1Results,
      part2Results: calc.p2Results,
      part3ShortResults: [],
      part1Score: calc.p1Score,
      part1Max: p1MaxScore,
      part2Score: calc.p2Score,
      part2Max: p2MaxScore,
      part3ShortScore: 0,
      part3ShortMax: 0,
      part3EssayScore: calc.p3Score,
      part3Max: p3MaxScore,
      totalScore: calc.totalScore,
      maxScore: calc.maxScore,
      correctCount: calc.correctCount,
      wrongCount: calc.wrongCount,
      blankCount: calc.blankCount,
      multipleCount: calc.multipleCount,
      ambiguousCount: calc.ambiguousCount,
      needsReview: false,
      hasImage: Boolean(pair.frontPage?.warpedPreviewDataUrl || pair.frontPage?.annotatedPreviewDataUrl),
      gradingMode: 'omr_camera',
      gradedBy: graderName,
      notes: [
        `Mẫu gốc mau de-trang.pdf · Phiếu ${pair.sheetUid}`,
        pair.pairStatus === 'paired' ? 'Đã ghép 2 mặt' : '1 mặt',
        ed.notes,
      ]
        .filter(Boolean)
        .join(' | '),
      createdAt: now,
      updatedAt: now,
    };

    setIsSavingOne(true);
    try {
      const imgUrl = pair.frontPage?.annotatedPreviewDataUrl || pair.frontPage?.warpedPreviewDataUrl;
      await onSaveResult(
        record,
        imgUrl ? { dataUrl: imgUrl, width: 920, height: 1300 } : null
      );
      setEditsByPair((prev) => ({
        ...prev,
        [pair.pairId]: { ...prev[pair.pairId], savedRecordId: recordId },
      }));
      setStatusBanner({
        type: 'ok',
        text: `Đã xác nhận & lưu điểm "${record.studentName}" (${record.totalScore}/${record.maxScore}đ) vào EduTest.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Lỗi khi lưu kết quả.',
      });
    } finally {
      setIsSavingOne(false);
    }
  };

  const activePair = pairedSheets.find((p) => p.pairId === activePairId) || pairedSheets[0] || null;
  const activeEdit = activePair ? editsByPair[activePair.pairId] : null;
  const activeCalc = activePair ? computeScoreForPair(activePair) : null;

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-teal-950 to-slate-900 text-white rounded-2xl p-4 sm:p-5 border border-teal-500/30 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-teal-500/20 border border-teal-400/40 text-teal-200 text-[11px] font-bold">
              GIỮ NGUYÊN 100% MẪU GỐC PDF
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[11px] font-bold">
              2 mặt A4 · 12 TN + 16 ý Đ/S + Tự luận
            </span>
          </div>
          <h3 className="text-lg font-extrabold tracking-tight">
            Nhận dạng OMR &amp; Chấm thi tự động trên <span className="text-teal-300">mau de-trang.pdf</span>
          </h3>
          <p className="text-xs text-slate-300 max-w-2xl">
            Gắn 4 dấu vuông chuẩn góc, thanh phân biệt Mặt 1/2 – 2/2 và QR định danh ở vùng lề trắng — không thay đổi bất kỳ dòng kẻ, bảng biểu hay font chữ nào của mẫu gốc.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 bg-white/10 p-1 rounded-xl shrink-0">
          {[
            { id: 'print' as const, label: '1. In đề & Mã đề', icon: Printer },
            { id: 'scan' as const, label: '2. Quét Camera / PDF', icon: Camera },
            { id: 'review' as const, label: `3. Duyệt & Chấm (${pairedSheets.length})`, icon: Eye },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setInnerTab(t.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  innerTab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {statusBanner && (
        <div
          className={`p-3 px-4 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            statusBanner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : statusBanner.type === 'warn'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{statusBanner.text}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ==================== TAB 1: PRINT & EXAM CODES ==================== */}
      {innerTab === 'print' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left Controls */}
          <div className="xl:col-span-5 space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-2xs">
              <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <QrCode className="w-4 h-4 text-teal-600" />
                <span>Cấu hình in trên mẫu gốc 2 mặt A4</span>
              </h4>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPrintMode('clean_master')}
                  className={`p-2.5 rounded-xl border text-left text-xs cursor-pointer transition-colors ${
                    printMode === 'clean_master'
                      ? 'border-teal-600 bg-teal-50 text-teal-900'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-bold">Mẫu gốc sạch + Dấu OMR</div>
                  <div className="text-[11px] opacity-80">Giữ nguyên từng pixel PDF gốc</div>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintMode('exam_overlay')}
                  className={`p-2.5 rounded-xl border text-left text-xs cursor-pointer transition-colors ${
                    printMode === 'exam_overlay'
                      ? 'border-teal-600 bg-teal-50 text-teal-900'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-bold">Chèn đề thi vào mẫu gốc</div>
                  <div className="text-[11px] opacity-80">Khít đúng 2 trang A4, không trang 3</div>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Mã đề xuất PDF</span>
                  <select
                    value={printCodeChoice}
                    onChange={(e) => setPrintCodeChoice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold text-slate-800 bg-white"
                  >
                    {template.examCodes.map((v) => (
                      <option key={v.code} value={v.code}>
                        Mã đề {v.code}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Số bộ in (mỗi bộ 2 mặt)</span>
                  <input
                    type="number"
                    min={1}
                    max={40}
                    value={copyCount}
                    onChange={(e) => setCopyCount(Math.max(1, Math.min(40, Number(e.target.value) || 1)))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold text-slate-800"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-600">12 TN (điểm)</span>
                  <input
                    type="number"
                    step="0.25"
                    value={p1MaxScore}
                    onChange={(e) => setP1MaxScore(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-600">16 ý Đ/S (đ)</span>
                  <input
                    type="number"
                    step="0.25"
                    value={p2MaxScore}
                    onChange={(e) => setP2MaxScore(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-600">Tự luận (đ)</span>
                  <input
                    type="number"
                    step="0.25"
                    value={p3MaxScore}
                    onChange={(e) => setP3MaxScore(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-bold"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between text-xs bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
                <span className="text-slate-600 font-medium">Cách tính điểm Đúng/Sai:</span>
                <select
                  value={p2ScoringMode}
                  onChange={(e) => setP2ScoringMode(e.target.value as 'equal' | 'moet_2025')}
                  className="font-bold text-slate-900 bg-transparent outline-none cursor-pointer"
                >
                  <option value="equal">Đều nhau (0,25đ/ý đúng)</option>
                  <option value="moet_2025">Lũy tiến BGD 2025</option>
                </select>
              </div>

              <div className="flex items-center justify-between text-xs font-bold text-slate-800 px-1">
                <span>Tổng thang điểm:</span>
                <span className="text-teal-700 text-sm">
                  {(p1MaxScore + p2MaxScore + p3MaxScore).toFixed(2)} điểm
                </span>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={isExportingPdf}
                  onClick={handleExportStampedPdf}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isExportingPdf ? <RefreshCw className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
                  <span>Xuất PDF chuẩn mẫu gốc (2 mặt A4)</span>
                </button>
                <a
                  href={MAU_DE_PDF_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="py-2.5 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Xem file gốc</span>
                </a>
              </div>
            </div>

            {/* Exam Code Shuffling Manager */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-2xs">
              <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-amber-600" />
                <span>Quản lý mã đề &amp; đáp án ({template.examCodes.length})</span>
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {template.examCodes.map((v) => (
                  <button
                    key={v.code}
                    type="button"
                    onClick={() => setPrintCodeChoice(v.code)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                      printCodeChoice === v.code
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {v.code}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={3}
                  placeholder="Mã mới (vd: 105)"
                  value={newCodeText}
                  onChange={(e) => setNewCodeText(e.target.value.replace(/\D/g, ''))}
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-mono font-bold"
                />
                <button
                  type="button"
                  onClick={handleAddShuffledCode}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tạo &amp; đảo mã đề</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Mỗi mã đề tự động gắn vào QR code trên cả mặt trước và mặt sau. Khi đảo đề từ đề thi EduTest, đáp án chuẩn tự khớp 1:1.
              </p>
            </div>
          </div>

          {/* Right Live Preview with Exact Coordinate Overlay */}
          <div className="xl:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewSide(1)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    previewSide === 1 ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Mặt trước (1/2)
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewSide(2)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    previewSide === 2 ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Mặt sau (2/2)
                </button>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showOverlayGrid}
                  onChange={(e) => setShowOverlayGrid(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Hiện bản đồ tọa độ OMR (48 TN + 32 Đ/S + Dấu góc + QR)</span>
              </label>
            </div>

            <div className="bg-slate-100 rounded-xl p-3 flex justify-center overflow-auto max-h-[640px]">
              <div
                className="relative bg-white shadow-md border border-slate-300"
                style={{ width: '100%', maxWidth: 460, aspectRatio: `${MAU_DE_PAGE_W} / ${MAU_DE_PAGE_H}` }}
              >
                {(previewSide === 1 ? pdfPreviewUrls.p1 : pdfPreviewUrls.p2) ? (
                  <img
                    src={(previewSide === 1 ? pdfPreviewUrls.p1 : pdfPreviewUrls.p2) || ''}
                    alt={`Xem trước mẫu gốc mặt ${previewSide}`}
                    className="w-full h-full object-contain block"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                    Đang tải mẫu PDF gốc...
                  </div>
                )}

                {showOverlayGrid && (
                  <svg
                    viewBox={`0 0 ${MAU_DE_PAGE_W} ${MAU_DE_PAGE_H}`}
                    className="absolute inset-0 w-full h-full pointer-events-none"
                  >
                    {/* 4 Corner Bullseyes */}
                    {[MAU_DE_FIDUCIALS.tl, MAU_DE_FIDUCIALS.tr, MAU_DE_FIDUCIALS.br, MAU_DE_FIDUCIALS.bl].map((c, i) => (
                      <g key={i}>
                        <rect
                          x={c.x - MAU_DE_FIDUCIAL_SIZE / 2}
                          y={c.y - MAU_DE_FIDUCIAL_SIZE / 2}
                          width={MAU_DE_FIDUCIAL_SIZE}
                          height={MAU_DE_FIDUCIAL_SIZE}
                          fill="#000000"
                        />
                        <rect x={c.x - 5.4} y={c.y - 5.4} width={10.8} height={10.8} fill="#ffffff" />
                        <rect x={c.x - 2.3} y={c.y - 2.3} width={4.6} height={4.6} fill="#000000" />
                      </g>
                    ))}

                    {/* Orientation & Page Side Bars */}
                    {previewSide === 1 ? (
                      <rect
                        x={MAU_DE_ORIENTATION_BARS.page1Bar.x}
                        y={MAU_DE_ORIENTATION_BARS.yTop}
                        width={MAU_DE_ORIENTATION_BARS.page1Bar.w}
                        height={MAU_DE_ORIENTATION_BARS.height}
                        fill="#000"
                      />
                    ) : (
                      <>
                        <rect
                          x={MAU_DE_ORIENTATION_BARS.page2BarA.x}
                          y={MAU_DE_ORIENTATION_BARS.yTop}
                          width={MAU_DE_ORIENTATION_BARS.page2BarA.w}
                          height={MAU_DE_ORIENTATION_BARS.height}
                          fill="#000"
                        />
                        <rect
                          x={MAU_DE_ORIENTATION_BARS.page2BarB.x}
                          y={MAU_DE_ORIENTATION_BARS.yTop}
                          width={MAU_DE_ORIENTATION_BARS.page2BarB.w}
                          height={MAU_DE_ORIENTATION_BARS.height}
                          fill="#000"
                        />
                      </>
                    )}

                    {/* QR Slot */}
                    <rect
                      x={MAU_DE_QR_BOX.x}
                      y={MAU_DE_QR_BOX.yTop}
                      width={MAU_DE_QR_BOX.size}
                      height={MAU_DE_QR_BOX.size}
                      fill="rgba(13,148,136,0.14)"
                      stroke="#0d9488"
                      strokeWidth={1.5}
                      strokeDasharray="3 2"
                    />
                    <text
                      x={MAU_DE_QR_BOX.x + MAU_DE_QR_BOX.size / 2}
                      y={MAU_DE_QR_BOX.yTop + MAU_DE_QR_BOX.size / 2 + 3}
                      textAnchor="middle"
                      fontSize="9"
                      fontWeight="700"
                      fill="#0f766e"
                    >
                      QR P{previewSide}
                    </text>

                    {/* Exact Measured Bubbles (Page 1 only) */}
                    {previewSide === 1 &&
                      bubbleMap.mcQuestions.flatMap((q) =>
                        q.bubbles.map((b) => (
                          <circle
                            key={`mc-${q.questionNumber}-${b.label}`}
                            cx={b.cxPt}
                            cy={b.cyPt}
                            r={b.rPt + 1}
                            fill="rgba(16,185,129,0.22)"
                            stroke="#059669"
                            strokeWidth={0.9}
                          />
                        ))
                      )}
                    {previewSide === 1 &&
                      bubbleMap.tfQuestions.flatMap((q) =>
                        (['a', 'b', 'c', 'd'] as OMRSubKey[]).flatMap((sk) =>
                          q.subs[sk].map((b) => (
                            <circle
                              key={`tf-${q.questionNumber}-${sk}-${b.label}`}
                              cx={b.cxPt}
                              cy={b.cyPt}
                              r={b.rPt + 1}
                              fill="rgba(59,130,246,0.20)"
                              stroke="#2563eb"
                              strokeWidth={0.9}
                            />
                          ))
                        )
                      )}
                  </svg>
                )}
              </div>
            </div>
            <p className="text-[11px] text-slate-500 text-center">
              Tọa độ gốc đo trực tiếp từ file <strong>mau_de-trang_32982eff.pdf</strong> (595,32 × 841,92 pt) — 4 dấu góc nằm hoàn toàn ở lề trắng (cách mép 5,29 mm ≥ 4,5 mm chuẩn BGD).
            </p>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: SCAN (CAMERA + PDF/IMAGE) ==================== */}
      {innerTab === 'scan' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Camera Mode */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-2xs">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <Camera className="w-4 h-4 text-emerald-600" />
                <span>1. Quét trực tiếp bằng Camera</span>
              </h4>
              {cameraActive ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <CameraOff className="w-3.5 h-3.5" />
                  <span>Tắt camera</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startCamera}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Bật camera</span>
                </button>
              )}
            </div>

            {cameraError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                {cameraError}
              </div>
            )}

            <div className="relative bg-slate-900 rounded-xl overflow-hidden aspect-[3/4] flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
              />
              {!cameraActive && (
                <div className="text-center text-slate-400 text-xs px-6 space-y-2">
                  <Camera className="w-10 h-10 mx-auto opacity-50" />
                  <p>Đặt tờ bài thi A4 trên nền tối, thấy rõ 4 dấu vuông ở 4 góc để tự căn chỉnh phối cảnh.</p>
                </div>
              )}
              {cameraActive && (
                <div className="absolute inset-4 border-2 border-dashed border-emerald-400/70 rounded-lg pointer-events-none" />
              )}
            </div>

            <button
              type="button"
              disabled={!cameraActive}
              onClick={handleCaptureFromCamera}
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
            >
              Chụp &amp; Nhận dạng bài thi (tự đọc QR &amp; căn chỉnh)
            </button>
          </div>

          {/* PDF / Image Batch Upload Mode */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4 shadow-2xs flex flex-col justify-between">
            <div className="space-y-3">
              <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <Upload className="w-4 h-4 text-teal-600" />
                <span>2. Tải PDF nhiều trang / Ảnh JPG, PNG</span>
              </h4>

              <label className="block text-xs space-y-1">
                <span className="font-semibold text-slate-700">Lớp mặc định gán cho bài quét:</span>
                <select
                  value={selectedClass}
                  onChange={(e) => setSelectedClass(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                  <option value="Khác">Khác</option>
                </select>
              </label>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                onChange={(e) => handleUploadFiles(e.target.files)}
                className="hidden"
              />

              <button
                type="button"
                disabled={isScanning}
                onClick={() => fileInputRef.current?.click()}
                className="w-full border-2 border-dashed border-teal-400 bg-teal-50/50 hover:bg-teal-50 rounded-2xl py-10 px-4 text-center space-y-2 cursor-pointer transition-colors"
              >
                {isScanning ? (
                  <RefreshCw className="w-9 h-9 text-teal-600 animate-spin mx-auto" />
                ) : (
                  <Layers className="w-9 h-9 text-teal-600 mx-auto" />
                )}
                <div className="text-sm font-bold text-teal-900">
                  {isScanning ? scanProgress || 'Đang xử lý...' : 'Chọn PDF nhiều trang hoặc nhiều ảnh bài thi'}
                </div>
                <p className="text-xs text-slate-600 max-w-sm mx-auto">
                  Hỗ trợ tải lộn xộn thứ tự trang. Hệ thống tự phân biệt Mặt 1/2 – Mặt 2/2, ghép đôi bằng mã QR, đọc đáp án và phân loại bài cần kiểm tra.
                </p>
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
              <div className="font-bold text-slate-800">Quy trình nhận dạng 6 trạng thái ô tô:</div>
              <div>• <strong>Tô hoàn chỉnh (● / ⓧ / ◉):</strong> Tự chấm điểm khi độ tin cậy cao.</div>
              <div>• <strong>Tô mờ / Chưa đủ / Tẩy sửa / Tô nhiều ô:</strong> Không tự đoán — chuyển thẳng vào danh sách cần GV kiểm tra thủ công.</div>
              <div>• <strong>Không có 4 dấu góc:</strong> Tự fallback đọc theo khung bảng gốc.</div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: REVIEW, OVERRIDE, ESSAY & EXPORT ==================== */}
      {innerTab === 'review' && (
        <div className="space-y-4">
          {/* Export bar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
            <div className="text-xs font-bold text-slate-700">
              Đã ghép <span className="text-teal-700">{pairedSheets.length}</span> bài thi ({scannedPages.length} trang quét) · Đã lưu EduTest:{' '}
              <span className="text-emerald-700">{existingResults.length}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={existingResults.length === 0}
                onClick={() => exportOMRMultiClassWorkbook(existingResults, template)}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Xuất Excel</span>
              </button>
              <button
                type="button"
                disabled={existingResults.length === 0}
                onClick={() => exportBatchResultsReportPdf(existingResults, template)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>Xuất PDF bảng điểm</span>
              </button>
              {scannedPages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setScannedPages([]);
                    setEditsByPair({});
                    setActivePairId(null);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 hover:text-rose-700 text-slate-600 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Xóa danh sách quét</span>
                </button>
              )}
            </div>
          </div>

          {pairedSheets.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500 space-y-2">
              <Layers className="w-10 h-10 mx-auto text-slate-300" />
              <p className="font-semibold">Chưa có bài thi nào được quét.</p>
              <button
                type="button"
                onClick={() => setInnerTab('scan')}
                className="px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold cursor-pointer"
              >
                Chuyển tới Quét Camera / PDF
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              {/* Left list of paired exams */}
              <div className="xl:col-span-4 space-y-2 max-h-[760px] overflow-y-auto pr-1">
                {pairedSheets.map((p) => {
                  const ed = editsByPair[p.pairId];
                  const calc = computeScoreForPair(p);
                  const isAct = activePair?.pairId === p.pairId;
                  return (
                    <button
                      key={p.pairId}
                      type="button"
                      onClick={() => {
                        setActivePairId(p.pairId);
                        setAiEssayNote(null);
                      }}
                      className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer space-y-1.5 ${
                        isAct
                          ? 'bg-teal-50 border-teal-500 shadow-xs'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs text-slate-900 truncate">
                          {ed?.studentName || p.studentName}
                        </span>
                        <span className="text-xs font-extrabold text-teal-700 tabular-nums shrink-0">
                          {calc.totalScore}/{calc.maxScore}đ
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                          Mã đề: {ed?.examCode || p.examCode}
                        </span>
                        {ed?.sbd && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                            SBD: {ed.sbd}
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.5 rounded ${
                            p.pairStatus === 'paired'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {p.pairStatus === 'paired'
                            ? 'Đã ghép 2 mặt'
                            : p.pairStatus === 'front_only'
                            ? 'Thiếu mặt sau'
                            : 'Thiếu mặt trước'}
                        </span>
                        {ed?.savedRecordId && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">
                            Đã lưu
                          </span>
                        )}
                        {calc.needsReview && !ed?.savedRecordId && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800">
                            Cần KT
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Right detailed inspector & editor */}
              {activePair && activeEdit && activeCalc && (
                <div className="xl:col-span-8 bg-white border border-slate-200 rounded-2xl p-4 space-y-4 shadow-2xs">
                  {/* Top student metadata + AI OCR button */}
                  <div className="space-y-1.5 text-xs">
                    <div className="grid grid-cols-12 gap-2">
                      <label className="col-span-12 sm:col-span-5 space-y-1">
                        <span className="font-semibold text-slate-600">Họ và tên</span>
                        <input
                          value={activeEdit.studentName}
                          onChange={(e) =>
                            setEditsByPair((prev) => ({
                              ...prev,
                              [activePair.pairId]: { ...activeEdit, studentName: e.target.value },
                            }))
                          }
                          className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 font-semibold"
                          placeholder="Nhập họ tên..."
                        />
                      </label>
                      <label className="col-span-4 sm:col-span-2 space-y-1">
                        <span className="font-semibold text-slate-600">Lớp</span>
                        <input
                          value={activeEdit.className}
                          onChange={(e) =>
                            setEditsByPair((prev) => ({
                              ...prev,
                              [activePair.pairId]: { ...activeEdit, className: e.target.value },
                            }))
                          }
                          className="w-full min-h-[38px] px-2 py-1.5 rounded-lg border border-slate-200 font-semibold text-center"
                        />
                      </label>
                      <label className="col-span-4 sm:col-span-3 space-y-1">
                        <span className="font-semibold text-slate-600">SBD</span>
                        <input
                          inputMode="numeric"
                          value={activeEdit.sbd}
                          onChange={(e) => {
                            const val = e.target.value;
                            const hit = findStudentBySbd(val);
                            setEditsByPair((prev) => ({
                              ...prev,
                              [activePair.pairId]: {
                                ...activeEdit,
                                sbd: val,
                                ...(hit ? { studentName: hit.fullName, className: hit.className } : {}),
                              },
                            }));
                          }}
                          className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border font-mono font-bold text-center sm:text-left ${
                            activeEdit.sbd.trim() && !findStudentBySbd(activeEdit.sbd)
                              ? 'border-rose-400 bg-rose-50 text-rose-900'
                              : 'border-slate-200'
                          }`}
                          placeholder="6101..9327"
                        />
                      </label>
                      <label className="col-span-4 sm:col-span-2 space-y-1">
                        <span className="font-semibold text-slate-600">Mã đề</span>
                        <select
                          value={activeEdit.examCode}
                          onChange={(e) =>
                            setEditsByPair((prev) => ({
                              ...prev,
                              [activePair.pairId]: { ...activeEdit, examCode: e.target.value },
                            }))
                          }
                          className="w-full min-h-[38px] px-2 py-1.5 rounded-lg border border-slate-200 font-mono font-bold text-center bg-white"
                        >
                          {template.examCodes.map((v) => (
                            <option key={v.code} value={v.code}>
                              {v.code}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    {activeEdit.sbd.trim() && !findStudentBySbd(activeEdit.sbd) && (
                      <span className="block text-[11px] font-bold text-rose-700">
                        ⚠️ SBD "{activeEdit.sbd.trim()}" không có trong danh sách 358 học sinh
                      </span>
                    )}
                  </div>

                  {/* Warnings / Review Reasons */}
                  {activePair.reviewReasons.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1">
                      <div className="font-bold flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>Lưu ý cần kiểm tra thủ công:</span>
                      </div>
                      <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                        {activePair.reviewReasons.map((r, idx) => (
                          <li key={idx}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Image Viewer Toggle + AI Header Button */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-1.5">
                      {[
                        { id: 'front_annotated' as const, label: 'Mặt 1 (Đánh dấu ô)' },
                        { id: 'front_warped' as const, label: 'Mặt 1 (Căn phẳng)' },
                        { id: 'back_essay' as const, label: 'Mặt 2 (Bài tự luận)' },
                      ].map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setViewerSide(v.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                            viewerSide === v.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      disabled={aiBusy !== null || !activePair.frontPage?.studentInfoCropDataUrl}
                      onClick={() => handleAiReadHeader(activePair)}
                      className="px-3 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-bold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      {aiBusy === 'header' ? <RefreshCw className="w-3 h-3 animate-spin" /> : <UserCheck className="w-3.5 h-3.5" />}
                      <span>AI đọc Họ tên / SBD</span>
                    </button>
                  </div>

                  {/* Image Preview */}
                  <div className="bg-slate-100 rounded-xl p-2 flex justify-center max-h-[340px] overflow-auto">
                    {(() => {
                      const imgUrl =
                        viewerSide === 'back_essay'
                          ? activePair.backPage?.essayRegionCropDataUrl || activePair.backPage?.warpedPreviewDataUrl || activePair.backPage?.originalPreviewDataUrl
                          : viewerSide === 'front_warped'
                          ? activePair.frontPage?.warpedPreviewDataUrl
                          : activePair.frontPage?.annotatedPreviewDataUrl || activePair.frontPage?.warpedPreviewDataUrl;
                      return imgUrl ? (
                        <img src={imgUrl} alt="Ảnh bài thi" className="max-w-full rounded-lg border border-slate-300" />
                      ) : (
                        <div className="py-12 text-xs text-slate-500">Không có ảnh cho mặt này.</div>
                      );
                    })()}
                  </div>

                  {/* Editable Part I (12 MC) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900">Phần I — Trắc nghiệm (Câu 1–12)</span>
                      <span className="font-bold text-emerald-700">{activeCalc.p1Score}/{p1MaxScore}đ</span>
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                      {Array.from({ length: 12 }).map((_, idx) => {
                        const q = idx + 1;
                        const reading = activePair.frontPage?.part1Readings[q];
                        const res = activeCalc.p1Results[idx];
                        const val = activeEdit.mcEdits[q];
                        return (
                          <div
                            key={q}
                            className={`p-1.5 rounded-lg border text-[11px] space-y-1 ${
                              res.status === 'correct'
                                ? 'bg-emerald-50 border-emerald-200'
                                : res.status === 'wrong'
                                ? 'bg-rose-50 border-rose-200'
                                : res.status === 'multiple' || res.status === 'ambiguous'
                                ? 'bg-amber-50 border-amber-300'
                                : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            <div className="flex items-center justify-between font-bold">
                              <span>C.{q}</span>
                              {res.correctOption && (
                                <span className="text-[10px] text-blue-700">ĐA:{res.correctOption}</span>
                              )}
                            </div>
                            <div className="grid grid-cols-4 gap-0.5">
                              {(['A', 'B', 'C', 'D'] as OMROptionLetter[]).map((opt) => (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() =>
                                    setEditsByPair((prev) => ({
                                      ...prev,
                                      [activePair.pairId]: {
                                        ...activeEdit,
                                        mcEdits: {
                                          ...activeEdit.mcEdits,
                                          [q]: val === opt ? null : opt,
                                        },
                                      },
                                    }))
                                  }
                                  className={`py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                    val === opt
                                      ? 'bg-slate-900 text-white'
                                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  {opt}
                                </button>
                              ))}
                            </div>
                            {reading && reading.needsManualReview && (
                              <div className="text-[9px] text-amber-800 font-semibold truncate" title={reading.reason}>
                                {ROW_STATE_LABEL[reading.state]}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Editable Part II (13..16 Đ/S) */}
                  <div className="space-y-2 pt-2 border-t border-slate-100">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900">Phần II — Đúng / Sai (Câu 13–16)</span>
                      <span className="font-bold text-emerald-700">{activeCalc.p2Score}/{p2MaxScore}đ</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {[1, 2, 3, 4].map((tf) => (
                        <div key={tf} className="p-2 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
                          <div className="flex justify-between text-xs font-bold">
                            <span>Câu {12 + tf}</span>
                            <span className="text-emerald-700">{activeCalc.p2Results[tf - 1].earnedPoints}đ</span>
                          </div>
                          <div className="grid grid-cols-4 gap-1">
                            {(['a', 'b', 'c', 'd'] as OMRSubKey[]).map((sk) => {
                              const cur = activeEdit.tfEdits[tf]?.[sk];
                              const itRes = activeCalc.p2Results[tf - 1].items[sk];
                              const rawR = activePair.frontPage?.part2Readings[tf]?.[sk];
                              return (
                                <div
                                  key={sk}
                                  className={`p-1 rounded border text-center space-y-1 ${
                                    itRes.status === 'correct'
                                      ? 'bg-emerald-50 border-emerald-200'
                                      : itRes.status === 'wrong'
                                      ? 'bg-rose-50 border-rose-200'
                                      : itRes.status === 'multiple' || itRes.status === 'ambiguous'
                                      ? 'bg-amber-50 border-amber-300'
                                      : 'bg-white border-slate-200'
                                  }`}
                                >
                                  <div className="text-[10px] font-bold">
                                    {sk}) {itRes.correctValue ? `[${itRes.correctValue}]` : ''}
                                  </div>
                                  <div className="flex gap-0.5 justify-center">
                                    {(['Đ', 'S'] as OMRTrueFalseValue[]).map((opt) => (
                                      <button
                                        key={opt}
                                        type="button"
                                        onClick={() =>
                                          setEditsByPair((prev) => ({
                                            ...prev,
                                            [activePair.pairId]: {
                                              ...activeEdit,
                                              tfEdits: {
                                                ...activeEdit.tfEdits,
                                                [tf]: {
                                                  ...activeEdit.tfEdits[tf],
                                                  [sk]: cur === opt ? null : opt,
                                                },
                                              },
                                            },
                                          }))
                                        }
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                          cur === opt
                                            ? 'bg-slate-900 text-white'
                                            : 'bg-slate-100 text-slate-600'
                                        }`}
                                      >
                                        {opt}
                                      </button>
                                    ))}
                                  </div>
                                  {rawR && rawR.needsManualReview && (
                                    <div className="text-[9px] text-amber-800 font-semibold">
                                      {ROW_STATE_LABEL[rawR.state]}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Essay Grading Section */}
                  <div className="space-y-2 pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900">Phần III — Tự luận (Giáo viên quyết định điểm cuối)</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={aiBusy !== null}
                          onClick={() => handleAiSuggestEssay(activePair)}
                          className="px-2.5 py-1 rounded-lg bg-violet-50 hover:bg-violet-100 text-violet-800 border border-violet-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                        >
                          {aiBusy === 'essay' ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                          <span>AI gợi ý điểm tự luận</span>
                        </button>
                        <span className="font-bold text-teal-700">{activeCalc.p3Score}/{p3MaxScore}đ</span>
                      </div>
                    </div>

                    {aiEssayNote && (
                      <div className="p-2.5 rounded-xl bg-violet-50 border border-violet-200 text-violet-900 text-[11px]">
                        <strong>Gợi ý từ AI (tham khảo):</strong> {aiEssayNote}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {essayQuestionsMeta.map((eq) => (
                        <label
                          key={eq.number}
                          className="p-2 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-bold text-slate-800">
                            Câu {eq.number} <span className="text-slate-500 font-normal">(/{eq.maxPoints}đ)</span>
                          </span>
                          <input
                            type="number"
                            step="0.25"
                            min={0}
                            max={eq.maxPoints}
                            value={activeEdit.essayScores[eq.number] ?? 0}
                            onChange={(e) =>
                              setEditsByPair((prev) => ({
                                ...prev,
                                [activePair.pairId]: {
                                  ...activeEdit,
                                  essayScores: {
                                    ...activeEdit.essayScores,
                                    [eq.number]: Math.max(0, Math.min(eq.maxPoints, Number(e.target.value) || 0)),
                                  },
                                },
                              }))
                            }
                            className="w-16 px-2 py-1 rounded border border-slate-300 bg-white font-bold text-right"
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Summary & Save */}
                  <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-sm font-extrabold text-slate-900">
                      TỔNG ĐIỂM:{' '}
                      <span className="text-xl text-teal-700 tabular-nums">
                        {activeCalc.totalScore} / {activeCalc.maxScore}
                      </span>{' '}
                      <span className="text-xs font-normal text-slate-500">
                        (TN: {activeCalc.p1Score} + Đ/S: {activeCalc.p2Score} + TL: {activeCalc.p3Score})
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isSavingOne}
                      onClick={() => handleConfirmAndSave(activePair)}
                      className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
                    >
                      {isSavingOne ? <RefreshCw className="w-4 h-4 animate-spin" /> : activeEdit.savedRecordId ? <CheckCircle2 className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                      <span>{activeEdit.savedRecordId ? 'Cập nhật lại điểm' : 'Xác nhận & Lưu vào EduTest'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
