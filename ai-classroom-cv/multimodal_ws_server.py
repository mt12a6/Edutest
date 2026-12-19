"""
AI Classroom — Python Multimodal WebSocket Server (ws://127.0.0.1:8766)
Runs locally on the teacher's classroom PC:
  - OpenCV non-biometric face bounding box detection & image quality check
  - Ephemeral session-only person tracker
  - MediaPipe Hand Landmarker (1=A, 2=B, 3=C, 4=D)
  - QR badge token reader (`EDUAIC-...`)
  - Multimodal Fusion output streamed as anonymous JSON

Zero classroom video recording and zero facial biometric storage by default.

Usage:
  python multimodal_ws_server.py --camera 0 --port 8766
"""

import argparse
import asyncio
import json
import threading
import time
from typing import Dict, List, Set

import cv2
import mediapipe as mp
import websockets
from websockets.server import WebSocketServerProtocol

from answer_classifier import Landmark3D, TemporalGestureFilter, classify_hand_landmarks
from face_detector import NonBiometricFaceDetector, PersonTracker
from multimodal_fusion import fuse_multimodal_frame

CLIENTS: Set[WebSocketServerProtocol] = set()
SEAT_IDENTITIES: List[Dict[str, object]] = []


async def broadcast(payload: Dict[str, object]) -> None:
    if not CLIENTS:
        return
    msg = json.dumps(payload, ensure_ascii=False)
    dead = set()
    for ws in list(CLIENTS):
        try:
            await ws.send(msg)
        except Exception:
            dead.add(ws)
    CLIENTS.difference_update(dead)


async def handle_client(ws: WebSocketServerProtocol) -> None:
    CLIENTS.add(ws)
    try:
        await ws.send(
            json.dumps(
                {
                    "type": "status",
                    "modelVersion": "mm-fusion-v2.0.0",
                    "cameraReady": True,
                    "videoRecording": False,
                    "faceBiometrics": False,
                    "timestamp": int(time.time() * 1000),
                }
            )
        )
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if msg.get("type") == "sync_identities" and isinstance(msg.get("identities"), list):
                SEAT_IDENTITIES.clear()
                SEAT_IDENTITIES.extend(msg["identities"])
    finally:
        CLIENTS.discard(ws)


def run_multimodal_loop(
    camera_index: int,
    loop: asyncio.AbstractEventLoop,
    stop_event: threading.Event,
    consensus_frames: int = 5,
    show_preview: bool = True,
) -> None:
    face_detector = NonBiometricFaceDetector()
    tracker = PersonTracker()
    qr_detector = cv2.QRCodeDetector()
    hand_filters: Dict[str, TemporalGestureFilter] = {}
    mp_hands = mp.solutions.hands

    cap = cv2.VideoCapture(camera_index)
    if not cap.isOpened():
        asyncio.run_coroutine_threadsafe(
            broadcast(
                {
                    "type": "camera_disconnected",
                    "message": f"Không mở được camera index {camera_index}.",
                    "timestamp": int(time.time() * 1000),
                }
            ),
            loop,
        )
        return

    with mp_hands.Hands(
        static_image_mode=False,
        max_num_hands=6,
        model_complexity=1,
        min_detection_confidence=0.65,
        min_tracking_confidence=0.6,
    ) as hands_model:
        try:
            while not stop_event.is_set():
                ok, frame = cap.read()
                now_ms = int(time.time() * 1000)
                if not ok:
                    asyncio.run_coroutine_threadsafe(
                        broadcast(
                            {
                                "type": "camera_disconnected",
                                "message": "Mất tín hiệu từ camera — đang chờ kết nối lại...",
                                "timestamp": now_ms,
                            }
                        ),
                        loop,
                    )
                    time.sleep(0.5)
                    continue

                faces, quality = face_detector.detect(frame, now_ms)
                tracks = tracker.update(faces, now_ms)

                # Non-biometric QR detection
                qr_detections: List[Dict[str, object]] = []
                decoded, pts, _ = qr_detector.detectAndDecode(frame)
                if decoded and decoded.startswith("EDUAIC-"):
                    cx, cy = None, None
                    if pts is not None and len(pts) > 0:
                        h, w = frame.shape[:2]
                        cx = float(pts[0][:, 0].mean() / w)
                        cy = float(pts[0][:, 1].mean() / h)
                    qr_detections.append(
                        {"token": decoded.strip(), "centerX": cx, "centerY": cy, "timestamp": now_ms}
                    )

                # Hand detection + temporal filter
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                res_hands = hands_model.process(rgb)
                hand_payloads: List[Dict[str, object]] = []

                if res_hands.multi_hand_landmarks:
                    for idx, lms in enumerate(res_hands.multi_hand_landmarks):
                        points = [Landmark3D(x=lm.x, y=lm.y, z=lm.z) for lm in lms.landmark]
                        xs = [p.x for p in points]
                        ys = [p.y for p in points]
                        bbox = {
                            "xMin": round(max(0.0, min(xs)), 4),
                            "yMin": round(max(0.0, min(ys)), 4),
                            "xMax": round(min(1.0, max(xs)), 4),
                            "yMax": round(min(1.0, max(ys)), 4),
                        }
                        cls = classify_hand_landmarks(points)
                        key = f"h_{idx}"
                        filt = hand_filters.setdefault(
                            key, TemporalGestureFilter(required_frames=consensus_frames)
                        )
                        stable = filt.push(
                            finger_count=cls.finger_count,
                            answer=cls.answer if cls.is_valid_hand else None,
                            confidence=cls.confidence,
                            timestamp_ms=now_ms,
                        )
                        hand_payloads.append(
                            {
                                "handTrackId": key,
                                "bbox": bbox,
                                "centerX": (bbox["xMin"] + bbox["xMax"]) / 2.0,
                                "centerY": (bbox["yMin"] + bbox["yMax"]) / 2.0,
                                "fingerCount": stable["fingerCount"] if stable else cls.finger_count,
                                "answer": stable["answer"] if stable else None,
                                "gestureConfidence": stable["confidence"] if stable else cls.confidence,
                                "isValidHand": bool(stable is not None),
                                "invalidReason": cls.invalid_reason,
                                "timestamp": now_ms,
                            }
                        )

                fusion = fuse_multimodal_frame(
                    tracks=tracks,
                    hands=hand_payloads,
                    qr_detections=qr_detections,
                    seat_identities=SEAT_IDENTITIES,
                )

                asyncio.run_coroutine_threadsafe(
                    broadcast(
                        {
                            "type": "multimodal_frame",
                            "timestamp": now_ms,
                            "quality": quality.to_dict(),
                            "faces": [f.to_dict() for f in faces],
                            "hands": hand_payloads,
                            "qrDetections": qr_detections,
                            "fusion": fusion,
                        }
                    ),
                    loop,
                )

                if show_preview:
                    cv2.imshow("AI Classroom Multimodal CV (Q to quit)", frame)
                    if cv2.waitKey(1) & 0xFF in (ord("q"), ord("Q")):
                        stop_event.set()
                        break
                else:
                    time.sleep(0.08)
        finally:
            cap.release()
            if show_preview:
                cv2.destroyAllWindows()


async def main(camera_index: int, host: str, port: int, consensus: int, show_preview: bool) -> None:
    loop = asyncio.get_running_loop()
    stop_event = threading.Event()
    t = threading.Thread(
        target=run_multimodal_loop,
        args=(camera_index, loop, stop_event, consensus, show_preview),
        daemon=True,
    )
    t.start()
    print(f"[Multimodal CV] Listening on ws://{host}:{port}")
    print("[Multimodal CV] Biometrics: DISABLED | Video recording: DISABLED")
    async with websockets.serve(handle_client, host, port):
        try:
            while not stop_event.is_set():
                await asyncio.sleep(1.0)
        finally:
            stop_event.set()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="AI Classroom Multimodal CV WebSocket Server")
    parser.add_argument("--camera", type=int, default=0)
    parser.add_argument("--host", type=str, default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8766)
    parser.add_argument("--consensus", type=int, default=5)
    parser.add_argument("--no-preview", action="store_true")
    args = parser.parse_args()
    try:
        asyncio.run(main(args.camera, args.host, args.port, args.consensus, not args.no_preview))
    except KeyboardInterrupt:
        print("\n[Multimodal CV] Stopped.")
