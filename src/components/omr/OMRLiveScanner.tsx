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
  XCircle
} from 'lucide-react';
import { PlickersStudent, SchoolClass } from '../../types';
import {
  OMRGradedRecord,
  OMROptionLetter,
  OMRRowReading,
  OMRScanAnalysis,
  OMRSubKey,
  OMRTemplateConfig,
  OMRTrueFalseValue
} from '../../types/omr';
import {
  analyzeOMRImageData,
  compressSheetCanvasToJpeg,
  drawOMROverlayHUD
} from '../../utils/omrVisionEngine';
import {
  computeOMRScoreBreakdown,
  generateOMRSheetGeometry
} from '../../utils/omrSheetSpec';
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
  const [showRectifiedPreview, setShowRectifiedPreview] = useState<boolean>(false);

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
  const [part3ScoreInput, setPart3ScoreInput] = useState<number>(0);
  const [notesInput, setNotesInput] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);

  const geometry = useMemo(
    () =>
      generateOMRSheetGeometry({
        sbdDigits: template.sbdDigits,
        examCodeDigits: template.examCodeDigits,
        part1Count: template.part1Count,
        part2Count: template.part2Count,
        includePart3Essay: template.includePart3Essay,
      }),
    [
      template.sbdDigits,
      template.examCodeDigits,
      template.part1Count,
      template.part2Count,
      template.includePart3Essay,
    ]
  );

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

  // Compute live or locked score breakdown
  const breakdown = useMemo(() => {
    const p1Answers: Record<number, OMROptionLetter | null> = {};
    const p1States: Record<number, { state: 'selected' | 'blank' | 'multiple' | 'ambiguous' }> = {};
    for (let q = 1; q <= template.part1Count; q++) {
      const r = activeAnalysis?.part1Readings?.[q];
      if (lockedAnalysis) {
        p1Answers[q] = part1Edits[q] ?? null;
        p1States[q] = { state: part1Edits[q] ? 'selected' : r?.state || 'blank' };
      } else {
        p1Answers[q] = r?.state === 'selected' ? r.value : null;
        p1States[q] = { state: r?.state || 'blank' };
      }
    }

    const p2Answers: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>> = {};
    const p2States: Record<
      number,
      Record<OMRSubKey, { state: 'selected' | 'blank' | 'multiple' | 'ambiguous' }>
    > = {};
    const subKeys: OMRSubKey[] = ['a', 'b', 'c', 'd'];

    for (let q = 1; q <= template.part2Count; q++) {
      const rBlock = activeAnalysis?.part2Readings?.[q];
      p2Answers[q] = { a: null, b: null, c: null, d: null };
      p2States[q] = {
        a: { state: 'blank' },
        b: { state: 'blank' },
        c: { state: 'blank' },
        d: { state: 'blank' },
      };
      for (const sk of subKeys) {
        const sr = rBlock?.[sk];
        if (lockedAnalysis) {
          p2Answers[q][sk] = part2Edits[q]?.[sk] ?? null;
          p2States[q][sk] = { state: part2Edits[q]?.[sk] ? 'selected' : sr?.state || 'blank' };
        } else {
          p2Answers[q][sk] = sr?.state === 'selected' ? sr.value : null;
          p2States[q][sk] = { state: sr?.state || 'blank' };
        }
      }
    }

    const effectiveCode = lockedAnalysis
      ? examCodeInput
      : activeAnalysis?.examCodeValue && !activeAnalysis.examCodeValue.includes('?')
      ? activeAnalysis.examCodeValue
      : examCodeInput;

    return computeOMRScoreBreakdown({
      template,
      examCode: effectiveCode,
      part1Answers: p1Answers,
      part2Answers: p2Answers,
      part1States: p1States,
      part2States: p2States,
      part3EssayScore: part3ScoreInput,
    });
  }, [
    template,
    activeAnalysis,
    lockedAnalysis,
    part1Edits,
    part2Edits,
    examCodeInput,
    part3ScoreInput,
  ]);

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

    // Auto lookup student by SBD or card number in selected class
    if (detectedSbd && classStudents.length > 0) {
      const found = classStudents.find(
        (st) =>
          st.studentCode?.trim() === detectedSbd ||
          String(st.cardId).padStart(template.sbdDigits, '0') === detectedSbd
      );
      if (found) {
        setStudentNameInput(found.displayName);
      }
    }

    if (analysis.examCodeValue && !analysis.examCodeValue.includes('?')) {
      setExamCodeInput(analysis.examCodeValue);
    }

    const p1: Record<number, OMROptionLetter | null> = {};
    for (let q = 1; q <= template.part1Count; q++) {
      const r = analysis.part1Readings[q];
      p1[q] = r?.state === 'selected' ? r.value : null;
    }
    setPart1Edits(p1);

    const p2: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>> = {};
    for (let q = 1; q <= template.part2Count; q++) {
      const blk = analysis.part2Readings[q];
      p2[q] = {
        a: blk?.a?.state === 'selected' ? blk.a.value : null,
        b: blk?.b?.state === 'selected' ? blk.b.value : null,
        c: blk?.c?.state === 'selected' ? blk.c.value : null,
        d: blk?.d?.state === 'selected' ? blk.d.value : null,
      };
    }
    setPart2Edits(p2);
    setPart3ScoreInput(0);
    setNotesInput('');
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
          height: { ideal: 1080 },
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
              drawOMROverlayHUD(
                overlayCtx,
                overlay.width,
                overlay.height,
                analysis,
                geometry,
                matchedKeyForLive
              );
            }

            // Stabilization auto-lock check
            if (autoLockEnabled && analysis.detected && !analysis.quality.isBlurry) {
              const sig = buildAnalysisSignature(analysis, template.part1Count, template.part2Count);
              if (sig === stableHitsRef.current.signature) {
                stableHitsRef.current.count += 1;
              } else {
                stableHitsRef.current = { signature: sig, count: 1 };
              }

              if (stableHitsRef.current.count >= 2) {
                // Re-run once with warped preview + save high-res compressed image
                const fullAnalysis = analyzeOMRImageData(imgData, template, {
                  generateWarpedPreview: true,
                });
                const compressed = compressSheetCanvasToJpeg(
                  video,
                  video.videoWidth,
                  video.videoHeight,
                  1050,
                  0.74
                );
                playBeep();
                populateReviewFromAnalysis(fullAnalysis, compressed);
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
            geometry,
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
  }, [cameraActive, lockedAnalysis, template, geometry, autoLockEnabled, matchedKeyForLive]);

  const handleManualSnapshot = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;

    const work = workCanvasRef.current || document.createElement('canvas');
    const maxSide = 1280;
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
    work.width = Math.round(video.videoWidth * scale);
    work.height = Math.round(video.videoHeight * scale);
    const ctx = work.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, work.width, work.height);
    const imgData = ctx.getImageData(0, 0, work.width, work.height);
    const analysis = analyzeOMRImageData(imgData, template, { generateWarpedPreview: true });
    const compressed = compressSheetCanvasToJpeg(video, video.videoWidth, video.videoHeight, 1050, 0.74);

    if (analysis.detected) {
      playBeep();
    }
    populateReviewFromAnalysis(analysis, compressed);
  };

  const handleImageFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      const maxSide = 1400;
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const imgData = ctx.getImageData(0, 0, c.width, c.height);
        const analysis = analyzeOMRImageData(imgData, template, { generateWarpedPreview: true });
        const compressed = compressSheetCanvasToJpeg(c, c.width, c.height, 1050, 0.74);
        populateReviewFromAnalysis(analysis, compressed);
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
    e.target.value = '';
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
    setNotesInput('');
    stableHitsRef.current = { signature: '', count: 0 };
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
        part1Score: breakdown.part1Score,
        part1Max: breakdown.part1Max,
        part2Score: breakdown.part2Score,
        part2Max: breakdown.part2Max,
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
      setSaveBanner(`Đã lưu bài của ${record.studentName} (${record.totalScore}/${record.maxScore}đ). Sẵn sàng quét phiếu tiếp theo!`);
      handleResetScan();
    } catch (err: any) {
      setCameraError(err?.message || 'Lỗi khi lưu kết quả OMR.');
    } finally {
      setIsSaving(false);
    }
  };

  const renderPart1StatusClass = (status: string) => {
    switch (status) {
      case 'correct':
        return 'bg-emerald-50 border-emerald-300 text-emerald-800';
      case 'wrong':
        return 'bg-rose-50 border-rose-300 text-rose-800';
      case 'multiple':
        return 'bg-orange-50 border-orange-300 text-orange-800';
      case 'ambiguous':
        return 'bg-amber-50 border-amber-400 text-amber-900';
      default:
        return 'bg-slate-50 border-slate-200 text-slate-500';
    }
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
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-4 h-4 text-indigo-600" />
              <span>Tải ảnh phiếu</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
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
              {activeAnalysis.processingMs} ms · Góc: {activeAnalysis.markerCentersFound}/4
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
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{saveBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setSaveBanner(null)}
              className="text-emerald-700 hover:text-emerald-950 font-bold cursor-pointer"
            >
              Đóng
            </button>
          </div>
        )}

        {/* Camera Viewport with TNMaker-style Overlay Canvas & Instant Score HUD */}
        <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 aspect-[3/4] max-h-[640px] w-full flex items-center justify-center shadow-lg">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
          />

          {/* Show uploaded or captured image when camera is off */}
          {!cameraActive && capturedImage?.dataUrl && (
            <img
              src={showRectifiedPreview && lockedAnalysis?.warpedPreviewDataUrl ? lockedAnalysis.warpedPreviewDataUrl : capturedImage.dataUrl}
              alt="Ảnh phiếu OMR đã chụp"
              className="w-full h-full object-contain bg-slate-950"
            />
          )}

          {!cameraActive && !capturedImage && (
            <div className="text-center px-6 space-y-3 text-slate-300">
              <div className="w-14 h-14 rounded-2xl bg-slate-800/90 border border-slate-700 flex items-center justify-center mx-auto">
                <Camera className="w-7 h-7 text-emerald-400" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-white">Sẵn sàng chấm phiếu trực tiếp</p>
                <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
                  Mở camera trên iPhone Safari hoặc trình duyệt máy tính và đưa cả 4 ô vuông định vị góc vào khung hình.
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

          {/* Live HUD Canvas Overlay */}
          {cameraActive && (
            <canvas
              ref={overlayCanvasRef}
              className="absolute inset-0 w-full h-full object-cover pointer-events-none"
            />
          )}

          {/* Live Floating Score Strip (top overlay inside camera) */}
          {(cameraActive || lockedAnalysis) && (
            <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2 pointer-events-none">
              <div className="px-3 py-1.5 rounded-xl bg-slate-950/80 backdrop-blur-xs text-white text-xs font-semibold border border-white/15 flex items-center gap-2">
                {activeAnalysis?.detected ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>
                      {lockedAnalysis ? 'Đã chốt phiếu' : 'Đang nhận diện'}
                      {activeAnalysis.orientation === '180' ? ' (Xoay 180°)' : ''}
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
                  {breakdown.totalScore} / {breakdown.maxScore} đ
                </div>
              )}
            </div>
          )}

          {/* Bottom live diagnostic warning + manual shutter bar */}
          {(cameraActive || lockedAnalysis) && (
            <div className="absolute bottom-3 inset-x-3 space-y-2">
              {activeAnalysis && (!activeAnalysis.detected || activeAnalysis.quality.warnings.length > 0) && (
                <div className="px-3 py-2 rounded-xl bg-amber-950/85 backdrop-blur-xs border border-amber-500/40 text-amber-200 text-[11px] font-medium">
                  {activeAnalysis.failureReason || activeAnalysis.quality.warnings[0]}
                </div>
              )}

              <div className="flex items-center justify-center gap-2">
                {cameraActive && !lockedAnalysis && (
                  <button
                    type="button"
                    onClick={handleManualSnapshot}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-extrabold text-xs shadow-lg flex items-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-4 h-4 text-emerald-600" />
                    <span>Chụp &amp; Chấm ngay</span>
                  </button>
                )}

                {lockedAnalysis && (
                  <>
                    <button
                      type="button"
                      onClick={handleResetScan}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 text-white font-bold text-xs border border-white/20 flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Quét phiếu khác</span>
                    </button>
                    {lockedAnalysis.warpedPreviewDataUrl && (
                      <button
                        type="button"
                        onClick={() => setShowRectifiedPreview((v) => !v)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600/90 hover:bg-indigo-500 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                        <span>{showRectifiedPreview ? 'Xem ảnh gốc' : 'Xem ảnh căn phẳng'}</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right Zone: Live / Locked Result Verification & Edit Panel */}
      <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {lockedAnalysis ? 'Kiểm tra & Xác nhận Kết quả' : 'Kết quả Nhận diện Trực tiếp'}
            </h3>
            <p className="text-xs text-slate-500">
              Kiểm tra các ô đánh dấu cần rà soát, nhập điểm Tự luận (nếu có) trước khi lưu.
            </p>
          </div>
          <div className="text-right">
            <div className="text-2xl font-black text-emerald-700 tabular-nums leading-none">
              {breakdown.totalScore} <span className="text-sm font-semibold text-slate-400">/ {breakdown.maxScore}</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
              P.I: {breakdown.part1Score}đ · P.II: {breakdown.part2Score}đ
              {template.includePart3Essay ? ` · P.III: ${breakdown.part3EssayScore}đ` : ''}
            </div>
          </div>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-5 gap-2 text-center text-xs">
          <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-base font-extrabold text-emerald-700 tabular-nums">{breakdown.correctCount}</div>
            <div className="text-[11px] font-semibold text-emerald-800">Đúng</div>
          </div>
          <div className="p-2 rounded-xl bg-rose-50 border border-rose-200">
            <div className="text-base font-extrabold text-rose-700 tabular-nums">{breakdown.wrongCount}</div>
            <div className="text-[11px] font-semibold text-rose-800">Sai</div>
          </div>
          <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-base font-extrabold text-slate-700 tabular-nums">{breakdown.blankCount}</div>
            <div className="text-[11px] font-semibold text-slate-600">Bỏ trống</div>
          </div>
          <div className="p-2 rounded-xl bg-orange-50 border border-orange-200">
            <div className="text-base font-extrabold text-orange-700 tabular-nums">{breakdown.multipleCount}</div>
            <div className="text-[11px] font-semibold text-orange-800">Tô nhiều</div>
          </div>
          <div className="p-2 rounded-xl bg-amber-50 border border-amber-300">
            <div className="text-base font-extrabold text-amber-800 tabular-nums">{breakdown.ambiguousCount}</div>
            <div className="text-[11px] font-semibold text-amber-900">Cần KT</div>
          </div>
        </div>

        {/* Student Metadata Inputs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Lớp</label>
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl border border-slate-200 font-semibold bg-white"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
              <option value="Khác">Khác</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              SBD {activeAnalysis?.sbdNeedsReview ? '(Cần KT)' : ''}
            </label>
            <input
              type="text"
              value={lockedAnalysis ? sbdInput : activeAnalysis?.sbdValue || sbdInput}
              onChange={(e) => setSbdInput(e.target.value)}
              placeholder="0001"
              className={`w-full px-2.5 py-2 rounded-xl border font-mono font-bold ${
                activeAnalysis?.sbdNeedsReview
                  ? 'border-amber-400 bg-amber-50'
                  : 'border-slate-200'
              }`}
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Mã đề {activeAnalysis?.examCodeNeedsReview ? '(Cần KT)' : ''}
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
              className={`w-full px-2.5 py-2 rounded-xl border font-mono font-bold bg-white ${
                !breakdown.matchedVariant ? 'border-rose-400 bg-rose-50' : 'border-slate-200'
              }`}
            >
              {template.examCodes.map((v) => (
                <option key={v.code} value={v.code}>
                  {v.code}
                </option>
              ))}
              {!breakdown.matchedVariant && examCodeInput && (
                <option value={examCodeInput}>{examCodeInput} (Chưa có ĐA)</option>
              )}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Họ tên học sinh</label>
            <input
              type="text"
              value={studentNameInput}
              onChange={(e) => setStudentNameInput(e.target.value)}
              placeholder="Nhập hoặc tự khớp SBD"
              className="w-full px-2.5 py-2 rounded-xl border border-slate-200 font-semibold"
            />
          </div>
        </div>

        {!breakdown.matchedVariant && (
          <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
            Chưa tìm thấy đáp án cho Mã đề <strong>{examCodeInput}</strong>. Vui lòng chọn đúng mã đề hoặc bổ sung đáp án ở mục Đáp án &amp; Mã đề.
          </div>
        )}

        {/* Part I Interactive Answer Grid */}
        {template.part1Count > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800">
                Phần I: Trắc nghiệm ({breakdown.part1Score}/{breakdown.part1Max} đ)
              </span>
              <span className="text-[11px] text-slate-500">Chạm ô câu hỏi để sửa nhanh đáp án</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-[280px] overflow-y-auto pr-1">
              {breakdown.part1Results.map((item) => {
                const isLocked = Boolean(lockedAnalysis);
                const opts: OMROptionLetter[] = ['A', 'B', 'C', 'D'];
                return (
                  <div
                    key={`p1-res-${item.questionNumber}`}
                    className={`p-2 rounded-xl border text-xs space-y-1.5 ${renderPart1StatusClass(item.status)}`}
                  >
                    <div className="flex items-center justify-between font-bold tabular-nums">
                      <span>Câu {item.questionNumber}</span>
                      <span className="text-[10px]">
                        {item.status === 'correct'
                          ? 'Đúng'
                          : item.status === 'wrong'
                          ? `Sai (${item.correctOption})`
                          : item.status === 'multiple'
                          ? 'Tô nhiều'
                          : item.status === 'ambiguous'
                          ? 'Cần KT'
                          : 'Trống'}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {opts.map((opt) => {
                        const isSel = item.selectedOption === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={!isLocked}
                            onClick={() =>
                              setPart1Edits((prev) => ({
                                ...prev,
                                [item.questionNumber]: prev[item.questionNumber] === opt ? null : opt,
                              }))
                            }
                            className={`py-1 rounded-md text-[11px] font-bold transition-colors ${
                              isSel
                                ? 'bg-slate-900 text-white'
                                : 'bg-white/80 text-slate-700 border border-slate-200/80'
                            } ${isLocked ? 'cursor-pointer hover:bg-slate-200' : 'cursor-default'}`}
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
          </div>
        )}

        {/* Part II True/False Interactive Grid */}
        {template.part2Count > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800">
                Phần II: Đúng / Sai ({breakdown.part2Score}/{breakdown.part2Max} đ)
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[210px] overflow-y-auto pr-1">
              {breakdown.part2Results.map((block) => (
                <div
                  key={`p2-res-${block.questionNumber}`}
                  className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between font-bold text-slate-800">
                    <span>Câu {block.questionNumber}</span>
                    <span className="tabular-nums text-emerald-700">
                      {block.matchedSubCount}/4 ý ({block.earnedPoints}đ)
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['a', 'b', 'c', 'd'] as const).map((sk) => {
                      const it = block.items[sk];
                      const nextVal = (): OMRTrueFalseValue | null => {
                        if (it.selectedValue === 'Đ') return 'S';
                        if (it.selectedValue === 'S') return null;
                        return 'Đ';
                      };
                      return (
                        <button
                          key={sk}
                          type="button"
                          disabled={!lockedAnalysis}
                          onClick={() =>
                            setPart2Edits((prev) => ({
                              ...prev,
                              [block.questionNumber]: {
                                ...(prev[block.questionNumber] || { a: null, b: null, c: null, d: null }),
                                [sk]: nextVal(),
                              },
                            }))
                          }
                          className={`py-1.5 px-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                            it.status === 'correct'
                              ? 'bg-emerald-100 border-emerald-300 text-emerald-900'
                              : it.status === 'wrong'
                              ? 'bg-rose-100 border-rose-300 text-rose-900'
                              : it.status === 'ambiguous' || it.status === 'multiple'
                              ? 'bg-amber-100 border-amber-400 text-amber-900'
                              : 'bg-white border-slate-200 text-slate-600'
                          }`}
                          title={`Ý ${sk}: nhấn để đổi Đ / S / Trống`}
                        >
                          {sk}: {it.selectedValue || (it.status === 'ambiguous' ? '?' : '-')}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Part III Essay Manual Score + Save Action */}
        <div className="pt-3 border-t border-slate-100 space-y-3">
          {template.includePart3Essay && (
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <div>
                <span className="font-bold text-slate-800 block">
                  Phần III: Điểm Tự luận (GV chấm trên giấy)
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
  p2Count: number
): string {
  const p1 = Array.from({ length: p1Count }, (_, i) => analysis.part1Readings[i + 1]?.value || '_').join('');
  const p2 = Array.from({ length: p2Count }, (_, i) => {
    const r = analysis.part2Readings[i + 1];
    if (!r) return '____';
    return `${r.a?.value || '_'}${r.b?.value || '_'}${r.c?.value || '_'}${r.d?.value || '_'}`;
  }).join('');
  return `${analysis.examCodeValue}|${analysis.sbdValue}|${p1}|${p2}`;
}
