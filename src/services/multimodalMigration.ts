/**
 * Idempotent Database Migration: AI Classroom v1 (aic_*) -> Multimodal v2 (aic_mm_*)
 *
 * Guarantees:
 *   - NEVER deletes or mutates existing v1 (`aic_*`) or EduTest core documents.
 *   - Safe to run multiple times (skips already-migrated docs).
 *   - Generates a reversible migration report and stores everything under `aic_mm_*`.
 */

import { SeatPositionRecord, StudentAnswerRecord } from '../types/aiClassroom';
import {
  MULTIMODAL_SCHEMA_VERSION,
  MultimodalAnswerRecord,
  MultimodalMigrationReport,
  MultimodalStudentIdentity,
  StudentMetadataRecord,
} from '../types/multimodal';

export function mapSeatV1ToIdentityV2(seat: SeatPositionRecord): MultimodalStudentIdentity {
  return {
    student_id: seat.studentId,
    student_code: seat.studentCode,
    full_name: seat.studentName,
    class_id: seat.classId,
    seat_id: seat.seatLabel || `R${seat.row}C${seat.col}`,
    seat_label: seat.seatLabel || `R${seat.row}C${seat.col}`,
    qr_token: seat.qrToken,
    roi_box: seat.roiBox,
    identity_status: seat.qrToken ? 'seat_mapped' : 'unverified',
    verification_method: seat.roiBox ? 'seat_roi' : 'none',
    updated_at: seat.updatedAt || Date.now(),
  };
}

export function mapSeatV1ToStudentMetaV2(seat: SeatPositionRecord): StudentMetadataRecord {
  return {
    id: `${seat.classId}_${seat.studentId}`,
    schemaVersion: MULTIMODAL_SCHEMA_VERSION,
    kind: 'aic_mm_student_meta',
    student_id: seat.studentId,
    student_code: seat.studentCode,
    full_name: seat.studentName,
    class_id: seat.classId,
    seat_id: seat.seatLabel || `R${seat.row}C${seat.col}`,
    qr_token: seat.qrToken,
    consent_granted: true,
    biometric_storage_disabled: true,
    updated_at: Date.now(),
  };
}

export function mapAnswerV1ToMultimodalV2(ans: StudentAnswerRecord): MultimodalAnswerRecord {
  return {
    id: ans.id,
    schemaVersion: MULTIMODAL_SCHEMA_VERSION,
    kind: 'aic_mm_answer',
    student_id: ans.studentId,
    student_code: ans.studentCode,
    full_name: ans.studentName,
    seat_id: ans.seatLabel || '-',
    class_id: ans.classId,
    session_id: ans.sessionId,
    question_id: ans.questionId,
    question_number: ans.questionNumber,
    answer: ans.answer,
    gesture_confidence: ans.confidence,
    identity_verification_method:
      ans.source === 'manual_override' ? 'teacher_manual' : 'seat_roi',
    identity_status: ans.isConfirmedByTeacher ? 'teacher_confirmed' : 'seat_mapped',
    timestamp: ans.updatedAt,
    confirmation_status: ans.isConfirmedByTeacher
      ? 'teacher_confirmed'
      : ans.status === 'CONFIRMED'
      ? 'auto_confirmed'
      : 'pending_teacher_review',
    is_correct: ans.isCorrect,
    correct_answer: ans.correctAnswer,
    points_earned: ans.pointsEarned,
    published: Boolean(ans.isConfirmedByTeacher),
    history: (ans.history || []).map((h) => ({
      answer: h.answer,
      gesture_confidence: h.confidence,
      identity_verification_method:
        h.source === 'manual_override' ? 'teacher_manual' : 'seat_roi',
      confirmation_status:
        h.status === 'CONFIRMED' ? 'auto_confirmed' : 'pending_teacher_review',
      reason: h.reason || 'MIGRATED_FROM_V1',
      changed_by: h.changedBy,
      timestamp: h.timestamp,
    })),
  };
}

export function planMigrationV1ToV2(params: {
  seatsV1: SeatPositionRecord[];
  answersV1: StudentAnswerRecord[];
  existingStudentMetaIds: Set<string>;
  existingAnswerV2Ids: Set<string>;
}): {
  identitiesToCreate: StudentMetadataRecord[];
  answersToCreate: MultimodalAnswerRecord[];
  report: MultimodalMigrationReport;
} {
  const nowIso = new Date().toISOString();
  const identitiesToCreate: StudentMetadataRecord[] = [];
  const answersToCreate: MultimodalAnswerRecord[] = [];
  let skippedExisting = 0;

  for (const seat of params.seatsV1) {
    const meta = mapSeatV1ToStudentMetaV2(seat);
    if (params.existingStudentMetaIds.has(meta.id)) {
      skippedExisting += 1;
    } else {
      identitiesToCreate.push(meta);
    }
  }

  for (const ans of params.answersV1) {
    if (params.existingAnswerV2Ids.has(ans.id)) {
      skippedExisting += 1;
    } else {
      answersToCreate.push(mapAnswerV1ToMultimodalV2(ans));
    }
  }

  return {
    identitiesToCreate,
    answersToCreate,
    report: {
      fromVersion: 1,
      toVersion: MULTIMODAL_SCHEMA_VERSION,
      migratedIdentities: identitiesToCreate.length,
      migratedAnswers: answersToCreate.length,
      skippedExisting,
      backupCreatedAt: nowIso,
      completedAt: nowIso,
      status:
        identitiesToCreate.length === 0 && answersToCreate.length === 0 ? 'noop' : 'success',
    },
  };
}
