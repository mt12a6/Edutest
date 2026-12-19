import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Cpu,
  Hand,
  Link2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Wifi,
  WifiOff,
} from 'lucide-react';
import jsQR from 'jsqr';
import {
  AnswerEngineInput,
  AnswerEngineOutput,
  PythonWsGestureMessage,
  RecognitionStatus,
  ResponseSessionRecord,
  SeatPositionRecord,
} from '../../types/aiClassroom';
import {
  classifyHandLandmarks,
  matchBoundingBoxToSeatRoi,
  TemporalGestureFilter,
} from '../../utils/handGestureClassifier';

interface HandGestureScannerProps {
  session: ResponseSessionRecord;
  seats: SeatPositionRecord[];
  activeStudent: SeatPositionRecord | null;
  onSelectStudent: (seat: SeatPositionRecord) => void;
  onGestureCandidate: (input: AnswerEngineInput) => Promise<AnswerEngineOutput | null>;
}

// Official MediaPipe Tasks Vision hand connections (21 landmarks)
const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm';
const MEDIAPIPE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export const HandGestureScanner: React.FC<HandGestureScannerProps> = ({
  session,
  seats,
  activeStudent,
  onSelectStudent,
  onGestureCandidate,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);
  const landmarkerRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const filterRef = useRef<TemporalGestureFilter>(
    new TemporalGestureFilter({ windowMs: 1300, minFrames: session.consensusFrames || 5, requiredRatio: 0.68 })
  );
  const wsRef = useRef<WebSocket | null>(null);
  const lastEmitRef = useRef<Map<string, number>>(new Map());
  const lastQrScanRef = useRef<number>(0);

  const [mode, setMode] = useState<'browser_mediapipe' | 'python_ws'>('browser_mediapipe');
  const [cameraRunning, setCameraRunning] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [isLoadingModel, setIsLoadingModel] = useState(false);
  const [modelReady, setModelReady] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [enableQrBadge, setEnableQrBadge] = useState(true);
  const [minConfidence, setMinConfidence] = useState<number>(session.minConfidence || 0.72);
  const [liveReadout, setLiveReadout] = useState<{
    fingers: number;
    answer: string | null;
    confidence: number;
    stabilityPct: number;
    status: RecognitionStatus | 'IDLE';
    note: string;
  }>({
    fingers: 0,
    answer: null,
    confidence: 0,
    stabilityPct: 0,
    status: 'IDLE',
    note: 'Sẵn sàng nhận diện',
  });

  // Python WebSocket Companion settings
  const [wsUrl, setWsUrl] = useState('ws://localhost:8765');
  const [wsStatus, setWsStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');

  // Keep refs fresh inside animation loop
  const activeStudentRef = useRef(activeStudent);
  const sessionRef = useRef(session);
  const seatsRef = useRef(seats);
  const onGestureRef = useRef(onGestureCandidate);
  const onSelectStudentRef = useRef(onSelectStudent);
  const minConfRef = useRef(minConfidence);
  const qrEnabledRef = useRef(enableQrBadge);

  useEffect(() => { activeStudentRef.current = activeStudent; }, [activeStudent]);
  useEffect(() => { sessionRef.current = session; }, [session]);
  useEffect(() => { seatsRef.current = seats; }, [seats]);
  useEffect(() => { onGestureRef.current = onGestureCandidate; }, [onGestureCandidate]);
  useEffect(() => { onSelectStudentRef.current = onSelectStudent; }, [onSelectStudent]);
  useEffect(() => { minConfRef.current = minConfidence; }, [minConfidence]);
  useEffect(() => { qrEnabledRef.current = enableQrBadge; }, [enableQrBadge]);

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
    setCameraRunning(false);
    filterRef.current.reset();
  };

  const disconnectWs = () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setWsStatus('disconnected');
  };

  useEffect(() => {
    return () => {
      stopCamera();
      disconnectWs();
      if (landmarkerRef.current && typeof landmarkerRef.current.close === 'function') {
        try {
          landmarkerRef.current.close();
        } catch {}
      }
    };
  }, []);

  const ensureLandmarker = async () => {
    if (landmarkerRef.current) return landmarkerRef.current;
    setIsLoadingModel(true);
    setErrorMsg(null);
    try {
      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      const landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: MEDIAPIPE_MODEL_URL,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.55,
      });
      landmarkerRef.current = landmarker;
      setModelReady(true);
      return landmarker;
    } catch (gpuErr) {
      // Fallback gracefully to CPU delegate
      try {
        const vision = await import('@mediapipe/tasks-vision');
        const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
        const landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: MEDIAPIPE_MODEL_URL,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
        landmarkerRef.current = landmarker;
        setModelReady(true);
        return landmarker;
      } catch (cpuErr: any) {
        console.error('HandLandmarker load error:', gpuErr, cpuErr);
        setErrorMsg(
          'Không thể tải mô hình MediaPipe Hand Landmarker. Vui lòng kiểm tra kết nối mạng hoặc chuyển sang chế độ Python OpenCV (local).'
        );
        return null;
      }
    } finally {
      setIsLoadingModel(false);
    }
  };

  const drawLandmarks = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    landmarks: Array<{ x: number; y: number }>,
    color: string
  ) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    for (const [a, b] of HAND_CONNECTIONS) {
      const p1 = landmarks[a];
      const p2 = landmarks[b];
      if (!p1 || !p2) continue;
      ctx.beginPath();
      ctx.moveTo(p1.x * w, p1.y * h);
      ctx.lineTo(p2.x * w, p2.y * h);
      ctx.stroke();
    }
    ctx.fillStyle = '#f8fafc';
    for (const pt of landmarks) {
      ctx.beginPath();
      ctx.arc(pt.x * w, pt.y * h, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const startBrowserCamera = async (facing: 'user' | 'environment' = cameraFacing) => {
    setErrorMsg(null);
    stopCamera();
    try {
      const landmarker = await ensureLandmarker();
      if (!landmarker) return;

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: facing,
          width: { ideal: 960 },
          height: { ideal: 540 },
        },
        audio: false,
      });
      streamRef.current = stream;

      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      setCameraRunning(true);

      let lastVideoTime = -1;
      const tick = () => {
        if (!videoRef.current || !canvasRef.current || !streamRef.current) return;
        const v = videoRef.current;
        const c = canvasRef.current;
        if (v.readyState >= 2 && v.currentTime !== lastVideoTime) {
          lastVideoTime = v.currentTime;
          c.width = v.videoWidth || 640;
          c.height = v.videoHeight || 480;
          const ctx = c.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, c.width, c.height);
            const now = performance.now();

            // 1. Optional QR Badge scan (throttled to ~2.5Hz) to auto-identify student
            if (qrEnabledRef.current && qrCanvasRef.current && Date.now() - lastQrScanRef.current > 400) {
              lastQrScanRef.current = Date.now();
              const qc = qrCanvasRef.current;
              qc.width = 320;
              qc.height = Math.round((320 * c.height) / Math.max(1, c.width));
              const qctx = qc.getContext('2d');
              if (qctx) {
                qctx.drawImage(v, 0, 0, qc.width, qc.height);
                const imgData = qctx.getImageData(0, 0, qc.width, qc.height);
                const code = jsQR(imgData.data, imgData.width, imgData.height);
                if (code?.data) {
                  const matched = seatsRef.current.find(
                    (s) => s.qrToken === code.data || s.studentCode === code.data
                  );
                  if (matched && matched.studentId !== activeStudentRef.current?.studentId) {
                    onSelectStudentRef.current(matched);
                  }
                }
              }
            }

            // 2. Hand Landmark Detection
            const res = landmarker.detectForVideo(v, now);
            const hands = res?.landmarks || [];
            const handedness = res?.handednesses || [];

            if (hands.length === 0) {
              setLiveReadout((prev) =>
                prev.status === 'IDLE'
                  ? prev
                  : {
                      fingers: 0,
                      answer: null,
                      confidence: 0,
                      stabilityPct: 0,
                      status: 'IDLE',
                      note: 'Chưa phát hiện bàn tay trong khung hình',
                    }
              );
            } else {
              hands.forEach((landmarks: Array<{ x: number; y: number; z?: number }>, idx: number) => {
                const detConf = handedness[idx]?.[0]?.score ?? 0.85;
                const cls = classifyHandLandmarks(landmarks, detConf, {
                  minDetectorConfidence: Math.max(0.45, minConfRef.current - 0.15),
                });

                const boxColor = !cls.isValidHand
                  ? '#f59e0b'
                  : cls.confidence >= minConfRef.current
                  ? '#10b981'
                  : '#fb923c';

                drawLandmarks(ctx, c.width, c.height, landmarks, boxColor);

                // Resolve student via seat ROI first, otherwise currently selected student
                const roiMatch = matchBoundingBoxToSeatRoi(cls.boundingBox, seatsRef.current);
                const targetSeat = roiMatch
                  ? seatsRef.current.find((s) => s.studentId === roiMatch.studentId) || activeStudentRef.current
                  : activeStudentRef.current;

                const bx = cls.boundingBox.xMin * c.width;
                const by = cls.boundingBox.yMin * c.height;
                ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
                ctx.fillRect(bx, Math.max(0, by - 26), 156, 22);
                ctx.fillStyle = '#f8fafc';
                ctx.font = 'bold 12px sans-serif';
                ctx.fillText(
                  cls.answer
                    ? `${cls.fingerCount} ngón → ${cls.answer} (${Math.round(cls.confidence * 100)}%)`
                    : `${cls.invalidReason || 'Chưa hợp lệ'}`,
                  bx + 6,
                  Math.max(15, by - 11)
                );

                // Only track primary hand when attributing to selected student
                if (!roiMatch && idx > 0) return;

                const trackKey = targetSeat ? targetSeat.studentId : `hand_${idx}`;
                const stable = filterRef.current.push(trackKey, cls, Date.now());
                const minFrames = sessionRef.current.consensusFrames || 5;
                const stabilityPct = Math.min(100, Math.round((stable.frameCount / minFrames) * 100));

                setLiveReadout({
                  fingers: cls.fingerCount,
                  answer: cls.answer,
                  confidence: cls.confidence,
                  stabilityPct,
                  status: !cls.isValidHand
                    ? 'REJECTED'
                    : cls.confidence < minConfRef.current
                    ? 'LOW_CONFIDENCE'
                    : stable.isStable
                    ? 'CONFIRMED'
                    : 'PENDING',
                  note: !cls.isValidHand
                    ? cls.invalidReason || 'Cử chỉ chưa hợp lệ'
                    : !targetSeat
                    ? 'Chọn học sinh hoặc quét QR để gán đáp án'
                    : stable.isStable
                    ? `Ổn định → Gửi đáp án ${stable.answer} cho ${targetSeat.studentName}`
                    : `Đang lọc nhiễu (${stable.frameCount}/${minFrames} khung hình)...`,
                });

                if (
                  targetSeat &&
                  stable.isStable &&
                  stable.answer &&
                  sessionRef.current.status === 'open'
                ) {
                  const lastEmit = lastEmitRef.current.get(targetSeat.studentId) || 0;
                  if (Date.now() - lastEmit > 1100) {
                    lastEmitRef.current.set(targetSeat.studentId, Date.now());
                    void onGestureRef.current({
                      studentId: targetSeat.studentId,
                      studentCode: targetSeat.studentCode,
                      studentName: targetSeat.studentName,
                      seatLabel: targetSeat.seatLabel,
                      classId: sessionRef.current.classId,
                      examId: sessionRef.current.examId,
                      sessionId: sessionRef.current.id,
                      questionId: sessionRef.current.currentQuestionId,
                      questionNumber: sessionRef.current.questionNumber,
                      fingerCount: stable.fingerCount,
                      confidence: stable.avgConfidence,
                      timestamp: Date.now(),
                      source: 'browser_mediapipe',
                      isValidHand: true,
                    });
                  }
                }
              });
            }
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err: any) {
      setErrorMsg(
        err?.name === 'NotAllowedError'
          ? 'Trình duyệt chưa được cấp quyền Camera. Vui lòng cho phép truy cập Camera để nhận diện.'
          : err?.message || 'Không thể mở camera trên thiết bị này.'
      );
      setCameraRunning(false);
    }
  };

  const connectPythonWs = () => {
    disconnectWs();
    setErrorMsg(null);
    setWsStatus('connecting');
    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsStatus('connected');
        ws.send(
          JSON.stringify({
            type: 'bind_session',
            sessionId: sessionRef.current.id,
            classId: sessionRef.current.classId,
            questionId: sessionRef.current.currentQuestionId,
          })
        );
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as PythonWsGestureMessage;
          if (msg.type !== 'gesture_event') return;

          const matchedSeat =
            seatsRef.current.find(
              (s) =>
                (msg.studentId && s.studentId === msg.studentId) ||
                (msg.studentCode && s.studentCode === msg.studentCode) ||
                (msg.seatLabel && s.seatLabel === msg.seatLabel)
            ) || activeStudentRef.current;

          if (!matchedSeat) return;

          void onGestureRef.current({
            studentId: matchedSeat.studentId,
            studentCode: matchedSeat.studentCode,
            studentName: matchedSeat.studentName,
            seatLabel: matchedSeat.seatLabel,
            classId: sessionRef.current.classId,
            examId: sessionRef.current.examId,
            sessionId: sessionRef.current.id,
            questionId: sessionRef.current.currentQuestionId,
            questionNumber: sessionRef.current.questionNumber,
            fingerCount: msg.fingerCount ?? 0,
            confidence: msg.confidence ?? 0,
            timestamp: msg.timestamp || Date.now(),
            source: 'python_ws',
            isValidHand: msg.isValidHand !== false,
            invalidReason: msg.invalidReason,
          });
        } catch {}
      };

      ws.onerror = () => {
        setWsStatus('error');
        setErrorMsg(
          'Không kết nối được Python Companion (ws://localhost:8765). Hãy đảm bảo bạn đã chạy ai-classroom-cv/ws_server.py trên máy giáo viên.'
        );
      };

      ws.onclose = () => {
        setWsStatus((prev) => (prev === 'error' ? 'error' : 'disconnected'));
      };
    } catch (err: any) {
      setWsStatus('error');
      setErrorMsg(err?.message || 'Địa chỉ WebSocket không hợp lệ.');
    }
  };

  return (
    <div className="space-y-3">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              disconnectWs();
              setMode('browser_mediapipe');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              mode === 'browser_mediapipe'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Hand className="w-3.5 h-3.5" />
            <span>MediaPipe trên trình duyệt</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              setMode('python_ws');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              mode === 'python_ws'
                ? 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>Python OpenCV (Local WS)</span>
          </button>
        </div>

        <span className="text-[11px] text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 font-medium">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Xử lý nội bộ · Không lưu video</span>
        </span>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 dark:bg-amber-950/60 dark:border-amber-500/30 dark:text-amber-200 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {mode === 'browser_mediapipe' ? (
        <div className="space-y-3">
          {/* Active Student Attribution Bar */}
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-[10px] uppercase font-bold tracking-wider text-slate-500 dark:text-slate-400">
                Học sinh đang ghi nhận
              </p>
              {activeStudent ? (
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                  Ghế {activeStudent.seatLabel} · {activeStudent.studentName} ({activeStudent.studentCode})
                </p>
              ) : (
                <p className="text-xs text-amber-600 dark:text-amber-300 font-semibold">
                  Chưa chọn học sinh — chọn ở danh sách hoặc giơ thẻ QR định danh
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={activeStudent?.studentId || ''}
                onChange={(e) => {
                  const found = seats.find((s) => s.studentId === e.target.value);
                  if (found) onSelectStudent(found);
                }}
                className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 max-w-[200px]"
              >
                <option value="">-- Chọn học sinh --</option>
                {seats.map((s) => (
                  <option key={s.studentId} value={s.studentId}>
                    {s.seatLabel} · {s.studentName} ({s.studentCode})
                  </option>
                ))}
              </select>

              <label className="text-[11px] text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableQrBadge}
                  onChange={(e) => setEnableQrBadge(e.target.checked)}
                />
                <QrCode className="w-3.5 h-3.5 text-blue-500" />
                <span>Tự bắt QR</span>
              </label>

              <label className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                <span>Ngưỡng:</span>
                <select
                  value={minConfidence}
                  onChange={(e) => setMinConfidence(Number(e.target.value))}
                  className="text-[11px] px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value={0.65}>65%</option>
                  <option value={0.72}>72%</option>
                  <option value={0.8}>80%</option>
                  <option value={0.85}>85%</option>
                </select>
              </label>
            </div>
          </div>

          {/* Camera Viewport */}
          <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-slate-950 border border-slate-800">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover ${cameraFacing === 'user' ? '-scale-x-100' : ''}`}
            />
            <canvas
              ref={canvasRef}
              className={`absolute inset-0 w-full h-full pointer-events-none ${cameraFacing === 'user' ? '-scale-x-100' : ''}`}
            />
            <canvas ref={qrCanvasRef} className="hidden" />

            {!cameraRunning && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center bg-slate-950/90">
                <div className="w-12 h-12 rounded-2xl bg-slate-900 border border-slate-700 flex items-center justify-center">
                  <Hand className="w-6 h-6 text-emerald-400" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-100">
                    Camera nhận diện cử chỉ tay (1=A · 2=B · 3=C · 4=D)
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5 max-w-md">
                    Hình ảnh xử lý trực tiếp trên máy giáo viên bằng MediaPipe Hand Landmarker. Không quay lưu và không nhận diện khuôn mặt.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => startBrowserCamera(cameraFacing)}
                  disabled={isLoadingModel}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isLoadingModel ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  <span>{isLoadingModel ? 'Đang tải mô hình MediaPipe...' : 'Bật Camera nhận diện'}</span>
                </button>
              </div>
            )}

            {cameraRunning && (
              <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 bg-slate-950/80 backdrop-blur-xs border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-100">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className={`px-2 py-0.5 rounded font-black text-xs ${
                    liveReadout.answer
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      : 'bg-slate-800 text-slate-400'
                  }`}>
                    {liveReadout.answer ? `${liveReadout.fingers} ngón → ${liveReadout.answer}` : 'Đang chờ tay'}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold truncate">{liveReadout.note}</p>
                    <div className="w-32 h-1.5 rounded-full bg-slate-800 mt-1 overflow-hidden">
                      <div
                        className="h-full bg-emerald-400 transition-all duration-150"
                        style={{ width: `${liveReadout.stabilityPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const next = cameraFacing === 'user' ? 'environment' : 'user';
                      setCameraFacing(next);
                      void startBrowserCamera(next);
                    }}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    title="Đổi camera trước/sau"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <CameraOff className="w-3.5 h-3.5" />
                    <span>Tắt</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">☝️ 1 ngón = A</span>
              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">✌️ 2 ngón = B</span>
              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">🤟 3 ngón = C</span>
              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">🖖 4 ngón = D</span>
            </div>
            {modelReady && (
              <span className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Model sẵn sàng
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Kết nối dịch vụ Python + OpenCV + MediaPipe (Local)
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Dành cho máy tính phòng học có webcam rời: chạy <code className="font-mono">python ws_server.py</code> trong thư mục <code className="font-mono">ai-classroom-cv/</code>.
              </p>
            </div>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1 shrink-0 ${
              wsStatus === 'connected'
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                : wsStatus === 'connecting'
                ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
            }`}>
              {wsStatus === 'connected' ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              {wsStatus === 'connected' ? 'Đã kết nối' : wsStatus === 'connecting' ? 'Đang kết nối...' : 'Chưa kết nối'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={wsUrl}
              onChange={(e) => setWsUrl(e.target.value)}
              className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
              placeholder="ws://localhost:8765"
            />
            {wsStatus === 'connected' ? (
              <button
                type="button"
                onClick={disconnectWs}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
              >
                Ngắt kết nối
              </button>
            ) : (
              <button
                type="button"
                onClick={connectPythonWs}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Kết nối</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
