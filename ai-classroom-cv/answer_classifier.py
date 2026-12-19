"""
AI Classroom — Finger Counting & Gesture Classifier (Python Companion)
Mirrors src/utils/handGestureClassifier.ts:
  1 finger  -> A
  2 fingers -> B
  3 fingers -> C
  4 fingers -> D
  0 or 5 fingers, low confidence, small/distant hand, or non-upright hand -> rejected.

Privacy: Operates purely on 21 normalized hand landmarks in memory.
No facial recognition, no image or video storage.
"""

from collections import deque
from dataclasses import dataclass
from typing import Deque, Dict, List, Optional, Tuple
import math
import time

FINGER_TO_ANSWER: Dict[int, str] = {
    1: "A",
    2: "B",
    3: "C",
    4: "D",
}


@dataclass
class Landmark3D:
    x: float
    y: float
    z: float = 0.0


@dataclass
class GestureClassification:
    is_valid_hand: bool
    finger_count: int
    answer: Optional[str]
    confidence: float
    palm_facing_camera: bool
    hand_scale: float
    invalid_reason: Optional[str] = None


def _dist2d(a: Landmark3D, b: Landmark3D) -> float:
    return math.hypot(a.x - b.x, a.y - b.y)


def classify_hand_landmarks(
    landmarks: List[Landmark3D],
    handedness: str = "Right",
    min_hand_scale: float = 0.08,
    min_detection_confidence: float = 0.65,
) -> GestureClassification:
    """Classify 21 MediaPipe hand landmarks into finger count (0..5) and answer (A..D)."""
    if not landmarks or len(landmarks) != 21:
        return GestureClassification(
            is_valid_hand=False,
            finger_count=0,
            answer=None,
            confidence=0.0,
            palm_facing_camera=False,
            hand_scale=0.0,
            invalid_reason="INVALID_LANDMARKS",
        )

    wrist = landmarks[0]
    thumb_cmc, thumb_mcp, thumb_ip, thumb_tip = landmarks[1], landmarks[2], landmarks[3], landmarks[4]
    index_mcp, index_pip, index_tip = landmarks[5], landmarks[6], landmarks[8]
    middle_mcp, middle_pip, middle_tip = landmarks[9], landmarks[10], landmarks[12]
    ring_mcp, ring_pip, ring_tip = landmarks[13], landmarks[14], landmarks[16]
    pinky_mcp, pinky_pip, pinky_tip = landmarks[17], landmarks[18], landmarks[20]

    hand_scale = _dist2d(wrist, middle_mcp)
    if hand_scale < min_hand_scale:
        return GestureClassification(
            is_valid_hand=False,
            finger_count=0,
            answer=None,
            confidence=0.0,
            palm_facing_camera=False,
            hand_scale=hand_scale,
            invalid_reason="HAND_TOO_SMALL_OR_FAR",
        )

    # Check hand orientation (roughly upright: middle MCP above wrist in image coords)
    if middle_mcp.y > wrist.y - hand_scale * 0.25:
        return GestureClassification(
            is_valid_hand=False,
            finger_count=0,
            answer=None,
            confidence=0.2,
            palm_facing_camera=False,
            hand_scale=hand_scale,
            invalid_reason="HAND_NOT_UPRIGHT",
        )

    # Estimate finger extension (index, middle, ring, pinky)
    def is_finger_extended(tip: Landmark3D, pip: Landmark3D, mcp: Landmark3D) -> bool:
        return (tip.y < pip.y - hand_scale * 0.08) and (_dist2d(tip, wrist) > _dist2d(pip, wrist) * 1.12)

    index_ext = is_finger_extended(index_tip, index_pip, index_mcp)
    middle_ext = is_finger_extended(middle_tip, middle_pip, middle_mcp)
    ring_ext = is_finger_extended(ring_tip, ring_pip, ring_mcp)
    pinky_ext = is_finger_extended(pinky_tip, pinky_pip, pinky_mcp)

    # Thumb extension (distance from pinky MCP relative to hand scale)
    thumb_spread = _dist2d(thumb_tip, pinky_mcp) / max(hand_scale, 1e-5)
    thumb_ip_spread = _dist2d(thumb_ip, pinky_mcp) / max(hand_scale, 1e-5)
    thumb_tip_from_index = _dist2d(thumb_tip, index_mcp) / max(hand_scale, 1e-5)
    thumb_ext = (
        thumb_spread > thumb_ip_spread + 0.14
        and thumb_tip_from_index > 0.55
        and _dist2d(thumb_tip, thumb_cmc) > _dist2d(thumb_mcp, thumb_cmc) * 1.25
    )

    finger_count = int(thumb_ext) + int(index_ext) + int(middle_ext) + int(ring_ext) + int(pinky_ext)
    mapped_answer = FINGER_TO_ANSWER.get(finger_count)

    # Palm facing camera heuristic using cross product z-sign of (index_mcp - wrist) x (pinky_mcp - wrist)
    v1x, v1y = index_mcp.x - wrist.x, index_mcp.y - wrist.y
    v2x, v2y = pinky_mcp.x - wrist.x, pinky_mcp.y - wrist.y
    cross_z = v1x * v2y - v1y * v2x
    palm_facing = cross_z < 0 if handedness.lower() == "right" else cross_z > 0

    if mapped_answer is None:
        return GestureClassification(
            is_valid_hand=False,
            finger_count=finger_count,
            answer=None,
            confidence=min(0.45, min_detection_confidence * 0.6),
            palm_facing_camera=palm_facing,
            hand_scale=hand_scale,
            invalid_reason="OUT_OF_RANGE_FINGERS",
        )

    confidence = min_detection_confidence
    if hand_scale >= 0.14:
        confidence += 0.1
    if palm_facing:
        confidence += 0.08
    if finger_count in (1, 2, 3, 4) and not thumb_ext:
        confidence += 0.06
    confidence = max(0.0, min(0.99, confidence))

    return GestureClassification(
        is_valid_hand=True,
        finger_count=finger_count,
        answer=mapped_answer,
        confidence=round(confidence, 3),
        palm_facing_camera=palm_facing,
        hand_scale=round(hand_scale, 3),
        invalid_reason=None,
    )


class TemporalGestureFilter:
    """Sliding-window consensus filter to eliminate flicker and false positives."""

    def __init__(self, required_frames: int = 5, window_ms: int = 1500):
        self.required_frames = max(2, int(required_frames))
        self.window_ms = max(300, int(window_ms))
        self._buffer: Deque[Tuple[int, int, str, float]] = deque()

    def reset(self) -> None:
        self._buffer.clear()

    def push(
        self,
        finger_count: int,
        answer: Optional[str],
        confidence: float,
        timestamp_ms: Optional[int] = None,
    ) -> Optional[Dict[str, object]]:
        now = timestamp_ms if timestamp_ms is not None else int(time.time() * 1000)
        cutoff = now - self.window_ms
        while self._buffer and self._buffer[0][0] < cutoff:
            self._buffer.popleft()

        if answer is None or finger_count not in FINGER_TO_ANSWER:
            return None

        self._buffer.append((now, finger_count, answer, confidence))

        counts: Dict[int, List[float]] = {}
        for _, fc, _, conf in self._buffer:
            counts.setdefault(fc, []).append(conf)

        best_fc = max(counts, key=lambda k: len(counts[k]))
        confs = counts[best_fc]
        if len(confs) >= self.required_frames:
            avg_conf = sum(confs) / len(confs)
            return {
                "fingerCount": best_fc,
                "answer": FINGER_TO_ANSWER[best_fc],
                "confidence": round(avg_conf, 3),
                "stableFrames": len(confs),
                "timestamp": now,
            }
        return None
