"""
AI Classroom — OpenCV + MediaPipe Hand Detector
Processes classroom webcam frames locally in RAM only.
Privacy:
  - NO facial recognition.
  - NO video recording or saving hand/student images to disk.
  - Only anonymous gesture metadata (fingerCount, confidence, optional QR badge token)
    is emitted to ws_server.py.
"""

from typing import Callable, Dict, Optional
import time

import cv2
import mediapipe as mp

from answer_classifier import Landmark3D, TemporalGestureFilter, classify_hand_landmarks


class ClassroomHandDetector:
    def __init__(
        self,
        camera_index: int = 0,
        min_detection_confidence: float = 0.65,
        min_tracking_confidence: float = 0.6,
        consensus_frames: int = 5,
        max_num_hands: int = 2,
    ):
        self.camera_index = camera_index
        self.min_detection_confidence = min_detection_confidence
        self.min_tracking_confidence = min_tracking_confidence
        self.consensus_frames = consensus_frames
        self.max_num_hands = max_num_hands

        self._mp_hands = mp.solutions.hands
        self._mp_draw = mp.solutions.drawing_utils
        self._qr_detector = cv2.QRCodeDetector()
        self._filters: Dict[str, TemporalGestureFilter] = {}
        self._last_qr_code: Optional[str] = None
        self._last_qr_seen_at: float = 0.0
        self._running = False

    def _get_filter(self, key: str) -> TemporalGestureFilter:
        if key not in self._filters:
            self._filters[key] = TemporalGestureFilter(required_frames=self.consensus_frames)
        return self._filters[key]

    def stop(self) -> None:
        self._running = False

    def run_loop(
        self,
        on_gesture: Callable[[Dict[str, object]], None],
        show_preview: bool = True,
        cooldown_ms: int = 1200,
    ) -> None:
        cap = cv2.VideoCapture(self.camera_index)
        if not cap.isOpened():
            raise RuntimeError(f"Cannot open camera index {self.camera_index}")

        self._running = True
        last_emit: Dict[str, int] = {}

        with self._mp_hands.Hands(
            static_image_mode=False,
            max_num_hands=self.max_num_hands,
            model_complexity=1,
            min_detection_confidence=self.min_detection_confidence,
            min_tracking_confidence=self.min_tracking_confidence,
        ) as hands:
            try:
                while self._running and cap.isOpened():
                    ok, frame = cap.read()
                    if not ok:
                        time.sleep(0.02)
                        continue

                    now_ms = int(time.time() * 1000)
                    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                    results = hands.process(rgb)

                    # Optional non-biometric QR badge detection (e.g., EDUAIC-...)
                    if time.time() - self._last_qr_seen_at > 0.35:
                        decoded, _, _ = self._qr_detector.detectAndDecode(frame)
                        if decoded and decoded.startswith("EDUAIC-"):
                            self._last_qr_code = decoded.strip()
                            self._last_qr_seen_at = time.time()
                    if time.time() - self._last_qr_seen_at > 6.0:
                        self._last_qr_code = None

                    if results.multi_hand_landmarks:
                        for idx, hand_lms in enumerate(results.multi_hand_landmarks):
                            handedness = "Right"
                            det_conf = self.min_detection_confidence
                            if results.multi_handedness and idx < len(results.multi_handedness):
                                cls = results.multi_handedness[idx].classification[0]
                                handedness = cls.label or "Right"
                                det_conf = float(cls.score or self.min_detection_confidence)

                            points = [
                                Landmark3D(x=lm.x, y=lm.y, z=lm.z)
                                for lm in hand_lms.landmark
                            ]
                            res = classify_hand_landmarks(
                                points,
                                handedness=handedness,
                                min_detection_confidence=det_conf,
                            )

                            key = self._last_qr_code or f"hand_{idx}"
                            filt = self._get_filter(key)
                            stable = filt.push(
                                finger_count=res.finger_count,
                                answer=res.answer if res.is_valid_hand else None,
                                confidence=res.confidence,
                                timestamp_ms=now_ms,
                            )

                            if stable and (now_ms - last_emit.get(key, 0) >= cooldown_ms):
                                last_emit[key] = now_ms
                                payload: Dict[str, object] = {
                                    "type": "gesture_event",
                                    "fingerCount": stable["fingerCount"],
                                    "confidence": stable["confidence"],
                                    "isValidHand": True,
                                    "timestamp": now_ms,
                                }
                                if self._last_qr_code:
                                    payload["studentCode"] = self._last_qr_code
                                on_gesture(payload)

                            if show_preview:
                                self._mp_draw.draw_landmarks(
                                    frame, hand_lms, self._mp_hands.HAND_CONNECTIONS
                                )
                                label = (
                                    f"{res.finger_count} ngon -> {res.answer} ({int(res.confidence * 100)}%)"
                                    if res.is_valid_hand and res.answer
                                    else (res.invalid_reason or "REJECTED")
                                )
                                h, w = frame.shape[:2]
                                px = int(hand_lms.landmark[0].x * w)
                                py = max(24, int(hand_lms.landmark[0].y * h) - 12)
                                color = (60, 200, 120) if res.is_valid_hand else (80, 120, 240)
                                cv2.putText(frame, label, (px, py), cv2.FONT_HERSHEY_SIMPLEX, 0.65, color, 2)

                    if show_preview:
                        cv2.imshow("AI Classroom CV Companion (Press Q to quit)", frame)
                        if cv2.waitKey(1) & 0xFF in (ord("q"), ord("Q")):
                            self._running = False
                            break
            finally:
                cap.release()
                if show_preview:
                    cv2.destroyAllWindows()
