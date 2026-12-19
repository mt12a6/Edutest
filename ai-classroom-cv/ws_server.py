"""
AI Classroom — Local WebSocket Bridge (ws://localhost:8765)
Streams anonymous hand-gesture events to EduTest PRO's AI Classroom tab.

Usage:
  python ws_server.py --camera 0 --port 8765
  python ws_server.py --camera 0 --port 8765 --no-preview
"""

import argparse
import asyncio
import json
import threading
import time
from typing import Dict, Set

import websockets
from websockets.server import WebSocketServerProtocol

from hand_detector import ClassroomHandDetector

CONNECTED_CLIENTS: Set[WebSocketServerProtocol] = set()
ACTIVE_SESSION: Dict[str, object] = {}


async def broadcast(payload: Dict[str, object]) -> None:
    if not CONNECTED_CLIENTS:
        return
    message = json.dumps(payload, ensure_ascii=False)
    dead = set()
    for ws in list(CONNECTED_CLIENTS):
        try:
            await ws.send(message)
        except Exception:
            dead.add(ws)
    CONNECTED_CLIENTS.difference_update(dead)


async def handle_client(websocket: WebSocketServerProtocol) -> None:
    CONNECTED_CLIENTS.add(websocket)
    try:
        await websocket.send(
            json.dumps(
                {
                    "type": "status",
                    "cameraReady": True,
                    "timestamp": int(time.time() * 1000),
                }
            )
        )
        async for raw in websocket:
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if msg.get("type") == "bind_session":
                ACTIVE_SESSION.clear()
                ACTIVE_SESSION.update(
                    {
                        "sessionId": msg.get("sessionId"),
                        "classId": msg.get("classId"),
                        "questionId": msg.get("questionId"),
                    }
                )
    finally:
        CONNECTED_CLIENTS.discard(websocket)


async def main(camera_index: int, port: int, host: str, show_preview: bool, consensus: int) -> None:
    loop = asyncio.get_running_loop()
    detector = ClassroomHandDetector(
        camera_index=camera_index,
        consensus_frames=consensus,
    )

    def on_gesture(payload: Dict[str, object]) -> None:
        asyncio.run_coroutine_threadsafe(broadcast(payload), loop)

    cv_thread = threading.Thread(
        target=detector.run_loop,
        kwargs={"on_gesture": on_gesture, "show_preview": show_preview},
        daemon=True,
    )
    cv_thread.start()

    print(f"[AI Classroom CV] WebSocket listening at ws://{host}:{port}")
    print("[AI Classroom CV] Privacy mode: ON (no video or image storage)")

    async with websockets.serve(handle_client, host, port):
        try:
            while cv_thread.is_alive():
                await broadcast(
                    {
                        "type": "heartbeat",
                        "cameraReady": True,
                        "timestamp": int(time.time() * 1000),
                    }
                )
                await asyncio.sleep(3.0)
        except asyncio.CancelledError:
            pass
        finally:
            detector.stop()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="AI Classroom Local CV WebSocket Service")
    parser.add_argument("--camera", type=int, default=0, help="Camera index (default: 0)")
    parser.add_argument("--host", type=str, default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="WebSocket port (default: 8765)")
    parser.add_argument("--consensus", type=int, default=5, help="Stable frames required (default: 5)")
    parser.add_argument("--no-preview", action="store_true", help="Disable OpenCV preview window")
    args = parser.parse_args()

    try:
        asyncio.run(
            main(
                camera_index=args.camera,
                port=args.port,
                host=args.host,
                show_preview=not args.no_preview,
                consensus=args.consensus,
            )
        )
    except KeyboardInterrupt:
        print("\n[AI Classroom CV] Stopped.")
