import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Upload,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Save,
  RotateCcw,
  Flashlight,
  SwitchCamera,
  Eye,
  Volume2,
  VolumeX,
  HelpCircle,
  Check,
  XCircle,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  Layers,
  X,
} from 'lucide-react';
import { PlickersStudent, SchoolClass } from '../../types';
import { findStudentBySbd } from '../../data/students2026Roster';
import {
  OMRGradedRecord,
  OMROptionLetter,
  OMRRowReading,
  OMRScanAnalysis,
  OMRSubKey,
  OMRTemplateConfig,
  OMRTrueFalseValue,
} from '../../types/omr';
import {
  analyzeOMRImageData,
  drawOMROverlayHUD,
} from '../../utils/omrVisionEngine';
import {
  decodeImageBlobToUnifiedPayload,
  extractVideoFrameToUnifiedPayload,
} from '../../utils/omrImagePreprocess';
import {
  classifySupportedFile,
  closePdfDocumentForOMR,
  openPdfDocumentForOMR,
  processImageDataThroughUnifiedOMR,
  renderAndProcessSinglePdfPage,
  suggestOfficialStudentsForSbd,
} from '../../utils/omrBatchProcessor';
import {
  computeOMRScoreBreakdown,
  generateOMRSheetGeometry,
  getObjectiveScoreSummary,
  getPart1ColumnLayout,
  OMRSheetGeometry,
} from '../../utils/omrSheetSpec';
import { OMRColorLegendBar } from './OMRVerificationPanel';
import {
  buildEffectiveAnswersAndStates,
  buildUnifiedOMRStatistics,
  getVerificationKeyPart1,
  getVerificationKeyPart2,
  getVerificationKeyPart3Short,
  mapGradeStatusToSemantic,
  OMR_COLOR_TOKENS,
  OMRChangeLogEntry,
  OMRSelectionTarget,
  OMRVerificationMap,
  serializeOMRTarget,
} from '../../utils/omrGradingUIUtils';
import {
  OMRSheetInteractiveViewer,
  OMRZoomLevel,
} from './OMRSheetInteractiveViewer';
import { OMRVerificationPanel } from './OMRVerificationPanel';
import { getPlickersStudents } from '../../services/db';

interface OMRLiveScannerProps {
  template: OMRTemplateConfig;
  classes: SchoolClass[];
  graderName: string;
  onSaveResult: (
    record: OMRGradedRecord,
    sheetImage: { dataUrl: string; width: number; height: number } | null
  ) => Promise<void>;
}

interface ScanQueueItem {
  id: string;
  label: string;
  analysis: OMRScanAnalysis;
  image: { dataUrl: string; width: number; height: number } | null;
  className: string;
  sbd: string;
  studentName: string;
  examCode: string;
  part1Edits: Record<number, OMROptionLetter | null>;
  part2Edits: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>>;
  part3ShortEdits: Record<number, string>;
  part3EssayScore: number;
  notes: string;
  verificationMap: OMRVerificationMap;
  changeLogs: OMRChangeLogEntry[];
  saved: boolean;
  isBlankPage: boolean;
  needsReview: boolean;
}

export const OMRLiveScanner: React.FC<OMRLiveScannerProps> = ({
  template,
  classes,
  graderName,
  onSaveResult,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastProcessTimeRef = useRef<number>(0);
  const stableHitsRef = useRef<{ signature: string; count: number }>({ signature: '', count: 0 });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState<boolean>(false);
  const [torchOn, setTorchOn] = useState<boolean>(false);
  const [autoLockEnabled, setAutoLockEnabled] = useState<boolean>(true);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);

  const [liveAnalysis, setLiveAnalysis] = useState<OMRScanAnalysis | null>(null);
  const [lockedAnalysis, setLockedAnalysis] = useState<OMRScanAnalysis | null>(null);
  const [capturedImage, setCapturedImage] = useState<{
    dataUrl: string;
    width: number;
    height: number;
  } | null>(null);
  const [previewMode, setPreviewMode] = useState<'overlay' | 'warped' | 'original'>('overlay');
  const [showRecognitionRegions, setShowRecognitionRegions] = useState<boolean>(true);
  const [zoomLevel, setZoomLevel] = useState<OMRZoomLevel>(100);
  const [isUploadingFile, setIsUploadingFile] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const [scanQueue, setScanQueue] = useState<ScanQueueItem[]>([]);
  const [activeQueueIndex, setActiveQueueIndex] = useState<number>(-1);
  const [queueFilter, setQueueFilter] = useState<'ALL' | 'unsaved' | 'needs_review' | 'saved'>('ALL');
  const [isSavingAll, setIsSavingAll] = useState<boolean>(false);

  // Editable teacher-verified fields
  const [selectedClass, setSelectedClass] = useState<string>(classes[0]?.name || 'Khác');
  const [classStudents, setClassStudents] = useState<PlickersStudent[]>([]);
  const [sbdInput, setSbdInput] = useState<string>('');
  const [studentNameInput, setStudentNameInput] = useState<string>('');
  const [examCodeInput, setExamCodeInput] = useState<string>(template.examCodes[0]?.code || '101');
  const [part1Edits, setPart1Edits] = useState<Record<number, OMROptionLetter | null>>({});
  const [part2Edits, setPart2Edits] = useState<
    Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>>
  >({});
  const [part3ShortEdits, setPart3ShortEdits] = useState<Record<number, string>>({});
  const [part3ScoreInput, setPart3ScoreInput] = useState<number>(0);
  const [notesInput, setNotesInput] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);

  // Two-way interactive selection, verification tracking, and change log
  const [verificationMap, setVerificationMap] = useState<OMRVerificationMap>({});
  const [changeLogs, setChangeLogs] = useState<OMRChangeLogEntry[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<OMRSelectionTarget | null>(null);
  const [scrollTriggerSeq, setScrollTriggerSeq] = useState<number>(0);
  const [resultFilter, setResultFilter] = useState<
    'ALL' | 'needs_review' | 'wrong' | 'correct' | 'blank'
  >('ALL');
  const rightItemRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const geometry = useMemo(
    () =>
      generateOMRSheetGeometry({
        schemaVersion: template.schemaVersion,
        sbdDigits: template.sbdDigits,
        examCodeDigits: template.examCodeDigits,
        part1Count: template.part1Count,
        part2Count: template.part2Count,
        part3ShortCount: template.part3ShortCount,
        includePart3Essay: template.includePart3Essay,
        sheetLayout: template.sheetLayout,
      }),
    [
      template.schemaVersion,
      template.sbdDigits,
      template.examCodeDigits,
      template.part1Count,
      template.part2Count,
      template.part3ShortCount,
      template.includePart3Essay,
      template.sheetLayout,
    ]
  );

  useEffect(() => {
    if (
      template.examCodes.length > 0 &&
      !template.examCodes.some((v) => v.code === examCodeInput)
    ) {
      setExamCodeInput(template.examCodes[0].code);
    }
  }, [template.id, template.examCodes, examCodeInput]);

  const resolveDisplayGeometry = (analysis: OMRScanAnalysis | null) => {
    if (analysis?.customGeometry) {
      return analysis.customGeometry as OMRSheetGeometry;
    }
    if (!analysis || (!analysis.detectedSchemaVersion && !analysis.detectedPart1Cols)) {
      return geometry;
    }
    const currentCols: 2 | 4 | 5 =
      geometry.part1Section.columnBoxes.length === 5
        ? 5
        : geometry.part1Section.columnBoxes.length === 2
        ? 2
        : 4;
    const sameSchema =
      !analysis.detectedSchemaVersion ||
      analysis.detectedSchemaVersion === geometry.metaFlags.schemaVersion;
    const sameCols =
      !analysis.detectedPart1Cols || analysis.detectedPart1Cols === currentCols;
    if (sameSchema && sameCols) {
      return geometry;
    }
    return generateOMRSheetGeometry({
      schemaVersion: analysis.detectedSchemaVersion ?? template.schemaVersion,
      sbdDigits: template.sbdDigits,
      examCodeDigits: template.examCodeDigits,
      part1Count: template.part1Count,
      part2Count: template.part2Count,
      part3ShortCount: template.part3ShortCount,
      includePart3Essay: template.includePart3Essay,
      sheetLayout: {
        ...(template.sheetLayout || {}),
        part1Cols: analysis.detectedPart1Cols ?? template.sheetLayout?.part1Cols,
      },
    });
  };

  // Load class student roster for auto SBD -> student name lookup
  useEffect(() => {
    if (!selectedClass || selectedClass === 'Khác') {
      setClassStudents([]);
      return;
    }
    getPlickersStudents(selectedClass)
      .then((list: PlickersStudent[]) => setClassStudents(list))
      .catch(() => setClassStudents([]));
  }, [selectedClass]);

  const activeAnalysis = lockedAnalysis || liveAnalysis;

  const matchedKeyForLive = useMemo(() => {
    const code = lockedAnalysis
      ? examCodeInput
      : activeAnalysis?.examCodeValue && !activeAnalysis.examCodeValue.includes('?')
      ? activeAnalysis.examCodeValue
      : examCodeInput;
    return template.examCodes.find((v) => v.code === code) || template.examCodes[0] || null;
  }, [lockedAnalysis, examCodeInput, activeAnalysis?.examCodeValue, template.examCodes]);

  // Merge raw analysis + teacher edits + explicit verification status (single source of truth)
  const effectiveInputs = useMemo(
    () =>
      buildEffectiveAnswersAndStates({
        template,
        analysis: activeAnalysis,
        locked: Boolean(lockedAnalysis),
        part1Edits,
        part2Edits,
        part3ShortEdits,
        verificationMap,
      }),
    [
      template,
      activeAnalysis,
      lockedAnalysis,
      part1Edits,
      part2Edits,
      part3ShortEdits,
      verificationMap,
    ]
  );

  const effectiveExamCode = lockedAnalysis
    ? examCodeInput
    : activeAnalysis?.examCodeValue && !activeAnalysis.examCodeValue.includes('?')
    ? activeAnalysis.examCodeValue
    : examCodeInput;

  // Compute live or locked score breakdown using preserved grading engine
  const breakdown = useMemo(
    () =>
      computeOMRScoreBreakdown({
        template,
        examCode: effectiveExamCode,
        part1Answers: effectiveInputs.part1Answers,
        part2Answers: effectiveInputs.part2Answers,
        part1States: effectiveInputs.part1States,
        part2States: effectiveInputs.part2States,
        part3ShortAnswers: effectiveInputs.part3ShortAnswers,
        part3ShortReadings: effectiveInputs.part3ShortReadings,
        part3EssayScore: part3ScoreInput,
      }),
    [template, effectiveExamCode, effectiveInputs, part3ScoreInput]
  );

  // Unified statistics synchronized with every card and left-sheet overlay
  const unifiedStats = useMemo(
    () =>
      buildUnifiedOMRStatistics({
        template,
        examCode: effectiveExamCode,
        breakdown,
        analysis: activeAnalysis,
        verificationMap,
        part1Answers: effectiveInputs.part1Answers,
        part2Answers: effectiveInputs.part2Answers,
        part3ShortAnswers: effectiveInputs.part3ShortAnswers,
      }),
    [
      template,
      effectiveExamCode,
      breakdown,
      activeAnalysis,
      verificationMap,
      effectiveInputs,
    ]
  );

  const playBeep = () => {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1174, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.17);
    } catch {
      // ignore autoplay audio errors
    }
  };

  const populateReviewFromAnalysis = (
    analysis: OMRScanAnalysis,
    imgData: { dataUrl: string; width: number; height: number } | null
  ) => {
    setLockedAnalysis(analysis);
    setCapturedImage(imgData);

    const detectedSbd = analysis.sbdValue.replace(/\?/g, '');
    setSbdInput(analysis.sbdValue.includes('?') ? analysis.sbdValue : detectedSbd);

    // Auto lookup student by SBD against official 358-student roster (cross-class) & selected class
    if (detectedSbd && !analysis.sbdValue.includes('?')) {
      const official = findStudentBySbd(detectedSbd);
      if (official) {
        setStudentNameInput(official.fullName);
        if (official.className && classes.some((c) => c.name === official.className)) {
          setSelectedClass(official.className);
        }
      } else if (classStudents.length > 0) {
        const found = classStudents.find(
          (st) =>
            (st.sbd || st.studentCode)?.trim() === detectedSbd ||
            String(st.cardId).padStart(template.sbdDigits, '0') === detectedSbd
        );
        if (found) {
          setStudentNameInput(found.displayName);
        }
      }
    } else {
      setStudentNameInput('');
    }

    if (analysis.examCodeValue && !analysis.examCodeValue.includes('?')) {
      setExamCodeInput(analysis.examCodeValue);
    }

    const p1: Record<number, OMROptionLetter | null> = {};
    for (let q = 1; q <= template.part1Count; q++) {
      const r = analysis.part1Readings[q];
      p1[q] = r?.state === 'selected' || r?.state === 'ambiguous' ? r.value : null;
    }
    setPart1Edits(p1);

    const p2: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>> = {};
    for (let q = 1; q <= template.part2Count; q++) {
      const blk = analysis.part2Readings[q];
      p2[q] = {
        a: blk?.a?.state === 'selected' || blk?.a?.state === 'ambiguous' ? blk.a.value : null,
        b: blk?.b?.state === 'selected' || blk?.b?.state === 'ambiguous' ? blk.b.value : null,
        c: blk?.c?.state === 'selected' || blk?.c?.state === 'ambiguous' ? blk.c.value : null,
        d: blk?.d?.state === 'selected' || blk?.d?.state === 'ambiguous' ? blk.d.value : null,
      };
    }
    setPart2Edits(p2);

    const p3Short: Record<number, string> = {};
    const p3ShortCount = Math.max(0, template.part3ShortCount || 0);
    for (let q = 1; q <= p3ShortCount; q++) {
      p3Short[q] = analysis.part3ShortReadings?.[q]?.recognizedText ?? '';
    }
    setPart3ShortEdits(p3Short);

    setPart3ScoreInput(0);
    setNotesInput('');
    setVerificationMap({});
    setChangeLogs([]);
    setResultFilter('ALL');
    setZoomLevel(100);
    setShowRecognitionRegions(true);
    setSelectedTarget(null);
  };

  const stopCamera = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setTorchOn(false);
    setTorchSupported(false);
  };

  const startCamera = async (targetFacing: 'environment' | 'user' = facingMode) => {
    stopCamera();
    setCameraError(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Trình duyệt không hỗ trợ Camera trực tiếp (hoặc kết nối không phải HTTPS). Hãy dùng nút Tải ảnh phiếu bên cạnh.'
      );
      return;
    }

    const constraintsList: MediaStreamConstraints[] = [
      {
        video: {
          facingMode: { ideal: targetFacing },
          width: { ideal: 1920 },
          height: { ideal: 1440 },
        },
        audio: false,
      },
      {
        video: {
          facingMode: { ideal: targetFacing },
          width: { ideal: 1600 },
          height: { ideal: 1200 },
        },
        audio: false,
      },
      { video: { facingMode: targetFacing }, audio: false },
      { video: true, audio: false },
    ];

    let stream: MediaStream | null = null;
    let lastErr: any = null;
    for (const c of constraintsList) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(c);
        if (stream) break;
      } catch (err) {
        lastErr = err;
      }
    }

    if (!stream) {
      const name = lastErr?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError(
          'Bạn đã từ chối quyền Camera. Trên iPhone Safari: vào biểu tượng aA hoặc Cài đặt > Safari > Camera để cho phép, hoặc chọn ảnh từ Thư viện.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCameraError('Không tìm thấy thiết bị Camera. Hãy dùng chức năng tải ảnh phiếu từ máy.');
      } else {
        setCameraError(
          `Không thể mở Camera (${lastErr?.message || 'Lỗi không xác định'}). Hãy thử tải ảnh chụp phiếu.`
        );
      }
      return;
    }

    streamRef.current = stream;
    const track = stream.getVideoTracks()[0];
    if (track && typeof track.getCapabilities === 'function') {
      const caps: any = track.getCapabilities();
      setTorchSupported(Boolean(caps?.torch));
    }

    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      try {
        await videoRef.current.play();
      } catch (playErr) {
        console.warn('Video play note:', playErr);
      }
    }

    setCameraActive(true);
    setLockedAnalysis(null);
    stableHitsRef.current = { signature: '', count: 0 };
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  // Continuous live frame processing loop
  useEffect(() => {
    if (!cameraActive) return;
    let cancelled = false;

    const tick = (now: number) => {
      if (cancelled) return;
      const video = videoRef.current;
      const overlay = overlayCanvasRef.current;

      if (video && overlay && video.readyState >= 2 && video.videoWidth > 0) {
        // Match overlay pixel size to video display dimensions
        if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
          overlay.width = video.videoWidth;
          overlay.height = video.videoHeight;
        }
        const overlayCtx = overlay.getContext('2d');

        // Throttle CV analysis to ~8 FPS (every 125ms) so iPhone stays cool & responsive
        if (now - lastProcessTimeRef.current >= 125 && !lockedAnalysis) {
          lastProcessTimeRef.current = now;

          if (!workCanvasRef.current) {
            workCanvasRef.current = document.createElement('canvas');
          }
          const work = workCanvasRef.current;
          const maxSide = 960;
          const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
          const w = Math.max(160, Math.round(video.videoWidth * scale));
          const h = Math.max(160, Math.round(video.videoHeight * scale));
          if (work.width !== w || work.height !== h) {
            work.width = w;
            work.height = h;
          }

          const wCtx = work.getContext('2d', { willReadFrequently: true });
          if (wCtx) {
            wCtx.drawImage(video, 0, 0, w, h);
            const imgData = wCtx.getImageData(0, 0, w, h);
            const analysis = analyzeOMRImageData(imgData, template, {
              generateWarpedPreview: false,
            });
            setLiveAnalysis(analysis);

            if (overlayCtx) {
              const liveCode =
                analysis.examCodeValue && !analysis.examCodeValue.includes('?')
                  ? analysis.examCodeValue
                  : examCodeInput;
              const liveKey =
                template.examCodes.find((v) => v.code === liveCode) || matchedKeyForLive;
              drawOMROverlayHUD(
                overlayCtx,
                overlay.width,
                overlay.height,
                analysis,
                resolveDisplayGeometry(analysis),
                liveKey
              );
            }

            // Stabilization auto-lock check -> capture high-res 1600px frame via unified pipeline
            if (autoLockEnabled && analysis.detected && !analysis.quality.isBlurry) {
              const sig = buildAnalysisSignature(
                analysis,
                template.part1Count,
                template.part2Count,
                template.part3ShortCount || 0
              );
              if (sig === stableHitsRef.current.signature) {
                stableHitsRef.current.count += 1;
              } else {
                stableHitsRef.current = { signature: sig, count: 1 };
              }

              if (stableHitsRef.current.count >= 2) {
                const hiResPayload = extractVideoFrameToUnifiedPayload(video, 1600);
                if (hiResPayload) {
                  const unified = processImageDataThroughUnifiedOMR(hiResPayload.imageData, template, {
                    recordId: `omr_${Date.now()}`,
                    defaultClassName: selectedClass,
                    graderName,
                    rosterStudents: classStudents,
                    hasPreviewImage: Boolean(hiResPayload.previewImage.dataUrl),
                    sourceLabel: 'Camera trực tiếp',
                    generateWarpedPreview: true,
                  });
                  playBeep();
                  setPreviewMode('overlay');
                  populateReviewFromAnalysis(unified.analysis, hiResPayload.previewImage);
                }
                stableHitsRef.current = { signature: '', count: 0 };
              }
            } else if (!analysis.detected) {
              stableHitsRef.current = { signature: '', count: 0 };
            }
          }
        } else if (overlayCtx && lockedAnalysis) {
          drawOMROverlayHUD(
            overlayCtx,
            overlay.width,
            overlay.height,
            lockedAnalysis,
            resolveDisplayGeometry(lockedAnalysis),
            matchedKeyForLive
          );
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [cameraActive, lockedAnalysis, template, geometry, autoLockEnabled, matchedKeyForLive, examCodeInput, selectedClass, graderName, classStudents]);

  const handleManualSnapshot = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;

    const payload = extractVideoFrameToUnifiedPayload(video, 1600);
    if (!payload) return;

    const unified = processImageDataThroughUnifiedOMR(payload.imageData, template, {
      recordId: `omr_${Date.now()}`,
      defaultClassName: selectedClass,
      graderName,
      rosterStudents: classStudents,
      hasPreviewImage: Boolean(payload.previewImage.dataUrl),
      sourceLabel: 'Chụp camera',
      generateWarpedPreview: true,
    });

    if (unified.analysis.detected) {
      playBeep();
    }
    setPreviewMode('overlay');
    populateReviewFromAnalysis(unified.analysis, payload.previewImage);
  };

  const buildQueueItemFromOutput = (
    id: string,
    label: string,
    unified: ReturnType<typeof processImageDataThroughUnifiedOMR>,
    previewImage: { dataUrl: string; width: number; height: number } | null
  ): ScanQueueItem => {
    const official =
      unified.sbd && !unified.sbd.includes('?') ? findStudentBySbd(unified.sbd) : null;
    const resolvedClass =
      official?.className && classes.some((c) => c.name === official.className)
        ? official.className
        : selectedClass;
    const resolvedName = official
      ? official.fullName
      : unified.studentName && unified.studentName !== 'Chưa xác định'
      ? unified.studentName
      : '';
    return {
      id,
      label,
      analysis: unified.analysis,
      image: previewImage,
      className: resolvedClass,
      sbd: unified.sbd || unified.analysis.sbdValue || '',
      studentName: resolvedName,
      examCode:
        unified.examCode ||
        (unified.analysis.examCodeValue && !unified.analysis.examCodeValue.includes('?')
          ? unified.analysis.examCodeValue
          : template.examCodes[0]?.code || '101'),
      part1Edits: unified.part1Edits,
      part2Edits: unified.part2Edits,
      part3ShortEdits: unified.part3ShortEdits,
      part3EssayScore: 0,
      notes: '',
      verificationMap: {},
      changeLogs: [],
      saved: false,
      isBlankPage: unified.isBlankPage,
      needsReview: unified.status === 'needs_review',
    };
  };

  const applyQueueItemToEditor = (item: ScanQueueItem) => {
    setLockedAnalysis(item.analysis);
    setCapturedImage(item.image);
    setSelectedClass(item.className);
    setSbdInput(item.sbd);
    setStudentNameInput(item.studentName);
    setExamCodeInput(item.examCode);
    setPart1Edits(item.part1Edits);
    setPart2Edits(item.part2Edits);
    setPart3ShortEdits(item.part3ShortEdits);
    setPart3ScoreInput(item.part3EssayScore);
    setNotesInput(item.notes);
    setVerificationMap(item.verificationMap);
    setChangeLogs(item.changeLogs);
    setResultFilter('ALL');
    setZoomLevel(100);
    setShowRecognitionRegions(true);
    setSelectedTarget(null);
    setPreviewMode(item.analysis.annotatedOverlayDataUrl ? 'overlay' : 'original');
  };

  const syncCurrentEditorToQueue = (baseQueue: ScanQueueItem[], idx: number): ScanQueueItem[] => {
    if (idx < 0 || idx >= baseQueue.length || !lockedAnalysis) return baseQueue;
    return baseQueue.map((it, i) =>
      i !== idx
        ? it
        : {
            ...it,
            className: selectedClass,
            sbd: sbdInput,
            studentName: studentNameInput,
            examCode: examCodeInput,
            part1Edits,
            part2Edits,
            part3ShortEdits,
            part3EssayScore: part3ScoreInput,
            notes: notesInput,
            verificationMap,
            changeLogs,
          }
    );
  };

  const handleSelectQueueItem = (targetIdx: number) => {
    if (targetIdx < 0 || targetIdx >= scanQueue.length) return;
    if (targetIdx === activeQueueIndex) return;
    const synced = syncCurrentEditorToQueue(scanQueue, activeQueueIndex);
    setScanQueue(synced);
    setActiveQueueIndex(targetIdx);
    applyQueueItemToEditor(synced[targetIdx]);
  };

  const handleClearQueue = () => {
    setScanQueue([]);
    setActiveQueueIndex(-1);
    setQueueFilter('ALL');
    handleResetScan();
  };

  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (fileList.length === 0) return;

    setCameraError(null);
    setSaveBanner(null);
    setIsUploadingFile(true);
    stopCamera();

    try {
      // Single non-PDF image: keep ultra-fast direct single-sheet review
      if (fileList.length === 1 && classifySupportedFile(fileList[0].name, fileList[0].type) === 'image') {
        const file = fileList[0];
        const payload = await decodeImageBlobToUnifiedPayload(file, 1600);
        const unified = processImageDataThroughUnifiedOMR(payload.imageData, template, {
          recordId: `omr_${Date.now()}`,
          defaultClassName: selectedClass,
          graderName,
          rosterStudents: classStudents,
          hasPreviewImage: Boolean(payload.previewImage.dataUrl),
          sourceLabel: file.name,
          generateWarpedPreview: true,
        });

        if (unified.analysis.detected) {
          playBeep();
        }
        setScanQueue([]);
        setActiveQueueIndex(-1);
        setPreviewMode(unified.analysis.annotatedOverlayDataUrl ? 'overlay' : 'original');
        populateReviewFromAnalysis(unified.analysis, payload.previewImage);
        return;
      }

      // Multiple images and/or multi-page PDF(s): process into interactive class queue
      const newItems: ScanQueueItem[] = [];
      let totalTasks = 0;
      const pdfDocs: Array<{ file: File; doc: Awaited<ReturnType<typeof openPdfDocumentForOMR>>['pdfDoc']; numPages: number }> = [];

      for (const f of fileList) {
        const kind = classifySupportedFile(f.name, f.type);
        if (kind === 'pdf') {
          setUploadProgress({ done: 0, total: 1, label: `Đang mở PDF "${f.name}"...` });
          const opened = await openPdfDocumentForOMR(f);
          pdfDocs.push({ file: f, doc: opened.pdfDoc, numPages: opened.numPages });
          totalTasks += opened.numPages;
        } else if (kind === 'image') {
          totalTasks += 1;
        }
      }

      if (totalTasks === 0) {
        setCameraError('Không tìm thấy file ảnh (.jpg, .png, .webp) hoặc .pdf hợp lệ.');
        return;
      }

      let doneCount = 0;
      const pdfMap = new Map(pdfDocs.map((p) => [p.file, p]));

      for (const f of fileList) {
        const kind = classifySupportedFile(f.name, f.type);
        if (kind === 'pdf') {
          const entry = pdfMap.get(f);
          if (!entry) continue;
          try {
            for (let pageNo = 1; pageNo <= entry.numPages; pageNo++) {
              setUploadProgress({
                done: doneCount,
                total: totalTasks,
                label: `Đang chấm trang ${pageNo}/${entry.numPages} (${f.name})...`,
              });
              // Yield briefly so mobile browser stays responsive
              await new Promise((r) => setTimeout(r, 0));
              const { output, previewImage } = await renderAndProcessSinglePdfPage(
                entry.doc,
                pageNo,
                template,
                {
                  recordId: `omr_${Date.now()}_${doneCount}`,
                  defaultClassName: selectedClass,
                  graderName,
                  rosterStudents: classStudents,
                  sourceLabel: `${f.name} · Tr.${pageNo}`,
                  generateWarpedPreview: true,
                }
              );
              if (!output.isBlankPage) {
                newItems.push(
                  buildQueueItemFromOutput(
                    `q_${Date.now()}_${doneCount}_${Math.random().toString(36).slice(2, 5)}`,
                    `Tr.${pageNo}`,
                    output,
                    previewImage
                  )
                );
              }
              doneCount += 1;
            }
          } finally {
            await closePdfDocumentForOMR(entry.doc);
          }
        } else if (kind === 'image') {
          setUploadProgress({
            done: doneCount,
            total: totalTasks,
            label: `Đang chấm ảnh ${doneCount + 1}/${totalTasks} (${f.name})...`,
          });
          await new Promise((r) => setTimeout(r, 0));
          const payload = await decodeImageBlobToUnifiedPayload(f, 1600);
          const unified = processImageDataThroughUnifiedOMR(payload.imageData, template, {
            recordId: `omr_${Date.now()}_${doneCount}`,
            defaultClassName: selectedClass,
            graderName,
            rosterStudents: classStudents,
            hasPreviewImage: Boolean(payload.previewImage.dataUrl),
            sourceLabel: f.name,
            generateWarpedPreview: true,
          });
          newItems.push(
            buildQueueItemFromOutput(
              `q_${Date.now()}_${doneCount}_${Math.random().toString(36).slice(2, 5)}`,
              f.name.replace(/\.[^/.]+$/, '').slice(0, 16),
              unified,
              payload.previewImage
            )
          );
          doneCount += 1;
        }
      }

      if (newItems.length === 0) {
        setCameraError('Tất cả các trang trong file đều là trang trắng hoặc không hợp lệ.');
        return;
      }

      playBeep();
      setScanQueue(newItems);
      setQueueFilter('ALL');
      setActiveQueueIndex(0);
      applyQueueItemToEditor(newItems[0]);
      const reviewCnt = newItems.filter((i) => i.needsReview).length;
      setSaveBanner(
        `Đã quét xong ${newItems.length} bài thi (${newItems.length - reviewCnt} bài hợp lệ · ${reviewCnt} bài cần kiểm tra). Chạm từng bài để xem hoặc nhấn "Lưu tất cả bài hợp lệ".`
      );
    } catch (err: any) {
      setCameraError(err?.message || 'Không thể xử lý ảnh / PDF phiếu OMR.');
    } finally {
      setIsUploadingFile(false);
      setUploadProgress(null);
    }
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track || !torchSupported) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next } as any] });
      setTorchOn(next);
    } catch (err) {
      console.warn('Torch toggle note:', err);
    }
  };

  const handleResetScan = () => {
    setLockedAnalysis(null);
    setCapturedImage(null);
    setStudentNameInput('');
    setSbdInput('');
    setPart3ShortEdits({});
    setNotesInput('');
    setVerificationMap({});
    setChangeLogs([]);
    setSelectedTarget(null);
    setResultFilter('ALL');
    setZoomLevel(100);
    stableHitsRef.current = { signature: '', count: 0 };
  };

  // Two-way selection handlers
  const handleSelectTargetFromRight = (target: OMRSelectionTarget) => {
    setSelectedTarget(target);
    if (zoomLevel === 100) {
      setZoomLevel(150);
    }
    setScrollTriggerSeq((s) => s + 1);
  };

  const handleSelectTargetFromLeftSheet = (target: OMRSelectionTarget) => {
    setSelectedTarget(target);
    // Ensure target is visible in right list even if a status filter was active
    setResultFilter('ALL');
    const key = serializeOMRTarget(target);
    requestAnimationFrame(() => {
      const el =
        rightItemRefs.current[key] ||
        (target.section === 'part2' ? rightItemRefs.current[`p2:${target.questionNumber}`] : null);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const appendChangeLog = (
    targetKey: string,
    targetLabel: string,
    action: 'confirm' | 'edit',
    fromLabel: string,
    toLabel: string
  ) => {
    const timeStr = new Date().toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setChangeLogs((prev) => [
      {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        targetKey,
        targetLabel,
        action,
        fromLabel,
        toLabel,
        timestamp: timeStr,
      },
      ...prev,
    ]);
  };

  const handleVerifyPart1 = (
    q: number,
    value: OMROptionLetter | null,
    action: 'confirm' | 'edit'
  ) => {
    if (!lockedAnalysis) return;
    const raw = lockedAnalysis.part1Readings?.[q];
    const vKey = getVerificationKeyPart1(q);
    const prevDisp =
      part1Edits[q] ||
      (raw?.state === 'multiple' || raw?.state === 'ambiguous'
        ? `${raw.state === 'multiple' ? 'Tô nhiều' : 'Cần KT'} (${raw.candidates.join('/') || '?'})`
        : 'Trống');
    const nextDisp = value || 'Bỏ trống';

    setPart1Edits((prev) => ({ ...prev, [q]: value }));
    setVerificationMap((prev) => ({
      ...prev,
      [vKey]: {
        source: action === 'edit' ? 'teacher_edited' : 'teacher_verified',
        verifiedValue: value,
        previousAutoValue: raw?.value || null,
        previousAutoState: raw?.state || 'blank',
        verifiedAt: new Date().toISOString(),
      },
    }));
    appendChangeLog(vKey, `Phần I · Câu ${q}`, action, prevDisp, nextDisp);
  };

  const handleVerifyPart2Sub = (
    q: number,
    subKey: OMRSubKey,
    value: OMRTrueFalseValue | null,
    action: 'confirm' | 'edit'
  ) => {
    if (!lockedAnalysis) return;
    const raw = lockedAnalysis.part2Readings?.[q]?.[subKey];
    const vKey = getVerificationKeyPart2(q, subKey);
    const currentVal = part2Edits[q]?.[subKey] ?? null;
    const prevDisp =
      currentVal ||
      (raw?.state === 'multiple' || raw?.state === 'ambiguous'
        ? `Cần KT (${raw.candidates.join('/') || '?'})`
        : 'Trống');
    const nextDisp = value || 'Bỏ trống';

    setPart2Edits((prev) => ({
      ...prev,
      [q]: {
        ...(prev[q] || { a: null, b: null, c: null, d: null }),
        [subKey]: value,
      },
    }));
    setVerificationMap((prev) => ({
      ...prev,
      [vKey]: {
        source: action === 'edit' ? 'teacher_edited' : 'teacher_verified',
        verifiedValue: value,
        previousAutoValue: raw?.value || null,
        previousAutoState: raw?.state || 'blank',
        verifiedAt: new Date().toISOString(),
      },
    }));
    appendChangeLog(vKey, `Phần II · Câu ${q} ý ${subKey}`, action, prevDisp, nextDisp);
  };

  const handleVerifyPart3Short = (
    q: number,
    value: string,
    action: 'confirm' | 'edit'
  ) => {
    if (!lockedAnalysis) return;
    const raw = lockedAnalysis.part3ShortReadings?.[q];
    const vKey = getVerificationKeyPart3Short(q);
    const prevVal = part3ShortEdits[q] ?? raw?.recognizedText ?? '';
    setPart3ShortEdits((prev) => ({ ...prev, [q]: value }));
    setVerificationMap((prev) => ({
      ...prev,
      [vKey]: {
        source: action === 'edit' ? 'teacher_edited' : 'teacher_verified',
        verifiedValue: value.trim() || null,
        previousAutoValue: raw?.recognizedText || null,
        previousAutoState: raw?.state || 'blank',
        verifiedAt: new Date().toISOString(),
      },
    }));
    appendChangeLog(
      vKey,
      `Phần III · Câu ${q}`,
      action,
      prevVal || 'Trống',
      value.trim() || 'Bỏ trống'
    );
  };

  const handleJumpToNextPending = () => {
    if (unifiedStats.pendingTargets.length === 0) return;
    const currKey = serializeOMRTarget(selectedTarget);
    const currIdx = unifiedStats.pendingTargets.findIndex(
      (t) => serializeOMRTarget(t) === currKey
    );
    const nextTarget =
      unifiedStats.pendingTargets[(currIdx + 1) % unifiedStats.pendingTargets.length];
    setResultFilter('ALL');
    handleSelectTargetFromRight(nextTarget);
    const nextKey = serializeOMRTarget(nextTarget);
    requestAnimationFrame(() => {
      const el =
        rightItemRefs.current[nextKey] ||
        (nextTarget.section === 'part2'
          ? rightItemRefs.current[`p2:${nextTarget.questionNumber}`]
          : null);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const handleSaveConfirmedResult = async () => {
    setIsSaving(true);
    setSaveBanner(null);
    try {
      const now = new Date().toISOString();
      const record: OMRGradedRecord = {
        id: `omr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        templateId: template.id,
        templateTitle: template.title,
        examId: template.linkedExamId,
        studentName: studentNameInput.trim() || `Thí sinh SBD ${sbdInput || '---'}`,
        sbd: sbdInput.trim(),
        className: selectedClass,
        examCode: examCodeInput.trim(),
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
        needsReview: breakdown.needsReview,
        hasImage: Boolean(capturedImage?.dataUrl),
        gradedBy: graderName,
        notes: notesInput.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      };

      await onSaveResult(record, capturedImage);

      if (scanQueue.length > 0 && activeQueueIndex >= 0) {
        const synced = syncCurrentEditorToQueue(scanQueue, activeQueueIndex).map((it, idx) =>
          idx === activeQueueIndex ? { ...it, saved: true, needsReview: false } : it
        );
        setScanQueue(synced);
        const nextUnsavedIdx = synced.findIndex((it, idx) => !it.saved && idx > activeQueueIndex);
        const fallbackUnsavedIdx =
          nextUnsavedIdx >= 0 ? nextUnsavedIdx : synced.findIndex((it) => !it.saved);

        if (fallbackUnsavedIdx >= 0) {
          setSaveBanner(
            `Đã lưu bài của ${record.studentName} (${record.totalScore}/${record.maxScore}đ). Chuyển sang bài ${fallbackUnsavedIdx + 1}/${synced.length}!`
          );
          setActiveQueueIndex(fallbackUnsavedIdx);
          applyQueueItemToEditor(synced[fallbackUnsavedIdx]);
        } else {
          setSaveBanner(
            `Đã lưu xong tất cả ${synced.length} bài thi! Bài cuối: ${record.studentName} (${record.totalScore}/${record.maxScore}đ).`
          );
        }
      } else {
        setSaveBanner(
          `Đã lưu bài của ${record.studentName} (${record.totalScore}/${record.maxScore}đ). Sẵn sàng quét phiếu tiếp theo!`
        );
        handleResetScan();
      }
    } catch (err: any) {
      setCameraError(err?.message || 'Lỗi khi lưu kết quả OMR.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAllValidQueueItems = async () => {
    if (scanQueue.length === 0) return;
    setIsSavingAll(true);
    setCameraError(null);
    try {
      const synced = syncCurrentEditorToQueue(scanQueue, activeQueueIndex);
      const targets = synced
        .map((item, idx) => ({ item, idx }))
        .filter(({ item }) => !item.saved && !item.needsReview && item.analysis.detected);

      if (targets.length === 0) {
        setCameraError(
          'Chưa có bài hợp lệ (không cần kiểm tra) nào để lưu tự động. Hãy kiểm tra và lưu từng bài cần rà soát.'
        );
        return;
      }

      const savedIdSet = new Set<string>();
      for (let i = 0; i < targets.length; i++) {
        const { item } = targets[i];
        const eff = buildEffectiveAnswersAndStates({
          template,
          analysis: item.analysis,
          locked: true,
          part1Edits: item.part1Edits,
          part2Edits: item.part2Edits,
          part3ShortEdits: item.part3ShortEdits,
          verificationMap: item.verificationMap,
        });
        const bd = computeOMRScoreBreakdown({
          template,
          examCode: item.examCode,
          part1Answers: eff.part1Answers,
          part2Answers: eff.part2Answers,
          part1States: eff.part1States,
          part2States: eff.part2States,
          part3ShortAnswers: eff.part3ShortAnswers,
          part3ShortReadings: eff.part3ShortReadings,
          part3EssayScore: item.part3EssayScore,
        });
        const now = new Date().toISOString();
        const record: OMRGradedRecord = {
          id: `omr_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          templateId: template.id,
          templateTitle: template.title,
          examId: template.linkedExamId,
          studentName: item.studentName.trim() || `Thí sinh SBD ${item.sbd || '---'}`,
          sbd: item.sbd.trim(),
          className: item.className,
          examCode: item.examCode.trim(),
          part1Results: bd.part1Results,
          part2Results: bd.part2Results,
          part3ShortResults: bd.part3ShortResults,
          part1Score: bd.part1Score,
          part1Max: bd.part1Max,
          part2Score: bd.part2Score,
          part2Max: bd.part2Max,
          part3ShortScore: bd.part3ShortScore,
          part3ShortMax: bd.part3ShortMax,
          part3EssayScore: bd.part3EssayScore,
          part3Max: bd.part3Max,
          totalScore: bd.totalScore,
          maxScore: bd.maxScore,
          correctCount: bd.correctCount,
          wrongCount: bd.wrongCount,
          blankCount: bd.blankCount,
          multipleCount: bd.multipleCount,
          ambiguousCount: bd.ambiguousCount,
          needsReview: bd.needsReview,
          hasImage: Boolean(item.image?.dataUrl),
          gradedBy: graderName,
          notes: item.notes.trim() || `Quét PDF/Nhiều ảnh (${item.label})`,
          createdAt: now,
          updatedAt: now,
        };
        await onSaveResult(record, item.image);
        savedIdSet.add(item.id);
      }

      const nextQueue = synced.map((it) =>
        savedIdSet.has(it.id) ? { ...it, saved: true } : it
      );
      setScanQueue(nextQueue);
      setSaveBanner(`Đã lưu thành công ${savedIdSet.size} bài hợp lệ lên hệ thống & đồng bộ đám mây!`);
      const firstUnsaved = nextQueue.findIndex((it) => !it.saved);
      if (firstUnsaved >= 0) {
        setActiveQueueIndex(firstUnsaved);
        applyQueueItemToEditor(nextQueue[firstUnsaved]);
      }
    } catch (err: any) {
      setCameraError(err?.message || 'Lỗi khi lưu hàng loạt kết quả OMR.');
    } finally {
      setIsSavingAll(false);
    }
  };

  const renderPart1StatusClass = (status: string) => {
    const sem = mapGradeStatusToSemantic(status as any);
    return OMR_COLOR_TOKENS[sem].cardClass;
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left Zone: Live Camera Viewfinder + Real-Time HUD */}
      <div className="lg:col-span-6 space-y-3">
        {/* Camera Control Toolbar */}
        <div className="bg-white border border-slate-200 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
          <div className="flex flex-wrap items-center gap-2">
            {!cameraActive ? (
              <button
                type="button"
                onClick={() => startCamera(facingMode)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer shadow-xs"
              >
                <Camera className="w-4 h-4" />
                <span>Bật Camera Chấm Trực Tiếp</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCamera}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <CameraOff className="w-4 h-4" />
                <span>Tắt Camera</span>
              </button>
            )}

            <button
              type="button"
              disabled={isUploadingFile}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
              title="Chọn 1 ảnh, nhiều ảnh cùng lúc, hoặc 1 file PDF chứa tất cả bài thi của lớp"
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span>
                {isUploadingFile
                  ? uploadProgress
                    ? `Đang chấm ${uploadProgress.done}/${uploadProgress.total}...`
                    : 'Đang xử lý...'
                  : 'Tải ảnh / Nhiều ảnh / PDF'}
              </span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf,.pdf"
              multiple
              onChange={handleImageFileUpload}
              className="hidden"
            />
          </div>

          <div className="flex items-center gap-1.5">
            {cameraActive && (
              <button
                type="button"
                onClick={() => {
                  const next = facingMode === 'environment' ? 'user' : 'environment';
                  setFacingMode(next);
                  startCamera(next);
                }}
                className="min-h-[40px] min-w-[40px] p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer flex items-center justify-center"
                title="Đổi camera trước/sau"
              >
                <SwitchCamera className="w-4 h-4" />
              </button>
            )}
            {torchSupported && (
              <button
                type="button"
                onClick={toggleTorch}
                className={`min-h-[40px] min-w-[40px] p-2 rounded-xl cursor-pointer flex items-center justify-center ${
                  torchOn ? 'bg-amber-400 text-slate-950' : 'bg-slate-100 text-slate-700'
                }`}
                title="Bật/tắt đèn flash"
              >
                <Flashlight className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className="min-h-[40px] min-w-[40px] p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer flex items-center justify-center"
              title="Âm báo khi chốt phiếu"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-600" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Auto-lock & iPhone Safari tip bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-600">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoLockEnabled}
              onChange={(e) => setAutoLockEnabled(e.target.checked)}
              className="w-4 h-4 accent-emerald-600 rounded"
            />
            <span className="font-semibold text-slate-700">
              Tự động chốt &amp; chấm ngay khi bắt nét ổn định
            </span>
          </label>
          {activeAnalysis && (
            <span className="tabular-nums text-[11px] text-slate-500">
              {activeAnalysis.processingMs} ms · Góc:{' '}
              {activeAnalysis.quadCorners
                ? 4
                : Math.min(4, activeAnalysis.markerCentersFound)}
              /4
            </span>
          )}
        </div>

        {cameraError && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{cameraError}</span>
          </div>
        )}

        {saveBanner && (
          <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{saveBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setSaveBanner(null)}
              className="text-emerald-700 hover:text-emerald-950 font-bold cursor-pointer shrink-0"
            >
              Đóng
            </button>
          </div>
        )}

        {/* Batch Processing Progress Bar (PDF / Multi-Image) */}
        {uploadProgress && (
          <div className="p-3 rounded-2xl bg-indigo-50 border border-indigo-200 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2 font-bold text-indigo-900">
              <span className="inline-flex items-center gap-2 truncate">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-600 shrink-0" />
                <span className="truncate">{uploadProgress.label}</span>
              </span>
              <span className="tabular-nums shrink-0">
                {uploadProgress.done}/{uploadProgress.total}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-indigo-200/70 overflow-hidden">
              <div
                className="h-full bg-indigo-600 rounded-full transition-all"
                style={{
                  width: `${
                    uploadProgress.total > 0
                      ? Math.min(100, Math.round((uploadProgress.done / uploadProgress.total) * 100))
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Multi-Sheet Class Queue Navigator (Mobile-First Touch Targets) */}
        {scanQueue.length > 0 && (() => {
          const savedCnt = scanQueue.filter((i) => i.saved).length;
          const validUnsavedCnt = scanQueue.filter(
            (i) => !i.saved && !i.needsReview && i.analysis.detected
          ).length;
          const reviewCnt = scanQueue.filter((i) => !i.saved && i.needsReview).length;
          const filteredQueue = scanQueue
            .map((item, idx) => ({ item, idx }))
            .filter(({ item }) => {
              if (queueFilter === 'unsaved') return !item.saved;
              if (queueFilter === 'needs_review') return item.needsReview && !item.saved;
              if (queueFilter === 'saved') return item.saved;
              return true;
            });

          return (
            <div className="p-3 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-extrabold text-slate-900">
                  <Layers className="w-4 h-4 text-indigo-600" />
                  <span>
                    Danh sách quét ({scanQueue.length} bài)
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                    · Đã lưu {savedCnt}
                  </span>
                  {reviewCnt > 0 && (
                    <span className="text-[11px] font-semibold text-amber-700 tabular-nums">
                      · Cần KT {reviewCnt}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {validUnsavedCnt > 0 && (
                    <button
                      type="button"
                      disabled={isSavingAll}
                      onClick={handleSaveAllValidQueueItems}
                      className="min-h-[34px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        {isSavingAll ? 'Đang lưu...' : `Lưu tất cả hợp lệ (${validUnsavedCnt})`}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleClearQueue}
                    className="min-h-[34px] px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                    title="Đóng danh sách quét hàng loạt"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Đóng</span>
                  </button>
                </div>
              </div>

              {/* Prev / Position / Next row */}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={activeQueueIndex <= 0}
                  onClick={() => handleSelectQueueItem(activeQueueIndex - 1)}
                  className="min-h-[40px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-800 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Trước</span>
                </button>
                <div className="text-center min-w-0">
                  <span className="font-extrabold text-slate-900 tabular-nums">
                    Bài {activeQueueIndex + 1} / {scanQueue.length}
                  </span>
                  {scanQueue[activeQueueIndex] && (
                    <span className="block text-[11px] text-slate-500 truncate">
                      {scanQueue[activeQueueIndex].label}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={activeQueueIndex >= scanQueue.length - 1}
                  onClick={() => handleSelectQueueItem(activeQueueIndex + 1)}
                  className="min-h-[40px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-800 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <span>Tiếp</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Quick filter chips */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {([
                  { id: 'ALL', label: `Tất cả (${scanQueue.length})` },
                  { id: 'unsaved', label: `Chưa lưu (${scanQueue.length - savedCnt})` },
                  { id: 'needs_review', label: `Cần KT (${reviewCnt})` },
                  { id: 'saved', label: `Đã lưu (${savedCnt})` },
                ] as const).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setQueueFilter(chip.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap cursor-pointer ${
                      queueFilter === chip.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {/* Horizontal scrollable sheet strip */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {filteredQueue.map(({ item, idx }) => {
                  const isActive = idx === activeQueueIndex;
                  const cls = item.saved
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                    : item.needsReview
                    ? 'bg-amber-50 border-amber-400 text-amber-900'
                    : 'bg-white border-slate-200 text-slate-800';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectQueueItem(idx)}
                      className={`shrink-0 px-2.5 py-1.5 rounded-xl border text-left transition-all cursor-pointer min-w-[88px] max-w-[140px] ${cls} ${
                        isActive ? 'ring-2 ring-indigo-600 shadow-xs' : 'hover:border-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[10px] font-bold tabular-nums">
                        <span>#{idx + 1}</span>
                        <span>
                          {item.saved ? 'Đã lưu' : item.needsReview ? 'KT' : 'OK'}
                        </span>
                      </div>
                      <div className="font-mono font-bold text-[11px] truncate">
                        {item.sbd || '---'}
                      </div>
                      <div className="text-[10px] truncate opacity-80">
                        {item.studentName || item.label}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* Left Scanned Sheet Viewer (Interactive 5-Color Overlay + Zoom + Scroll) vs Live Camera Viewfinder */}
        {lockedAnalysis && capturedImage?.dataUrl ? (
          <OMRSheetInteractiveViewer
            analysis={lockedAnalysis}
            geometry={resolveDisplayGeometry(lockedAnalysis)}
            capturedImage={capturedImage}
            breakdown={breakdown}
            verificationMap={verificationMap}
            selectedTarget={selectedTarget}
            onSelectTarget={handleSelectTargetFromLeftSheet}
            previewMode={previewMode}
            onChangePreviewMode={setPreviewMode}
            showRecognitionRegions={showRecognitionRegions}
            onToggleRecognitionRegions={() => setShowRecognitionRegions((s) => !s)}
            onResetScan={handleResetScan}
            zoomLevel={zoomLevel}
            onChangeZoom={setZoomLevel}
            scrollTriggerSeq={scrollTriggerSeq}
          />
        ) : (
          <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 aspect-[3/4] max-h-[640px] w-full flex items-center justify-center shadow-lg">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-contain ${cameraActive && !lockedAnalysis ? 'block' : 'hidden'}`}
            />

            {!cameraActive && !capturedImage && (
              <div className="text-center px-6 space-y-3 text-slate-300">
                <div className="w-14 h-14 rounded-2xl bg-slate-800/90 border border-slate-700 flex items-center justify-center mx-auto">
                  <Camera className="w-7 h-7 text-emerald-400" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-white">Sẵn sàng chấm phiếu trực tiếp</p>
                  <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
                    Mở camera trên điện thoại hoặc máy tính và đưa cả 4 ô vuông định vị góc vào khung hình.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => startCamera('environment')}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Mở Camera ngay</span>
                </button>
              </div>
            )}

            {/* Live HUD Canvas Overlay (exact 1:1 object-contain match with video stream) */}
            {cameraActive && !lockedAnalysis && (
              <canvas
                ref={overlayCanvasRef}
                className="absolute inset-0 w-full h-full object-contain pointer-events-none"
              />
            )}

            {/* Live Floating Score Strip (top overlay inside camera) */}
            {cameraActive && (
              <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2 pointer-events-none">
                <div className="px-3 py-1.5 rounded-xl bg-slate-950/80 backdrop-blur-xs text-white text-xs font-semibold border border-white/15 flex items-center gap-2">
                  {activeAnalysis?.detected ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>
                        Đang nhận diện
                        {activeAnalysis.orientation !== '0' ? ` (Xoay ${activeAnalysis.orientation}°)` : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 text-sky-400 animate-spin shrink-0" />
                      <span>Căn 4 ô vuông góc vào khung</span>
                    </>
                  )}
                </div>

                {activeAnalysis?.detected && (
                  <div className="px-3 py-1.5 rounded-xl bg-emerald-600/95 text-white text-xs font-extrabold shadow-md tabular-nums">
                    {unifiedStats.provisionalScore} / {unifiedStats.maxScore} đ
                  </div>
                )}
              </div>
            )}

            {/* Bottom live diagnostic warning + manual shutter bar */}
            {cameraActive && (
              <div className="absolute bottom-3 inset-x-3 space-y-2">
                {activeAnalysis && (!activeAnalysis.detected || activeAnalysis.quality.warnings.length > 0) && (
                  <div className="px-3 py-2 rounded-xl bg-amber-950/85 backdrop-blur-xs border border-amber-500/40 text-amber-200 text-[11px] font-medium">
                    {activeAnalysis.failureReason || activeAnalysis.quality.warnings[0]}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleManualSnapshot}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-extrabold text-xs shadow-lg flex items-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-4 h-4 text-emerald-600" />
                    <span>Chụp &amp; Chấm ngay</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Zone: Live / Locked Result Verification & Edit Panel */}
      <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {lockedAnalysis ? 'Kiểm tra & Xác nhận Kết quả' : 'Kết quả Nhận diện Trực tiếp'}
            </h3>
            <p className="text-xs text-slate-500">
              Chạm từng câu để phóng to vị trí trên ảnh phiếu bên trái và đối chiếu đáp án chuẩn.
            </p>
          </div>
          <div className="text-right">
            {(() => {
              const obj = getObjectiveScoreSummary(breakdown);
              return (
                <div className="space-y-1">
                  {unifiedStats.hasPendingVerification ? (
                    <div className="text-[11px] font-bold text-amber-700">
                      Trắc nghiệm tạm tính (còn {unifiedStats.needsReviewCount} mục chờ KT)
                    </div>
                  ) : (
                    <div className="text-[11px] font-bold text-emerald-700">
                      Điểm Trắc nghiệm (tính ngay)
                    </div>
                  )}
                  <div className="flex items-baseline justify-end gap-1.5 tabular-nums">
                    <span className={`text-2xl font-black leading-none ${unifiedStats.hasPendingVerification ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {obj.objectiveScore}
                    </span>
                    <span className="text-sm font-semibold text-slate-400">
                      / {obj.objectiveMax}đ TN
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 tabular-nums flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5">
                    {template.part1Count > 0 && <span>P.I: {breakdown.part1Score}đ</span>}
                    {template.part2Count > 0 && <span>· P.II: {breakdown.part2Score}đ</span>}
                    {(template.part3ShortCount || 0) > 0 && <span>· Ngắn: {breakdown.part3ShortScore}đ</span>}
                    {template.includePart3Essay && (
                      <span className="font-bold text-slate-900">
                        · Tổng (cả TL): {obj.totalScore}/{obj.maxScore}đ
                      </span>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>

        {/* Optional Essay Input RIGHT AT TOP (so teacher doesn't have to scroll or wait for essay) */}
        {template.includePart3Essay && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50/70 border border-amber-200 text-xs">
            <div className="min-w-0">
              <span className="font-bold text-amber-950">
                Điểm Tự luận (nhập sau nếu chưa chấm):
              </span>
              <span className="ml-1.5 text-[11px] text-amber-800">
                Tối đa {template.part3MaxScore}đ — tự cộng vào Tổng điểm
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                step={0.25}
                min={0}
                max={template.part3MaxScore}
                value={part3ScoreInput}
                onChange={(e) =>
                  setPart3ScoreInput(
                    Math.max(0, Math.min(template.part3MaxScore, Number(e.target.value) || 0))
                  )
                }
                className="w-20 px-2.5 py-1 rounded-lg border border-amber-300 font-extrabold text-sm text-right tabular-nums bg-white"
              />
              <span className="text-[11px] font-semibold text-amber-900">/ {template.part3MaxScore}đ</span>
            </div>
          </div>
        )}

        {/* Unified 5-Color Summary Counters (Single Source of Truth) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
          <button
            type="button"
            onClick={() => setResultFilter((f) => (f === 'correct' ? 'ALL' : 'correct'))}
            className={`p-2 rounded-xl border transition-all cursor-pointer ${
              resultFilter === 'correct'
                ? 'bg-emerald-100 border-emerald-500 ring-2 ring-emerald-400'
                : 'bg-emerald-50 border-emerald-200 hover:border-emerald-400'
            }`}
          >
            <div className="text-base font-extrabold text-emerald-700 tabular-nums">
              {unifiedStats.correctCount}
            </div>
            <div className="text-[11px] font-semibold text-emerald-800">Đúng (Xanh lá)</div>
          </button>

          <button
            type="button"
            onClick={() => setResultFilter((f) => (f === 'wrong' ? 'ALL' : 'wrong'))}
            className={`p-2 rounded-xl border transition-all cursor-pointer ${
              resultFilter === 'wrong'
                ? 'bg-rose-100 border-rose-500 ring-2 ring-rose-400'
                : 'bg-rose-50 border-rose-200 hover:border-rose-400'
            }`}
          >
            <div className="text-base font-extrabold text-rose-700 tabular-nums">
              {unifiedStats.wrongCount}
            </div>
            <div className="text-[11px] font-semibold text-rose-800">Sai (Đỏ)</div>
          </button>

          <button
            type="button"
            onClick={() => setResultFilter((f) => (f === 'blank' ? 'ALL' : 'blank'))}
            className={`p-2 rounded-xl border transition-all cursor-pointer ${
              resultFilter === 'blank'
                ? 'bg-slate-200 border-slate-500 ring-2 ring-slate-400'
                : 'bg-slate-50 border-slate-200 hover:border-slate-400'
            }`}
          >
            <div className="text-base font-extrabold text-slate-700 tabular-nums">
              {unifiedStats.blankCount}
            </div>
            <div className="text-[11px] font-semibold text-slate-600">Bỏ trống (Xám)</div>
          </button>

          <button
            type="button"
            onClick={() => setResultFilter((f) => (f === 'needs_review' ? 'ALL' : 'needs_review'))}
            className={`p-2 rounded-xl border transition-all cursor-pointer ${
              resultFilter === 'needs_review'
                ? 'bg-amber-100 border-amber-500 ring-2 ring-amber-400'
                : 'bg-amber-50 border-amber-300 hover:border-amber-500'
            }`}
          >
            <div className="text-base font-extrabold text-amber-800 tabular-nums">
              {unifiedStats.needsReviewCount}
            </div>
            <div className="text-[11px] font-semibold text-amber-900">Cần kiểm tra (Vàng)</div>
          </button>
        </div>

        {/* Unified Verification Inspector + Legend + Change History */}
        {activeAnalysis && (
          <OMRVerificationPanel
            locked={Boolean(lockedAnalysis)}
            analysis={activeAnalysis}
            breakdown={breakdown}
            stats={unifiedStats}
            verificationMap={verificationMap}
            changeLogs={changeLogs}
            selectedTarget={selectedTarget}
            onSelectTarget={handleSelectTargetFromRight}
            onJumpToNextPending={handleJumpToNextPending}
            onVerifyPart1={handleVerifyPart1}
            onVerifyPart2Sub={handleVerifyPart2Sub}
            onVerifyPart3Short={handleVerifyPart3Short}
            onSwitchSheetView={
              lockedAnalysis
                ? (mode) => {
                    setPreviewMode(mode);
                    setShowRecognitionRegions(true);
                  }
                : undefined
            }
          />
        )}

        {/* Student Metadata Inputs — Compact Mã đề, WIDE Họ tên học sinh, Mobile-Friendly */}
        {(() => {
          const currentSbdVal = lockedAnalysis ? sbdInput : activeAnalysis?.sbdValue || sbdInput;
          const currentSbdTrim = currentSbdVal.trim();
          const hasUnknownChar = currentSbdTrim.includes('?');
          const exactOfficial =
            currentSbdTrim && !hasUnknownChar ? findStudentBySbd(currentSbdTrim) : null;
          const showNotInRoster = Boolean(
            currentSbdTrim && !hasUnknownChar && !exactOfficial
          );
          const sbdSuggestions =
            currentSbdTrim && !exactOfficial
              ? suggestOfficialStudentsForSbd(currentSbdTrim, activeAnalysis?.sbdDigits, 4)
              : [];

          return (
            <div className="space-y-2">
              <div className="grid grid-cols-12 gap-2 text-xs">
                {/* Lớp: compact */}
                <div className="col-span-4 sm:col-span-2">
                  <label className="block font-semibold text-slate-600 mb-1">Lớp</label>
                  <select
                    value={selectedClass}
                    onChange={(e) => setSelectedClass(e.target.value)}
                    className="w-full min-h-[40px] px-2 py-2 rounded-xl border border-slate-200 font-semibold bg-white"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                    <option value="Khác">Khác</option>
                  </select>
                </div>

                {/* SBD: compact-medium */}
                <div className="col-span-4 sm:col-span-3">
                  <label className="block font-semibold text-slate-600 mb-1 truncate">
                    SBD {activeAnalysis?.sbdNeedsReview ? '(KT)' : ''}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={currentSbdVal}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSbdInput(val);
                      const hit = findStudentBySbd(val);
                      if (hit) {
                        setStudentNameInput(hit.fullName);
                        if (hit.className && classes.some((c) => c.name === hit.className)) {
                          setSelectedClass(hit.className);
                        }
                      }
                    }}
                    placeholder="6101"
                    className={`w-full min-h-[40px] px-2.5 py-2 rounded-xl border font-mono font-bold text-center sm:text-left ${
                      activeAnalysis?.sbdNeedsReview || hasUnknownChar
                        ? 'border-amber-400 bg-amber-50'
                        : showNotInRoster
                        ? 'border-rose-400 bg-rose-50 text-rose-900'
                        : exactOfficial
                        ? 'border-emerald-400 bg-emerald-50/40'
                        : 'border-slate-200'
                    }`}
                  />
                </div>

                {/* Mã đề: compact fit for 3 digits */}
                <div className="col-span-4 sm:col-span-2">
                  <label className="block font-semibold text-slate-600 mb-1 truncate">
                    Mã đề {activeAnalysis?.examCodeNeedsReview ? '(KT)' : ''}
                  </label>
                  <select
                    value={
                      lockedAnalysis
                        ? examCodeInput
                        : activeAnalysis?.examCodeValue && !activeAnalysis.examCodeValue.includes('?')
                        ? activeAnalysis.examCodeValue
                        : examCodeInput
                    }
                    onChange={(e) => setExamCodeInput(e.target.value)}
                    className={`w-full min-h-[40px] px-2 py-2 rounded-xl border font-mono font-bold text-center bg-white ${
                      !breakdown.matchedVariant ? 'border-rose-400 bg-rose-50' : 'border-slate-200'
                    }`}
                  >
                    {template.examCodes.map((v) => (
                      <option key={v.code} value={v.code}>
                        {v.code}
                      </option>
                    ))}
                    {!breakdown.matchedVariant && examCodeInput && (
                      <option value={examCodeInput}>{examCodeInput}</option>
                    )}
                  </select>
                </div>

                {/* Họ tên học sinh: FULL WIDTH on mobile, WIDE 5-col on desktop */}
                <div className="col-span-12 sm:col-span-5">
                  <label className="block font-semibold text-slate-600 mb-1">
                    Họ tên học sinh
                  </label>
                  <input
                    type="text"
                    value={studentNameInput}
                    onChange={(e) => setStudentNameInput(e.target.value)}
                    placeholder="Tự khớp theo SBD hoặc nhập họ tên..."
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 font-semibold text-slate-900"
                  />
                </div>
              </div>

              {showNotInRoster && (
                <p className="text-[11px] font-bold text-rose-700">
                  ⚠️ SBD "{currentSbdTrim}" không có trong danh sách 358 học sinh chính thức.
                </p>
              )}

              {sbdSuggestions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-2 rounded-xl bg-amber-50/80 border border-amber-200 text-[11px]">
                  <span className="font-bold text-amber-900">Gợi ý SBD gần đúng (chạm chọn):</span>
                  {sbdSuggestions.map((stu) => (
                    <button
                      key={stu.sbd}
                      type="button"
                      onClick={() => {
                        setSbdInput(stu.sbd);
                        setStudentNameInput(stu.fullName);
                        if (stu.className && classes.some((c) => c.name === stu.className)) {
                          setSelectedClass(stu.className);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 font-bold text-slate-800 cursor-pointer"
                    >
                      <span className="font-mono text-indigo-700">{stu.sbd}</span> · {stu.fullName} ({stu.className})
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {!breakdown.matchedVariant && (
          <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
            Chưa tìm thấy đáp án cho Mã đề <strong>{examCodeInput}</strong>. Vui lòng chọn đúng mã đề hoặc bổ sung đáp án ở mục Đáp án &amp; Mã đề.
          </div>
        )}

        {/* Filter Indicator Bar */}
        {resultFilter !== 'ALL' && (
          <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-slate-100 text-xs text-slate-700">
            <span>
              Đang lọc nhóm:{' '}
              <strong>
                {resultFilter === 'needs_review'
                  ? 'Cần kiểm tra (Vàng)'
                  : resultFilter === 'wrong'
                  ? 'Sai (Đỏ)'
                  : resultFilter === 'correct'
                  ? 'Đúng (Xanh lá)'
                  : 'Bỏ trống (Xám)'}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => setResultFilter('ALL')}
              className="text-blue-700 font-bold hover:underline cursor-pointer"
            >
              Hiện tất cả
            </button>
          </div>
        )}

        {/* Part I Interactive Answer Grid — EXACT column layout matching the printed sheet! */}
        {template.part1Count > 0 && (() => {
          const colLayout = getPart1ColumnLayout(template);
          const p1ByQ = new Map(breakdown.part1Results.map((r) => [r.questionNumber, r]));
          const opts: OMROptionLetter[] = ['A', 'B', 'C', 'D'];
          const isLocked = Boolean(lockedAnalysis);

          return (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-800">
                  Phần I: Trắc nghiệm ({breakdown.part1Score}/{breakdown.part1Max} đ) ·{' '}
                  <span className="text-emerald-700">
                    Chia đúng {colLayout.activeCols} cột × {colLayout.rowsPerCol} câu như phiếu in
                  </span>
                </span>
                <span className="text-[11px] text-slate-500">
                  Nhấn câu soi phiếu · Chạm A/B/C/D để sửa
                </span>
              </div>

              <OMRColorLegendBar />

              <div
                className={`grid gap-2 max-h-[380px] overflow-y-auto pr-1 ${
                  colLayout.activeCols >= 5
                    ? 'grid-cols-2 sm:grid-cols-5'
                    : colLayout.activeCols === 4
                    ? 'grid-cols-2 sm:grid-cols-4'
                    : 'grid-cols-1 sm:grid-cols-2'
                }`}
              >
                {colLayout.columns.map((col) => {
                  const colItems = col.questionNumbers
                    .map((qn) => p1ByQ.get(qn))
                    .filter((it): it is NonNullable<typeof it> => {
                      if (!it) return false;
                      if (resultFilter === 'ALL') return true;
                      return mapGradeStatusToSemantic(it.status) === resultFilter;
                    });
                  if (resultFilter !== 'ALL' && colItems.length === 0) return null;

                  return (
                    <div
                      key={`p1-col-${col.colIndex}`}
                      className="space-y-1.5 bg-slate-50/80 border border-slate-200 rounded-xl p-1.5"
                    >
                      <div className="text-[10px] font-extrabold text-slate-700 text-center py-0.5 bg-white rounded-lg border border-slate-200/80">
                        Cột {col.colIndex + 1} (C{col.startQ}–{col.endQ})
                      </div>

                      {colItems.map((item) => {
                        const sem = mapGradeStatusToSemantic(item.status);
                        const vEntry = verificationMap[getVerificationKeyPart1(item.questionNumber)];
                        const rawReading = activeAnalysis?.part1Readings?.[item.questionNumber];
                        const rawScannedLabel = rawReading?.value
                          ? rawReading.value
                          : rawReading?.state === 'multiple'
                          ? 'Nhiều'
                          : rawReading?.state === 'ambiguous'
                          ? '?'
                          : '—';
                        const isSelectedTarget =
                          selectedTarget?.section === 'part1' &&
                          selectedTarget.questionNumber === item.questionNumber;

                        return (
                          <div
                            key={`p1-res-${item.questionNumber}`}
                            ref={(el) => {
                              rightItemRefs.current[`p1:${item.questionNumber}`] = el;
                            }}
                            onClick={() =>
                              handleSelectTargetFromRight({
                                section: 'part1',
                                questionNumber: item.questionNumber,
                              })
                            }
                            className={`p-1.5 rounded-xl border text-xs space-y-1 cursor-pointer transition-all ${renderPart1StatusClass(
                              item.status
                            )} ${isSelectedTarget ? 'ring-2 ring-blue-600 shadow-sm' : ''}`}
                          >
                            <div className="flex items-center justify-between font-bold tabular-nums gap-1">
                              <span className="inline-flex items-center gap-0.5 text-[11px]">
                                <span>C.{item.questionNumber}</span>
                                {vEntry && (
                                  <span
                                    title={
                                      vEntry.source === 'teacher_edited'
                                        ? 'Giáo viên đã chỉnh sửa'
                                        : 'Giáo viên đã xác nhận'
                                    }
                                  >
                                    <ShieldCheck className="w-3 h-3 text-blue-700 shrink-0" />
                                  </span>
                                )}
                              </span>
                              <span className={`px-1 py-0.2 rounded text-[9px] font-bold border ${OMR_COLOR_TOKENS[sem].badgeClass}`}>
                                {sem === 'needs_review' && item.status === 'multiple'
                                  ? 'Tô kép'
                                  : OMR_COLOR_TOKENS[sem].shortLabel}
                              </span>
                            </div>

                            <div className="flex items-center justify-between text-[10px] leading-tight">
                              <span className="text-slate-600">
                                Quét: <strong className="text-slate-900">{rawScannedLabel}</strong>
                              </span>
                              {item.correctOption && (
                                <span className="font-bold text-blue-700">
                                  ĐA: {item.correctOption}
                                </span>
                              )}
                            </div>

                            <div className="grid grid-cols-4 gap-0.5">
                              {opts.map((opt) => {
                                const isSel = item.selectedOption === opt;
                                const isKeyOpt = item.correctOption === opt;
                                return (
                                  <button
                                    key={opt}
                                    type="button"
                                    disabled={!isLocked}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleSelectTargetFromRight({
                                        section: 'part1',
                                        questionNumber: item.questionNumber,
                                      });
                                      const nextVal = item.selectedOption === opt ? null : opt;
                                      handleVerifyPart1(item.questionNumber, nextVal, 'edit');
                                    }}
                                    className={`py-0.5 rounded text-[10px] font-bold transition-colors ${
                                      isSel
                                        ? sem === 'correct'
                                          ? 'bg-emerald-700 text-white'
                                          : sem === 'wrong'
                                          ? 'bg-rose-700 text-white'
                                          : 'bg-slate-900 text-white'
                                        : isKeyOpt && sem !== 'correct'
                                        ? 'bg-blue-50 text-blue-800 border-2 border-blue-600'
                                        : 'bg-white/90 text-slate-700 border border-slate-200/80'
                                    } ${isLocked ? 'cursor-pointer hover:opacity-90' : 'cursor-default'}`}
                                    title={
                                      isKeyOpt ? `Đáp án chuẩn: ${opt}` : `Chọn đáp án ${opt}`
                                    }
                                  >
                                    {opt}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* Part II True/False Interactive Grid (Each sub-item a, b, c, d evaluated & colored independently!) */}
        {template.part2Count > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800">
                Phần II: Đúng / Sai ({breakdown.part2Score}/{breakdown.part2Max} đ)
              </span>
              <span className="text-[11px] text-slate-500">
                Mỗi ý a, b, c, d đối chiếu độc lập · Viền xanh dương = ĐA chuẩn
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[260px] overflow-y-auto pr-1">
              {breakdown.part2Results
                .filter((block) => {
                  if (resultFilter === 'ALL') return true;
                  return (['a', 'b', 'c', 'd'] as const).some(
                    (sk) => mapGradeStatusToSemantic(block.items[sk].status) === resultFilter
                  );
                })
                .map((block) => {
                  const isBlockFocused =
                    selectedTarget?.section === 'part2' &&
                    selectedTarget.questionNumber === block.questionNumber;
                  return (
                    <div
                      key={`p2-res-${block.questionNumber}`}
                      ref={(el) => {
                        rightItemRefs.current[`p2:${block.questionNumber}`] = el;
                      }}
                      className={`p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2 text-xs ${
                        isBlockFocused ? 'ring-2 ring-blue-600' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold text-slate-800">
                        <button
                          type="button"
                          onClick={() =>
                            handleSelectTargetFromRight({
                              section: 'part2',
                              questionNumber: block.questionNumber,
                            })
                          }
                          className="hover:text-blue-700 cursor-pointer"
                        >
                          Câu {block.questionNumber}
                        </button>
                        <span className="tabular-nums text-emerald-700">
                          {block.matchedSubCount}/4 ý ({block.earnedPoints}đ)
                        </span>
                      </div>

                      <div className="grid grid-cols-4 gap-1.5">
                        {(['a', 'b', 'c', 'd'] as const).map((sk) => {
                          const it = block.items[sk];
                          const sem = mapGradeStatusToSemantic(it.status);
                          const vEntry =
                            verificationMap[getVerificationKeyPart2(block.questionNumber, sk)];
                          const isSubFocused =
                            isBlockFocused && selectedTarget?.subKey === sk;
                          const matchesFilter =
                            resultFilter === 'ALL' || sem === resultFilter;

                          const nextVal = (): OMRTrueFalseValue | null => {
                            if (it.selectedValue === 'Đ') return 'S';
                            if (it.selectedValue === 'S') return null;
                            return 'Đ';
                          };

                          return (
                            <button
                              key={sk}
                              type="button"
                              ref={(el) => {
                                rightItemRefs.current[`p2:${block.questionNumber}:${sk}`] = el as any;
                              }}
                              onClick={() => {
                                handleSelectTargetFromRight({
                                  section: 'part2',
                                  questionNumber: block.questionNumber,
                                  subKey: sk,
                                });
                                if (lockedAnalysis && isSubFocused) {
                                  handleVerifyPart2Sub(
                                    block.questionNumber,
                                    sk,
                                    nextVal(),
                                    'edit'
                                  );
                                }
                              }}
                              className={`py-1.5 px-1 rounded-lg border text-[11px] font-bold cursor-pointer flex flex-col items-center leading-tight transition-all ${
                                OMR_COLOR_TOKENS[sem].cardClass
                              } ${isSubFocused ? 'ring-2 ring-blue-600' : ''} ${
                                !matchesFilter ? 'opacity-45' : ''
                              }`}
                              title={`Ý ${sk}: HS=${it.selectedValue || 'Trống'} | ĐA chuẩn=${
                                it.correctValue || '--'
                              }. Nhấn để soi, nhấn tiếp để đổi Đ/S/Trống`}
                            >
                              <span className="inline-flex items-center gap-0.5">
                                <span>
                                  {sk}: {it.selectedValue || (sem === 'needs_review' ? '?' : '-')}
                                </span>
                                {vEntry && <ShieldCheck className="w-2.5 h-2.5 text-blue-700" />}
                              </span>
                              {it.correctValue && sem !== 'correct' && (
                                <span className="text-[9px] font-extrabold text-blue-700">
                                  ĐA:{it.correctValue}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* Part III Short Answer Interactive Grid */}
        {(template.part3ShortCount || 0) > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800">
                Phần III: Trả lời ngắn ({breakdown.part3ShortScore}/{breakdown.part3ShortMax} đ)
              </span>
              <span className="text-[11px] text-slate-500">Sửa ký tự nếu nét tô bị mờ</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[210px] overflow-y-auto pr-1">
              {breakdown.part3ShortResults
                .filter((sr) => {
                  if (resultFilter === 'ALL') return true;
                  return mapGradeStatusToSemantic(sr.status) === resultFilter;
                })
                .map((sr) => {
                  const sem = mapGradeStatusToSemantic(sr.status);
                  const isFocused =
                    selectedTarget?.section === 'part3_short' &&
                    selectedTarget.questionNumber === sr.questionNumber;
                  return (
                    <div
                      key={`p3s-res-${sr.questionNumber}`}
                      ref={(el) => {
                        rightItemRefs.current[`p3s:${sr.questionNumber}`] = el;
                      }}
                      onClick={() =>
                        handleSelectTargetFromRight({
                          section: 'part3_short',
                          questionNumber: sr.questionNumber,
                        })
                      }
                      className={`p-2.5 rounded-xl border text-xs space-y-1.5 cursor-pointer ${
                        OMR_COLOR_TOKENS[sem].cardClass
                      } ${isFocused ? 'ring-2 ring-blue-600' : ''}`}
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span className="text-slate-800">Câu {sr.questionNumber}</span>
                        <span className="tabular-nums text-[11px]">
                          {sr.status === 'correct'
                            ? `Đúng (+${sr.earnedPoints}đ)`
                            : sr.status === 'wrong'
                            ? 'Sai'
                            : sr.status === 'manual_pending'
                            ? 'Cần chấm tay'
                            : sr.status === 'ambiguous' || sr.status === 'multiple'
                            ? 'Cần KT'
                            : 'Trống'}
                        </span>
                      </div>
                      {sr.acceptableAnswers[0] && sem !== 'correct' && (
                        <div className="text-[10px] font-bold text-blue-700">
                          ĐA chuẩn: {sr.acceptableAnswers[0]}
                        </div>
                      )}
                      <input
                        type="text"
                        disabled={!lockedAnalysis}
                        value={
                          lockedAnalysis
                            ? part3ShortEdits[sr.questionNumber] ?? sr.enteredAnswer
                            : sr.enteredAnswer
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectTargetFromRight({
                            section: 'part3_short',
                            questionNumber: sr.questionNumber,
                          });
                        }}
                        onChange={(e) =>
                          handleVerifyPart3Short(sr.questionNumber, e.target.value, 'edit')
                        }
                        placeholder="Trống"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-mono font-bold text-slate-900 text-xs disabled:opacity-75"
                      />
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* Essay Manual Score + Save Action */}
        <div className="pt-3 border-t border-slate-100 space-y-3">
          {template.includePart3Essay && (
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <div>
                <span className="font-bold text-slate-800 block">
                  {(template.part3ShortCount || 0) > 0 ? 'Phần IV' : 'Phần III'}: Điểm Tự luận (GV chấm trên giấy)
                </span>
                <span className="text-[11px] text-slate-500">
                  Tối đa {template.part3MaxScore} điểm — tự động cộng vào tổng điểm
                </span>
              </div>
              <input
                type="number"
                step={0.25}
                min={0}
                max={template.part3MaxScore}
                value={part3ScoreInput}
                onChange={(e) =>
                  setPart3ScoreInput(
                    Math.max(0, Math.min(template.part3MaxScore, Number(e.target.value) || 0))
                  )
                }
                className="w-24 px-3 py-2 rounded-xl border border-slate-300 font-extrabold text-sm text-right tabular-nums bg-white"
              />
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={notesInput}
              onChange={(e) => setNotesInput(e.target.value)}
              placeholder="Ghi chú bài chấm (tuỳ chọn)..."
              className="flex-1 px-3 py-2.5 text-xs rounded-xl border border-slate-200"
            />
            <button
              type="button"
              disabled={!lockedAnalysis || isSaving}
              onClick={handleSaveConfirmedResult}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-sm shrink-0"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Đang lưu...' : 'Xác nhận & Lưu kết quả'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

function buildAnalysisSignature(
  analysis: OMRScanAnalysis,
  p1Count: number,
  p2Count: number,
  p3ShortCount = 0
): string {
  const p1 = Array.from({ length: p1Count }, (_, i) => analysis.part1Readings[i + 1]?.value || '_').join('');
  const p2 = Array.from({ length: p2Count }, (_, i) => {
    const r = analysis.part2Readings[i + 1];
    if (!r) return '____';
    return `${r.a?.value || '_'}${r.b?.value || '_'}${r.c?.value || '_'}${r.d?.value || '_'}`;
  }).join('');
  const p3s = Array.from({ length: p3ShortCount }, (_, i) => analysis.part3ShortReadings?.[i + 1]?.recognizedText || '_').join('|');
  return `${analysis.examCodeValue}|${analysis.sbdValue}|${p1}|${p2}|${p3s}`;
}
