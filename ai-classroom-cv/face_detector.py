"""
AI Classroom — Non-Biometric Face Detection, Quality Check & Person Tracker
Uses OpenCV strictly for:
  1. Detecting face bounding boxes (presence & position ONLY).
  2. Checking image quality (brightness, blur/sharpness, glare ratio).
  3. Tracking ephemeral person IDs inside the current session (IoU + centroid).

PRIVACY GUARANTEE:
  - NO facial embeddings / encodings / biometric templates.
  - NO identity inference from face detections.
  - NO saving face crops or classroom video to disk.
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple
import math
import time
import uuid

import cv2
import numpy as np


@dataclass
class ImageQuality:
    brightness: float
    sharpness: float
    glare_ratio: float
    quality_score: float
    status: str  # "good" | "fair" | "poor"
    issues: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, object]:
        return {
            "brightness": round(self.brightness, 1),
            "sharpness": round(self.sharpness, 3),
            "glareRatio": round(self.glare_ratio, 3),
            "qualityScore": round(self.quality_score, 3),
            "status": self.status,
            "issues": self.issues,
        }


@dataclass
class DetectedFace:
    detection_id: str
    bbox: Dict[str, float]  # xMin, yMin, xMax, yMax normalized 0..1
    confidence: float
    quality: ImageQuality
    timestamp: int

    def to_dict(self) -> Dict[str, object]:
        return {
            "detectionId": self.detection_id,
            "bbox": self.bbox,
            "confidence": round(self.confidence, 3),
            "quality": self.quality.to_dict(),
            "timestamp": self.timestamp,
        }


@dataclass
class TrackedPerson:
    track_id: str
    bbox: Dict[str, float]
    center_x: float
    center_y: float
    confidence: float
    first_seen_at: int
    last_seen_at: int
    frames_seen: int = 1
    linked_student_id: Optional[str] = None
    linked_student_code: Optional[str] = None
    linked_seat_id: Optional[str] = None
    identity_status: str = "unverified"
    identity_method: str = "none"

    def to_dict(self) -> Dict[str, object]:
        return {
            "trackId": self.track_id,
            "bbox": self.bbox,
            "centerX": round(self.center_x, 4),
            "centerY": round(self.center_y, 4),
            "confidence": round(self.confidence, 3),
            "firstSeenAt": self.first_seen_at,
            "lastSeenAt": self.last_seen_at,
            "framesSeen": self.frames_seen,
            "linkedStudentId": self.linked_student_id,
            "linkedStudentCode": self.linked_student_code,
            "linkedSeatId": self.linked_seat_id,
            "identityStatus": self.identity_status,
            "identityMethod": self.identity_method,
        }


def assess_image_quality(frame_bgr: np.ndarray) -> ImageQuality:
    """Measure luminance, Laplacian sharpness, and overexposed glare ratio."""
    gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
    brightness = float(np.mean(gray))
    lap_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    sharpness = max(0.0, min(1.0, lap_var / 220.0))
    glare_ratio = float(np.mean(gray >= 248))

    issues: List[str] = []
    score = 1.0
    if brightness < 55:
        issues.append("TOO_DARK")
        score -= 0.35
    elif brightness > 215:
        issues.append("OVEREXPOSED")
        score -= 0.25
    if sharpness < 0.22:
        issues.append("BLURRY")
        score -= 0.35
    if glare_ratio > 0.14:
        issues.append("GLARE")
        score -= 0.2

    score = max(0.0, min(1.0, score))
    status = "good" if score >= 0.72 else ("fair" if score >= 0.45 else "poor")
    return ImageQuality(brightness, sharpness, glare_ratio, score, status, issues)


def _iou(a: Dict[str, float], b: Dict[str, float]) -> float:
    x1 = max(a["xMin"], b["xMin"])
    y1 = max(a["yMin"], b["yMin"])
    x2 = min(a["xMax"], b["xMax"])
    y2 = min(a["yMax"], b["yMax"])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    if inter <= 0:
        return 0.0
    area_a = max(0.0, a["xMax"] - a["xMin"]) * max(0.0, a["yMax"] - a["yMin"])
    area_b = max(0.0, b["xMax"] - b["xMin"]) * max(0.0, b["yMax"] - b["yMin"])
    union = area_a + area_b - inter
    return inter / union if union > 0 else 0.0


class NonBiometricFaceDetector:
    """OpenCV Haar Cascade face bbox detector (zero biometric feature extraction)."""

    def __init__(self, scale_factor: float = 1.15, min_neighbors: int = 5, min_size: Tuple[int, int] = (48, 48)):
        cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
        self._cascade = cv2.CascadeClassifier(cascade_path)
        self.scale_factor = scale_factor
        self.min_neighbors = min_neighbors
        self.min_size = min_size

    def detect(self, frame_bgr: np.ndarray, timestamp_ms: Optional[int] = None) -> Tuple[List[DetectedFace], ImageQuality]:
        ts = timestamp_ms if timestamp_ms is not None else int(time.time() * 1000)
        h, w = frame_bgr.shape[:2]
        frame_quality = assess_image_quality(frame_bgr)
        gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
        rects = self._cascade.detectMultiScale(
            gray,
            scaleFactor=self.scale_factor,
            minNeighbors=self.min_neighbors,
            minSize=self.min_size,
        )
        faces: List[DetectedFace] = []
        for idx, (x, y, rw, rh) in enumerate(rects):
            bbox = {
                "xMin": round(max(0.0, x / w), 4),
                "yMin": round(max(0.0, y / h), 4),
                "xMax": round(min(1.0, (x + rw) / w), 4),
                "yMax": round(min(1.0, (y + rh) / h), 4),
            }
            crop = frame_bgr[max(0, y):min(h, y + rh), max(0, x):min(w, x + rw)]
            crop_quality = assess_image_quality(crop) if crop.size > 0 else frame_quality
            faces.append(
                DetectedFace(
                    detection_id=f"face_{ts}_{idx}",
                    bbox=bbox,
                    confidence=0.82,
                    quality=crop_quality,
                    timestamp=ts,
                )
            )
        return faces, frame_quality


class PersonTracker:
    """Ephemeral session-only tracker pairing anonymous face bboxes across frames."""

    def __init__(self, max_age_ms: int = 5000):
        self.max_age_ms = max_age_ms
        self._tracks: List[TrackedPerson] = []

    def reset(self) -> None:
        self._tracks.clear()

    def update(self, faces: List[DetectedFace], timestamp_ms: int) -> List[TrackedPerson]:
        alive = [t for t in self._tracks if timestamp_ms - t.last_seen_at <= self.max_age_ms]
        used = set()
        next_tracks: List[TrackedPerson] = []

        for face in faces:
            cx = (face.bbox["xMin"] + face.bbox["xMax"]) / 2.0
            cy = (face.bbox["yMin"] + face.bbox["yMax"]) / 2.0
            best_t: Optional[TrackedPerson] = None
            best_score = 0.0

            for trk in alive:
                if trk.track_id in used:
                    continue
                iou = _iou(trk.bbox, face.bbox)
                d = math.hypot(trk.center_x - cx, trk.center_y - cy)
                score = iou * 0.6 + max(0.0, 1.0 - d / 0.25) * 0.4
                if score > 0.28 and score > best_score:
                    best_score = score
                    best_t = trk

            if best_t is not None:
                used.add(best_t.track_id)
                best_t.bbox = face.bbox
                best_t.center_x = cx
                best_t.center_y = cy
                best_t.confidence = face.confidence
                best_t.last_seen_at = timestamp_ms
                best_t.frames_seen += 1
                next_tracks.append(best_t)
            else:
                next_tracks.append(
                    TrackedPerson(
                        track_id=f"trk_{uuid.uuid4().hex[:6]}",
                        bbox=face.bbox,
                        center_x=cx,
                        center_y=cy,
                        confidence=face.confidence,
                        first_seen_at=timestamp_ms,
                        last_seen_at=timestamp_ms,
                    )
                )

        for trk in alive:
            if trk.track_id not in used and (timestamp_ms - trk.last_seen_at) <= 2500:
                next_tracks.append(trk)

        self._tracks = next_tracks
        return list(self._tracks)
