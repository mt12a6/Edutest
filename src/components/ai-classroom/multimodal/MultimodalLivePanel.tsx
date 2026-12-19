import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Lock,
  Play,
  QrCode,
  ShieldCheck,
  Square,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import jsQR from 'jsqr';
import { Question } from '../../../types';
import { AnswerChoice, ResponseSessionRecord, SeatPositionRecord } from '../../../types/aiClassroom';
import {
  DetectedFaceBox,
  FusionPendingReviewItem,
  ImageQualityMetrics,
  MULTIMODAL_DATASET_VERSION,
  MULTIMODAL_MODEL_VERSION,
  MultimodalAnswerRecord,
  QrDetection,
  TrackedHandGesture,
  TrackedPerson,
} from '../../../types/multimodal';
import {
  classifyHandLandmarks,
  TemporalGestureFilter,
} from '../../../utils/handGestureClassifier';
import {
  gradeMultimodalAnswers,
  resolveTeacherReview,
  runMultimodalFusion,
} from '../../../services/multimodalFusionEngine';
import { mapSeatV1ToIdentityV2 } from '../../../services/multimodalMigration';
import {
  exportMultimodalReportExcel,
  getMultimodalAnswers,
  getPendingReviews,
  saveCameraSessionMetadata,
  saveMultimodalAnswers,
  savePendingReview,
} from '../../../services/multimodalDatasetService';

interface MultimodalLivePanelProps {
  session: ResponseSessionRecord | null;
  currentQuestion: Question | null;
  seats: SeatPositionRecord[];
  className: string;
  teacherId: string;
  teacherName: string;
  onOpenQuestion?: () => void;
  onCloseQuestion?: () => void;
}

const CHOICES: AnswerChoice[] = ['A', 'B', 'C', 'D'];
const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';

function analyzeCanvasQuality(ctx: CanvasRenderingContext2D, w: number, h: number): ImageQualityMetrics {
  const sampleW = 64;
  const sampleH = 48;
  const off = document.createElement('canvas');
  off.width = sampleW;
  off.height = sampleH;
  const octx = off.getContext('2d');
  if (!octx) {
    return { brightness: 128, sharpness: 0.7, glareRatio: 0, qualityScore: 0.7, status: 'good', issues: [] };
  }
  octx.drawImage(ctx.canvas, 0, 0, w, h, 0, 0, sampleW, sampleH);
  const data = octx.getImageData(0, 0, sampleW, sampleH).data;
  const gray = new Float32Array(sampleW * sampleH);
  let sum = 0;
  let glare = 0;
  for (let i = 0; i < sampleW * sampleH; i++) {
    const lum = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    gray[i] = lum;
    sum += lum;
    if (lum >= 248) glare += 1;
  }
  const brightness = sum / (sampleW * sampleH);
  const glareRatio = glare / (sampleW * sampleH);

  // Simple Laplacian-like gradient variance for sharpness
  let edgeSum = 0;
  let edgeCount = 0;
  for (let y = 1; y < sampleH - 1; y++) {
    for (let x = 1; x < sampleW - 1; x++) {
      const idx = y * sampleW + x;
      const lap = Math.abs(4 * gray[idx] - gray[idx - 1] - gray[idx + 1] - gray[idx - sampleW] - gray[idx + sampleW]);
      edgeSum += lap;
      edgeCount += 1;
    }
  }
  const sharpness = Math.max(0, Math.min(1, edgeSum / Math.max(1, edgeCount) / 28));

  const issues: ImageQualityMetrics['issues'] = [];
  let score = 1;
  if (brightness < 55) {
    issues.push('TOO_DARK');
    score -= 0.35;
  } else if (brightness > 215) {
    issues.push('OVEREXPOSED');
    score -= 0.25;
  }
  if (sharpness < 0.22) {
    issues.push('BLURRY');
    score -= 0.35;
  }
  if (glareRatio > 0.15) {
    issues.push('GLARE');
    score -= 0.2;
  }
  score = Math.max(0, Math.min(1, score));
  const status = score >= 0.72 ? 'good' : score >= 0.45 ? 'fair' : 'poor';
  return {
    brightness: Math.round(brightness),
    sharpness: Number(sharpness.toFixed(2)),
    glareRatio: Number(glareRatio.toFixed(2)),
    qualityScore: Number(score.toFixed(2)),
    status,
    issues,
  };
}

export const MultimodalLivePanel: React.FC<MultimodalLivePanelProps> = ({
  session,
  currentQuestion,
  seats,
  className,
  teacherName,
  onOpenQuestion,
  onCloseQuestion,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const handModelRef = useRef<any>(null);
  const faceModelRef = useRef<any>(null);
  const tracksRef = useRef<TrackedPerson[]>([]);
  const filterRef = useRef(new TemporalGestureFilter({ windowMs: 1300, minFrames: 4, requiredRatio: 0.68 }));
  const wsRef = useRef<WebSocket | null>(null);
  const lastFusionAtRef = useRef<number>(0);

  const [mode, setMode] = useState<'browser' | 'python_ws'>('browser');
  const [wsUrl, setWsUrl] = useState('ws://localhost:8766');
  const [wsConnected, setWsConnected] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<'connected' | 'reconnecting' | 'disconnected'>('disconnected');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [quality, setQuality] = useState<ImageQualityMetrics | null>(null);
  const [tracks, setTracks] = useState<TrackedPerson[]>([]);
  const [answers, setAnswers] = useState<MultimodalAnswerRecord[]>([]);
  const [reviews, setReviews] = useState<FusionPendingReviewItem[]>([]);
  const [published, setPublished] = useState(false);
  const [showCorrectKey, setShowCorrectKey] = useState(false);
  const [reviewSelections, setReviewSelections] = useState<Record<string, { studentId: string; answer: AnswerChoice }>>({});
  const [camMetaStartedAt, setCamMetaStartedAt] = useState<number | null>(null);
  const [disconnectCount, setDisconnectCount] = useState(0);

  const identities = useMemo(() => seats.map(mapSeatV1ToIdentityV2), [seats]);
  const currentAnswers = useMemo(
    () => (currentQuestion ? answers.filter((a) => a.question_id === currentQuestion.id) : []),
    [answers, currentQuestion]
  );
  const unresolvedReviews = useMemo(
    () => reviews.filter((r) => !r.resolved && (!currentQuestion || r.question_id === currentQuestion.id)),
    [reviews, currentQuestion]
  );

  // Load persisted multimodal answers & pending reviews when session changes
  useEffect(() => {
    if (!session?.id) return;
    let mounted = true;
    getMultimodalAnswers(session.id).then((list) => mounted && setAnswers(list));
    getPendingReviews(session.id).then((list) => mounted && setReviews(list));
    return () => {
      mounted = false;
    };
  }, [session?.id]);

  // Refs for RAF loop
  const answersRef = useRef(answers);
  const sessionRef = useRef(session);
  const questionRef = useRef(currentQuestion);
  const identitiesRef = useRef(identities);
  useEffect(() => { answersRef.current = answers; }, [answers]);
  useEffect(() => { sessionRef.current = session; }, [session]);
  useEffect(() => { questionRef.current = currentQuestion; }, [currentQuestion]);
  useEffect(() => { identitiesRef.current = identities; }, [identities]);

  const stopAll = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setWsConnected(false);
    setCameraStatus('disconnected');
  };

  useEffect(() => {
    return () => stopAll();
  }, []);

  const applyFusionOutput = async (
    result: ReturnType<typeof runMultimodalFusion>
  ) => {
    tracksRef.current = result.updatedTracks;
    setTracks(result.updatedTracks);

    if (result.acceptedAnswers.length > 0) {
      setAnswers((prev) => {
        const next = new Map(prev.map((a) => [a.id, a]));
        for (const a of result.acceptedAnswers) next.set(a.id, a);
        return Array.from(next.values());
      });
      await saveMultimodalAnswers(result.acceptedAnswers);
    }

    if (result.pendingReviews.length > 0) {
      // Deduplicate similar recent review events (within 4s for same reason & track)
      setReviews((prev) => {
        const merged = [...prev];
        for (const rev of result.pendingReviews) {
          const dup = merged.find(
            (e) =>
              !e.resolved &&
              e.reason === rev.reason &&
              e.question_id === rev.question_id &&
              e.track_id === rev.track_id &&
              rev.timestamp - e.timestamp < 4500
          );
          if (!dup) {
            merged.unshift(rev);
            savePendingReview(rev).catch(() => {});
          }
        }
        return merged.slice(0, 60);
      });
    }
  };

  const startBrowserMultimodal = async () => {
    if (!session || !currentQuestion) {
      setNotice('Vui lòng tạo hoặc chọn phiên học AI Classroom ở thanh phía trên trước.');
      return;
    }
    setLoading(true);
    setNotice(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 540 } },
        audio: false,
      });
      streamRef.current = stream;

      // Monitor camera hardware disconnect
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          setCameraStatus('disconnected');
          setDisconnectCount((c) => c + 1);
          setNotice('Camera đã mất kết nối. Hệ thống giữ nguyên các đáp án đã ghi nhận.');
        };
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);

      handModelRef.current = await vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: 6,
      }).catch(() =>
        vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 6,
        })
      );

      // Optional non-biometric face bbox detector
      faceModelRef.current = await vision.FaceDetector.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'CPU' },
        runningMode: 'VIDEO',
      }).catch(() => null);

      const started = Date.now();
      setCamMetaStartedAt(started);
      setCameraStatus('connected');

      await saveCameraSessionMetadata({
        id: `cam_${session.id}_${started}`,
        session_id: session.id,
        class_id: session.classId,
        source_mode: 'browser_multimodal',
        model_version: MULTIMODAL_MODEL_VERSION,
        dataset_version: MULTIMODAL_DATASET_VERSION,
        started_at: started,
        disconnect_count: disconnectCount,
        avg_quality_score: 0.85,
        total_faces_detected_peak: 0,
        total_hands_detected_peak: 0,
        total_pending_reviews: 0,
        status: 'active',
      });

      const loop = () => {
        const video = videoRef.current;
        const canvas = overlayRef.current;
        const curSess = sessionRef.current;
        const curQ = questionRef.current;

        if (!video || !canvas || !streamRef.current || !curSess || !curQ) {
          return;
        }
        if (video.readyState >= 2) {
          const vw = video.videoWidth;
          const vh = video.videoHeight;
          if (canvas.width !== vw) canvas.width = vw;
          if (canvas.height !== vh) canvas.height = vh;
          const ctx = canvas.getContext('2d');
          const now = Date.now();

          if (ctx && now - lastFusionAtRef.current >= 220) {
            lastFusionAtRef.current = now;
            ctx.drawImage(video, 0, 0, vw, vh);
            const qMetrics = analyzeCanvasQuality(ctx, vw, vh);
            setQuality(qMetrics);

            // Detect non-biometric face boxes
            const faces: DetectedFaceBox[] = [];
            if (faceModelRef.current) {
              try {
                const faceRes = faceModelRef.current.detectForVideo(video, now);
                for (const [idx, det] of (faceRes?.detections || []).entries()) {
                  const b = det.boundingBox;
                  if (!b) continue;
                  faces.push({
                    detectionId: `f_${now}_${idx}`,
                    bbox: {
                      xMin: Math.max(0, b.originX / vw),
                      yMin: Math.max(0, b.originY / vh),
                      xMax: Math.min(1, (b.originX + b.width) / vw),
                      yMax: Math.min(1, (b.originY + b.height) / vh),
                    },
                    confidence: det.categories?.[0]?.score ?? 0.8,
                    quality: qMetrics,
                    timestamp: now,
                  });
                }
              } catch {}
            }

            // Detect non-biometric QR badge
            const qrDetections: QrDetection[] = [];
            try {
              const imgData = ctx.getImageData(0, 0, vw, vh);
              const code = jsQR(imgData.data, vw, vh, { inversionAttempts: 'dontInvert' });
              if (code?.data && code.data.startsWith('EDUAIC-')) {
                const loc = code.location;
                qrDetections.push({
                  token: code.data.trim(),
                  centerX: (loc.topLeftCorner.x + loc.bottomRightCorner.x) / (2 * vw),
                  centerY: (loc.topLeftCorner.y + loc.bottomRightCorner.y) / (2 * vh),
                  timestamp: now,
                });
              }
            } catch {}

            // Detect hands + temporal consensus filter
            const hands: TrackedHandGesture[] = [];
            if (handModelRef.current) {
              try {
                const handRes = handModelRef.current.detectForVideo(video, now);
                for (const [idx, lms] of (handRes?.landmarks || []).entries()) {
                  const cls = classifyHandLandmarks(lms, 0.88);
                  const stable = filterRef.current.push(`h_${idx}`, cls, now);
                  const cx = (cls.boundingBox.xMin + cls.boundingBox.xMax) / 2;
                  const cy = (cls.boundingBox.yMin + cls.boundingBox.yMax) / 2;
                  hands.push({
                    handTrackId: `h_${idx}`,
                    bbox: cls.boundingBox,
                    centerX: cx,
                    centerY: cy,
                    fingerCount: stable.isStable ? stable.fingerCount : cls.fingerCount,
                    answer: stable.isStable ? stable.answer : null,
                    gestureConfidence: stable.isStable ? stable.avgConfidence : cls.confidence,
                    isValidHand: stable.isStable && cls.isValidHand,
                    invalidReason: cls.invalidReason,
                    stableFrames: stable.frameCount,
                    timestamp: now,
                  });
                }
              } catch {}
            }

            // Clear overlay & draw clean anonymous bounding boxes (NO labels leaking faces)
            ctx.clearRect(0, 0, vw, vh);
            const fusion = runMultimodalFusion({
              sessionId: curSess.id,
              classId: curSess.classId,
              questionId: curQ.id,
              questionNumber: curQ.questionNumber || curSess.currentQuestionIndex + 1,
              timestamp: now,
              cameraStatus: 'connected',
              imageQuality: qMetrics,
              faces,
              hands,
              qrDetections,
              identities: identitiesRef.current,
              existingTracks: tracksRef.current,
              existingAnswers: answersRef.current,
              sessionStatus: curSess.status,
              allowChangeWhileOpen: curSess.allowChangeWhileOpen,
              minGestureConfidence: curSess.minConfidence || 0.72,
            });

            // Draw anonymous track boxes
            for (const t of fusion.updatedTracks) {
              const x = t.bbox.xMin * vw;
              const y = t.bbox.yMin * vh;
              const bw = (t.bbox.xMax - t.bbox.xMin) * vw;
              const bh = (t.bbox.yMax - t.bbox.yMin) * vh;
              ctx.strokeStyle =
                t.identityStatus === 'qr_verified'
                  ? '#10b981'
                  : t.identityStatus === 'seat_mapped'
                  ? '#3b82f6'
                  : t.identityStatus === 'ambiguous'
                  ? '#f59e0b'
                  : '#94a3b8';
              ctx.lineWidth = 2;
              ctx.strokeRect(x, y, bw, bh);
              ctx.fillStyle = ctx.strokeStyle;
              ctx.font = 'bold 12px sans-serif';
              const tag = t.linkedStudentCode
                ? `${t.linkedStudentCode} (${t.identityMethod})`
                : `Track ${t.trackId.slice(-4)} · Chưa định danh`;
              ctx.fillText(tag, x, Math.max(14, y - 4));
            }

            for (const h of hands) {
              const x = h.bbox.xMin * vw;
              const y = h.bbox.yMin * vh;
              const bw = (h.bbox.xMax - h.bbox.xMin) * vw;
              const bh = (h.bbox.yMax - h.bbox.yMin) * vh;
              ctx.strokeStyle = h.isValidHand ? '#22c55e' : '#f97316';
              ctx.lineWidth = 2;
              ctx.strokeRect(x, y, bw, bh);
              ctx.fillStyle = ctx.strokeStyle;
              ctx.font = 'bold 13px sans-serif';
              ctx.fillText(h.answer ? `${h.fingerCount} ngón → ${h.answer}` : `${h.fingerCount} ngón`, x, Math.max(16, y - 6));
            }

            applyFusionOutput(fusion).catch(() => {});
          }
        }
        rafRef.current = requestAnimationFrame(loop);
      };
      rafRef.current = requestAnimationFrame(loop);
    } catch (err: any) {
      setNotice(err?.message || 'Không thể khởi động camera đa phương thức.');
      setCameraStatus('disconnected');
    } finally {
      setLoading(false);
    }
  };

  const connectPythonWs = () => {
    if (!session || !currentQuestion) {
      setNotice('Vui lòng tạo hoặc chọn phiên học AI Classroom trước.');
      return;
    }
    stopAll();
    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;
      ws.onopen = () => {
        setWsConnected(true);
        setCameraStatus('connected');
        ws.send(JSON.stringify({ type: 'sync_identities', identities }));
        setNotice('Đã kết nối Python Multimodal CV Service.');
      };
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'camera_disconnected') {
            setCameraStatus('disconnected');
            setDisconnectCount((c) => c + 1);
            setNotice(msg.message || 'Camera Python mất kết nối.');
          } else if (msg.type === 'multimodal_frame' && sessionRef.current && questionRef.current) {
            if (msg.quality) setQuality(msg.quality);
            const fusion = runMultimodalFusion({
              sessionId: sessionRef.current.id,
              classId: sessionRef.current.classId,
              questionId: questionRef.current.id,
              questionNumber: questionRef.current.questionNumber || sessionRef.current.currentQuestionIndex + 1,
              timestamp: msg.timestamp || Date.now(),
              cameraStatus: 'connected',
              imageQuality: msg.quality,
              faces: msg.faces || [],
              hands: msg.hands || [],
              qrDetections: msg.qrDetections || [],
              identities: identitiesRef.current,
              existingTracks: tracksRef.current,
              existingAnswers: answersRef.current,
              sessionStatus: sessionRef.current.status,
              allowChangeWhileOpen: sessionRef.current.allowChangeWhileOpen,
            });
            applyFusionOutput(fusion).catch(() => {});
          }
        } catch {}
      };
      ws.onerror = () => {
        setWsConnected(false);
        setCameraStatus('disconnected');
        setNotice('Không kết nối được Python Multimodal CV Service (kiểm tra ws_server đang chạy ở cổng 8766).');
      };
      ws.onclose = () => {
        setWsConnected(false);
        setCameraStatus('disconnected');
      };
    } catch {
      setNotice('URL WebSocket không hợp lệ.');
    }
  };

  const handleResolveReview = async (rev: FusionPendingReviewItem) => {
    const sel = reviewSelections[rev.id];
    const studentId = sel?.studentId || rev.candidate_students[0]?.student_id || seats[0]?.studentId;
    const answer = sel?.answer || rev.hand_answer || 'A';
    const student = identities.find((i) => i.student_id === studentId);
    if (!student) return;

    const existing = answers.find((a) => a.question_id === rev.question_id && a.student_id === student.student_id);
    const { resolvedReview, answerRecord } = resolveTeacherReview({
      review: rev,
      student,
      answer,
      teacherName,
      existing,
    });

    setReviews((prev) => prev.map((r) => (r.id === rev.id ? resolvedReview : r)));
    setAnswers((prev) => [...prev.filter((a) => a.id !== answerRecord.id), answerRecord]);
    await Promise.all([savePendingReview(resolvedReview), saveMultimodalAnswers([answerRecord])]);
  };

  const handleConfirmPublish = async () => {
    if (!currentQuestion?.correctOption) {
      setNotice('Câu hỏi hiện tại chưa có đáp án đúng để chấm điểm.');
      return;
    }
    const graded = gradeMultimodalAnswers(
      currentAnswers,
      currentQuestion.correctOption as AnswerChoice,
      1,
      true
    );
    setAnswers((prev) => {
      const map = new Map(prev.map((a) => [a.id, a]));
      graded.graded.forEach((g) => map.set(g.id, g));
      return Array.from(map.values());
    });
    setPublished(true);
    await saveMultimodalAnswers(graded.graded);
    setNotice(`Đã xác nhận và công bố kết quả (${graded.correctCount}/${currentAnswers.length} đúng · ${graded.accuracyPercent}%).`);
  };

  const handleManualChange = async (studentId: string, answer: AnswerChoice) => {
    if (!session || !currentQuestion) return;
    const student = identities.find((i) => i.student_id === studentId);
    if (!student) return;
    const existing = answers.find((a) => a.question_id === currentQuestion.id && a.student_id === studentId);
    const dummyReview: FusionPendingReviewItem = {
      id: `manual_${Date.now()}`,
      schemaVersion: 2,
      kind: 'aic_mm_review',
      session_id: session.id,
      class_id: session.classId,
      question_id: currentQuestion.id,
      question_number: currentQuestion.questionNumber || session.currentQuestionIndex + 1,
      reason: 'IDENTITY_NOT_VERIFIED',
      description: 'Giáo viên điều chỉnh trực tiếp',
      hand_answer: answer,
      finger_count: CHOICES.indexOf(answer) + 1,
      gesture_confidence: 1,
      candidate_students: [],
      resolved: true,
      timestamp: Date.now(),
    };
    const { answerRecord } = resolveTeacherReview({
      review: dummyReview,
      student,
      answer,
      teacherName,
      existing,
    });
    setAnswers((prev) => [...prev.filter((a) => a.id !== answerRecord.id), answerRecord]);
    await saveMultimodalAnswers([answerRecord]);
  };

  if (!session || !currentQuestion) {
    return (
      <div className="p-8 rounded-2xl bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-center space-y-2">
        <Users className="w-8 h-8 text-emerald-500 mx-auto" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
          Multimodal Student Recognition (Face + Track + QR + Hand)
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Hãy chọn lớp, đề thi và nhấn <strong>"Tạo phiên AI mới"</strong> ở phía trên để bắt đầu phiên đa phương thức.
        </p>
      </div>
    );
  }

  const gradedPreview = currentQuestion.correctOption
    ? gradeMultimodalAnswers(currentAnswers, currentQuestion.correctOption as AnswerChoice, 1, published)
    : null;

  return (
    <div className="space-y-4">
      {notice && (
        <div className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-emerald-950/70 border border-emerald-500/30 text-emerald-200">
          {notice}
        </div>
      )}

      {/* Privacy & Status Ribbon */}
      <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-slate-700/80 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-emerald-300 font-semibold">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Không lưu video · Không mẫu sinh trắc học · Định danh chỉ qua QR &amp; Sơ đồ chỗ ngồi</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-mono">
            {MULTIMODAL_MODEL_VERSION}
          </span>
          {camMetaStartedAt && (
            <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 text-[10px] font-semibold">
              Mất kết nối camera: {disconnectCount}
            </span>
          )}
          {quality && (
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                quality.status === 'good'
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : quality.status === 'fair'
                  ? 'bg-amber-500/15 text-amber-300'
                  : 'bg-rose-500/15 text-rose-300'
              }`}
            >
              Ảnh: {quality.status.toUpperCase()} ({Math.round(quality.qualityScore * 100)}%)
              {quality.issues.length ? ` · ${quality.issues.join(', ')}` : ''}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left: Camera & Fusion Control */}
        <div className="xl:col-span-5 space-y-3">
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => { stopAll(); setMode('browser'); }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    mode === 'browser'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Camera className="w-3 h-3 inline mr-1" />
                  Browser AI
                </button>
                <button
                  type="button"
                  onClick={() => { stopAll(); setMode('python_ws'); }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    mode === 'python_ws'
                      ? 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                      : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Cpu className="w-3 h-3 inline mr-1" />
                  Python CV (8766)
                </button>
              </div>
              <span className={`inline-flex items-center gap-1 text-[10px] font-bold ${cameraStatus === 'connected' ? 'text-emerald-400' : 'text-slate-400'}`}>
                {cameraStatus === 'connected' ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                {cameraStatus}
              </span>
            </div>

            {mode === 'browser' ? (
              <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-video border border-slate-800">
                <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
                <canvas ref={overlayRef} className="absolute inset-0 w-full h-full pointer-events-none" />
                {cameraStatus !== 'connected' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400 gap-2 text-xs">
                    <CameraOff className="w-7 h-7" />
                    <span>Nhấn "Bật Camera Đa Phương Thức" để bắt đầu</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2 p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-xs">
                <label className="block space-y-1">
                  <span className="text-slate-400 font-semibold">WebSocket Local URL</span>
                  <input
                    value={wsUrl}
                    onChange={(e) => setWsUrl(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 font-mono text-xs"
                  />
                </label>
                <p className="text-[10px] text-slate-500">
                  Khởi chạy trên PC giáo viên: <code className="text-emerald-400">python ai-classroom-cv/multimodal_ws_server.py --camera 0 --port 8766</code>
                </p>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {mode === 'browser' ? (
                cameraStatus !== 'connected' ? (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={startBrowserMultimodal}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{loading ? 'Đang tải mô hình...' : 'Bật Camera Đa Phương Thức'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopAll}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Tắt Camera</span>
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={wsConnected ? stopAll : connectPythonWs}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>{wsConnected ? 'Ngắt kết nối Python' : 'Kết nối Python CV'}</span>
                </button>
              )}

              {session.status !== 'open' ? (
                <button
                  type="button"
                  onClick={onOpenQuestion}
                  className="px-3 py-2 rounded-xl text-xs font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Mở nhận đáp án</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onCloseQuestion}
                  className="px-3 py-2 rounded-xl text-xs font-bold bg-amber-500/15 border border-amber-500/30 text-amber-300 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Khóa câu hỏi</span>
                </button>
              )}
            </div>

            {/* Active Tracks */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
              <p className="text-[11px] font-bold text-slate-400">
                Đối tượng đang theo dõi trong khung hình ({tracks.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {tracks.map((t) => (
                  <span
                    key={t.trackId}
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border ${
                      t.identityStatus === 'qr_verified'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : t.identityStatus === 'seat_mapped'
                        ? 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    {t.linkedStudentCode || `Track ${t.trackId.slice(-4)}`} · {t.identityStatus}
                  </span>
                ))}
                {tracks.length === 0 && (
                  <span className="text-[11px] text-slate-500">Chưa có người trong khung hình.</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Review Queue + Multimodal Answers Table */}
        <div className="xl:col-span-7 space-y-4">
          {/* Pending Teacher Review Queue */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/80 border border-amber-500/30 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-amber-300 inline-flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                <span>Hàng đợi chờ giáo viên xác nhận ({unresolvedReviews.length})</span>
              </h4>
              <span className="text-[10px] text-slate-400">Không tự suy luận khi có nguy cơ ghép nhầm</span>
            </div>
            <div className="space-y-2 max-h-52 overflow-y-auto">
              {unresolvedReviews.map((rev) => {
                const curSel = reviewSelections[rev.id] || {
                  studentId: rev.candidate_students[0]?.student_id || seats[0]?.studentId || '',
                  answer: (rev.hand_answer || 'A') as AnswerChoice,
                };
                return (
                  <div key={rev.id} className="p-2.5 rounded-xl bg-amber-950/30 border border-amber-500/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-amber-200">{rev.reason}</p>
                      <p className="text-[11px] text-slate-400">{rev.description}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <select
                        value={curSel.studentId}
                        onChange={(e) =>
                          setReviewSelections((p) => ({ ...p, [rev.id]: { ...curSel, studentId: e.target.value } }))
                        }
                        className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-200"
                      >
                        {seats.map((s) => (
                          <option key={s.studentId} value={s.studentId}>
                            {s.seatLabel} · {s.studentName}
                          </option>
                        ))}
                      </select>
                      <select
                        value={curSel.answer}
                        onChange={(e) =>
                          setReviewSelections((p) => ({
                            ...p,
                            [rev.id]: { ...curSel, answer: e.target.value as AnswerChoice },
                          }))
                        }
                        className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-200"
                      >
                        {CHOICES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleResolveReview(rev)}
                        className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Xác nhận
                      </button>
                    </div>
                  </div>
                );
              })}
              {unresolvedReviews.length === 0 && (
                <p className="text-[11px] text-slate-500 py-2">Không có sự kiện mơ hồ nào cần xác nhận.</p>
              )}
            </div>
          </div>

          {/* Recorded Answers */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-emerald-500" />
                  <span>
                    Kết quả ghi nhận câu {currentQuestion.questionNumber || session.currentQuestionIndex + 1} ({currentAnswers.length}/{seats.length})
                  </span>
                </h4>
                {published && gradedPreview && (
                  <p className="text-[11px] text-emerald-400 mt-0.5">
                    Đã công bố · Đúng {gradedPreview.correctCount}/{currentAnswers.length} ({gradedPreview.accuracyPercent}%)
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowCorrectKey((s) => !s)}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  {showCorrectKey ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  <span>{showCorrectKey ? `Đáp án: ${currentQuestion.correctOption}` : 'Xem đáp án'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportMultimodalReportExcel({
                      sessionTitle: session.examTitle,
                      className,
                      answers,
                      reviews,
                    })
                  }
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>Xuất Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPublish}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Xác nhận &amp; Công bố</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-72 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="text-[10px] uppercase text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="text-left py-2 pr-2">Học sinh / Ghế</th>
                    <th className="text-left py-2 px-2">Xác thực</th>
                    <th className="text-center py-2 px-2">Đáp án</th>
                    <th className="text-center py-2 px-2">Tin cậy</th>
                    <th className="text-right py-2 pl-2">Đổi thủ công</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {seats.map((seat) => {
                    const ans = currentAnswers.find((a) => a.student_id === seat.studentId);
                    return (
                      <tr key={seat.studentId}>
                        <td className="py-2 pr-2">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{seat.studentName}</div>
                          <div className="text-[10px] text-slate-500">{seat.seatLabel} · {seat.studentCode}</div>
                        </td>
                        <td className="py-2 px-2 text-[10px] text-slate-400">
                          {ans ? `${ans.identity_verification_method} (${ans.confirmation_status})` : '—'}
                        </td>
                        <td className="py-2 px-2 text-center">
                          {ans?.answer ? (
                            <span className="inline-flex px-2 py-0.5 rounded font-bold bg-emerald-500/15 text-emerald-300">
                              {ans.answer}
                            </span>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-center text-[11px] text-slate-400">
                          {ans ? `${Math.round(ans.gesture_confidence * 100)}%` : '—'}
                        </td>
                        <td className="py-2 pl-2 text-right">
                          <div className="inline-flex gap-1">
                            {CHOICES.map((c) => (
                              <button
                                key={c}
                                type="button"
                                onClick={() => handleManualChange(seat.studentId, c)}
                                className={`w-6 h-6 rounded text-[10px] font-bold border cursor-pointer ${
                                  ans?.answer === c
                                    ? 'bg-emerald-600 text-white border-emerald-500'
                                    : 'border-slate-300 dark:border-slate-700 text-slate-400 hover:text-white'
                                }`}
                              >
                                {c}
                              </button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
