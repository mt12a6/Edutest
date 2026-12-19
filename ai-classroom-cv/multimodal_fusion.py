"""
AI Classroom — Python Multimodal Fusion Engine
Mirrors src/services/multimodalFusionEngine.ts:
  - Combines face bboxes + person tracks + hand tracks + QR tokens + seat ROIs.
  - NEVER infers identity from a face detection alone.
  - Flags ambiguous/multi-hand/unverified detections for teacher confirmation.
"""

import math
from typing import Dict, List, Optional

from face_detector import TrackedPerson


def _dist(ax: float, ay: float, bx: float, by: float) -> float:
    return math.hypot(ax - bx, ay - by)


def _point_in_box(x: float, y: float, box: Dict[str, float], pad: float = 0.0) -> bool:
    return (
        x >= box["xMin"] - pad
        and x <= box["xMax"] + pad
        and y >= box["yMin"] - pad
        and y <= box["yMax"] + pad
    )


def fuse_multimodal_frame(
    tracks: List[TrackedPerson],
    hands: List[Dict[str, object]],
    qr_detections: List[Dict[str, object]],
    seat_identities: List[Dict[str, object]],
    ambiguity_margin: float = 0.08,
) -> Dict[str, object]:
    """Bind anonymous QR/Seat identity to person tracks and pair hands safely."""
    token_map = {
        str(s.get("qr_token", "")).strip().upper(): s
        for s in seat_identities
        if s.get("qr_token")
    }

    # Step 1: Non-biometric identity binding (QR badge & seat ROI only)
    for trk in tracks:
        near_qrs = []
        for q in qr_detections:
            tok = str(q.get("token", "")).strip().upper()
            ident = token_map.get(tok)
            if not ident:
                continue
            qx, qy = q.get("centerX"), q.get("centerY")
            if qx is None or qy is None:
                if len(tracks) == 1:
                    near_qrs.append(ident)
            elif _dist(float(qx), float(qy), trk.center_x, trk.center_y) <= 0.34:
                near_qrs.append(ident)

        seat_hits = [
            s
            for s in seat_identities
            if s.get("roi_box") and _point_in_box(trk.center_x, trk.center_y, s["roi_box"], 0.02)
        ]

        if len(near_qrs) == 1:
            ident = near_qrs[0]
            in_seat = any(s.get("student_id") == ident.get("student_id") for s in seat_hits)
            trk.linked_student_id = str(ident.get("student_id", ""))
            trk.linked_student_code = str(ident.get("student_code", ""))
            trk.linked_seat_id = str(ident.get("seat_id", ""))
            trk.identity_status = "qr_verified"
            trk.identity_method = "qr_and_seat" if in_seat else "qr_badge"
        elif len(near_qrs) > 1 or len(seat_hits) > 1:
            trk.linked_student_id = None
            trk.linked_student_code = None
            trk.linked_seat_id = None
            trk.identity_status = "ambiguous"
            trk.identity_method = "none"
        elif len(seat_hits) == 1:
            ident = seat_hits[0]
            trk.linked_student_id = str(ident.get("student_id", ""))
            trk.linked_student_code = str(ident.get("student_code", ""))
            trk.linked_seat_id = str(ident.get("seat_id", ""))
            trk.identity_status = "seat_mapped"
            trk.identity_method = "seat_roi"
        elif not trk.linked_student_id:
            trk.identity_status = "unknown"
            trk.identity_method = "none"

    # Step 2: Pair hands with nearest person track and flag ambiguities
    assignments: Dict[str, List[Dict[str, object]]] = {}
    pending_reviews: List[Dict[str, object]] = []
    verified_events: List[Dict[str, object]] = []

    for hand in hands:
        hx, hy = float(hand.get("centerX", 0.5)), float(hand.get("centerY", 0.5))
        ranked = sorted(
            [(_dist(hx, hy, t.center_x, t.center_y), t) for t in tracks],
            key=lambda item: item[0],
        )
        ranked = [r for r in ranked if r[0] <= 0.42]

        if not ranked:
            pending_reviews.append(
                {
                    "reason": "IDENTITY_NOT_VERIFIED",
                    "description": "Phát hiện bàn tay chưa gắn được QR hoặc sơ đồ chỗ ngồi.",
                    "hand": hand,
                }
            )
            continue

        if len(ranked) >= 2 and abs(ranked[1][0] - ranked[0][0]) < ambiguity_margin:
            pending_reviews.append(
                {
                    "reason": "AMBIGUOUS_NEARBY_STUDENTS",
                    "description": "Hai học sinh ngồi quá gần nhau — cần giáo viên xác nhận.",
                    "hand": hand,
                    "candidateTrackIds": [ranked[0][1].track_id, ranked[1][1].track_id],
                }
            )
            continue

        t = ranked[0][1]
        assignments.setdefault(t.track_id, []).append(hand)

    for trk in tracks:
        trk_hands = assignments.get(trk.track_id, [])
        if not trk_hands:
            continue
        if len(trk_hands) > 1:
            pending_reviews.append(
                {
                    "reason": "MULTIPLE_HANDS_ONE_PERSON",
                    "description": f"Phát hiện {len(trk_hands)} bàn tay gần cùng 1 vị trí học sinh.",
                    "trackId": trk.track_id,
                    "studentCode": trk.linked_student_code,
                }
            )
            continue

        hand = trk_hands[0]
        if trk.identity_status not in ("qr_verified", "seat_mapped"):
            pending_reviews.append(
                {
                    "reason": "FACE_WITHOUT_QR_OR_SEAT",
                    "description": "Không tự suy luận danh tính từ khuôn mặt — cần quét QR hoặc gắn ghế.",
                    "trackId": trk.track_id,
                    "hand": hand,
                }
            )
            continue

        if not hand.get("isValidHand") or not hand.get("answer"):
            continue

        verified_events.append(
            {
                "student_id": trk.linked_student_id,
                "student_code": trk.linked_student_code,
                "seat_id": trk.linked_seat_id,
                "answer": hand.get("answer"),
                "finger_count": hand.get("fingerCount"),
                "gesture_confidence": hand.get("gestureConfidence"),
                "identity_verification_method": trk.identity_method,
                "identity_status": trk.identity_status,
                "track_id": trk.track_id,
            }
        )

    return {
        "tracks": [t.to_dict() for t in tracks],
        "verifiedEvents": verified_events,
        "pendingReviews": pending_reviews,
    }
