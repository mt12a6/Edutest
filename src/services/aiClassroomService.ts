/**
 * AI Classroom Firestore Persistence & Real-Time Service
 *
 * Uses strictly namespaced document IDs inside the verified live-writable
 * `examAssignments` collection (zero impact on existing EduTest tables,
 * Plickers Online `po_*`, or config docs `cfg_*`).
 *
 * Prefixes:
 *   aic_seat_{classId}_{studentId}
 *   aic_sess_{sessionId}
 *   aic_ans_{sessionId}_{questionId}_{studentId}
 *   aic_evt_{eventId}
 *   aic_log_{logId}
 */

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { sanitizeForFirestore } from './db';
import {
  AI_CLASSROOM_SCHEMA_VERSION,
  AIClassroomBackupSnapshot,
  AnswerChoice,
  CvSourceMode,
  GestureEventRecord,
  IntegrationLogRecord,
  ResponseSessionRecord,
  SeatPositionRecord,
  SessionStatus,
  StudentAnswerRecord,
} from '../types/aiClassroom';
import { buildAnswerDocKey } from './aiAnswerEngine';

const COLLECTION_NAME = 'examAssignments';
const SEAT_PREFIX = 'aic_seat_';
const SESSION_PREFIX = 'aic_sess_';
const ANSWER_PREFIX = 'aic_ans_';
const EVENT_PREFIX = 'aic_evt_';
const LOG_PREFIX = 'aic_log_';

const LOCAL_SEATS_KEY = 'edutest_aic_seats_v1';
const LOCAL_SESSIONS_KEY = 'edutest_aic_sessions_v1';
const LOCAL_ANSWERS_KEY = 'edutest_aic_answers_v1';

function safeKey(raw: string): string {
  return String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function seatDocId(classId: string, studentId: string): string {
  return `${SEAT_PREFIX}${safeKey(classId)}_${safeKey(studentId)}`;
}

export function sessionDocId(sessionId: string): string {
  return `${SESSION_PREFIX}${safeKey(sessionId)}`;
}

export function answerDocId(sessionId: string, questionId: string, studentId: string): string {
  return `${ANSWER_PREFIX}${safeKey(buildAnswerDocKey(sessionId, questionId, studentId))}`;
}

function eventDocId(eventId: string): string {
  return `${EVENT_PREFIX}${safeKey(eventId)}`;
}

function logDocId(logId: string): string {
  return `${LOG_PREFIX}${safeKey(logId)}`;
}

function readLocalMap<T>(key: string): Record<string, T> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeLocalMap<T>(key: string, data: Record<string, T>): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {}
}

export function generateSeatQrToken(classId: string, studentCode: string): string {
  const cleanClass = safeKey(classId).toUpperCase().slice(0, 10);
  const cleanCode = safeKey(studentCode).toUpperCase().slice(0, 14);
  return `EDUAIC-${cleanClass}-${cleanCode}`;
}

// ==================== SEAT POSITIONS ====================

export async function getSeatPositions(classId: string): Promise<SeatPositionRecord[]> {
  const localMap = readLocalMap<SeatPositionRecord>(LOCAL_SEATS_KEY);
  try {
    const q = query(
      collection(db, COLLECTION_NAME),
      where('kind', '==', 'aic_seat_position')
    );
    const snap = await getDocs(q);
    const rows: SeatPositionRecord[] = [];
    snap.forEach((d) => {
      const data = d.data() as SeatPositionRecord;
      if (data.classId === classId) {
        rows.push(data);
        localMap[d.id] = data;
      }
    });
    writeLocalMap(LOCAL_SEATS_KEY, localMap);
    return rows.sort((a, b) => a.row - b.row || a.col - b.col);
  } catch (err) {
    console.warn('getSeatPositions fallback to local:', err);
    return Object.values(localMap)
      .filter((s) => s.classId === classId)
      .sort((a, b) => a.row - b.row || a.col - b.col);
  }
}

export async function saveSeatPosition(record: SeatPositionRecord): Promise<SeatPositionRecord> {
  const clean: SeatPositionRecord = {
    ...record,
    id: record.id || `${safeKey(record.classId)}_${safeKey(record.studentId)}`,
    schemaVersion: AI_CLASSROOM_SCHEMA_VERSION,
    kind: 'aic_seat_position',
    qrToken: record.qrToken || generateSeatQrToken(record.classId, record.studentCode),
    updatedAt: Date.now(),
  };
  const docId = seatDocId(clean.classId, clean.studentId);
  const localMap = readLocalMap<SeatPositionRecord>(LOCAL_SEATS_KEY);
  localMap[docId] = clean;
  writeLocalMap(LOCAL_SEATS_KEY, localMap);

  await setDoc(doc(db, COLLECTION_NAME, docId), sanitizeForFirestore(clean), { merge: true });
  return clean;
}

export async function bulkSaveSeatPositions(records: SeatPositionRecord[]): Promise<number> {
  if (!records.length) return 0;
  const localMap = readLocalMap<SeatPositionRecord>(LOCAL_SEATS_KEY);
  const batchSize = 400;
  let saved = 0;

  for (let i = 0; i < records.length; i += batchSize) {
    const chunk = records.slice(i, i + batchSize);
    const batch = writeBatch(db);
    for (const r of chunk) {
      const clean: SeatPositionRecord = {
        ...r,
        id: r.id || `${safeKey(r.classId)}_${safeKey(r.studentId)}`,
        schemaVersion: AI_CLASSROOM_SCHEMA_VERSION,
        kind: 'aic_seat_position',
        qrToken: r.qrToken || generateSeatQrToken(r.classId, r.studentCode),
        updatedAt: Date.now(),
      };
      const id = seatDocId(clean.classId, clean.studentId);
      localMap[id] = clean;
      batch.set(doc(db, COLLECTION_NAME, id), sanitizeForFirestore(clean), { merge: true });
      saved += 1;
    }
    await batch.commit();
  }
  writeLocalMap(LOCAL_SEATS_KEY, localMap);
  return saved;
}

export async function deleteSeatPosition(classId: string, studentId: string): Promise<void> {
  const id = seatDocId(classId, studentId);
  const localMap = readLocalMap<SeatPositionRecord>(LOCAL_SEATS_KEY);
  delete localMap[id];
  writeLocalMap(LOCAL_SEATS_KEY, localMap);
  await deleteDoc(doc(db, COLLECTION_NAME, id));
}

export function subscribeSeatPositions(
  classId: string,
  onChange: (seats: SeatPositionRecord[]) => void
): () => void {
  const q = query(
    collection(db, COLLECTION_NAME),
    where('kind', '==', 'aic_seat_position')
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows: SeatPositionRecord[] = [];
      snap.forEach((d) => {
        const data = d.data() as SeatPositionRecord;
        if (data.classId === classId) rows.push(data);
      });
      onChange(rows.sort((a, b) => a.row - b.row || a.col - b.col));
    },
    (err) => {
      console.warn('subscribeSeatPositions note:', err);
    }
  );
}

// ==================== RESPONSE SESSIONS ====================

export async function createResponseSession(params: {
  classId: string;
  className: string;
  examId: string;
  examTitle: string;
  subjectName: string;
  teacherId: string;
  teacherName: string;
  currentQuestionId: string;
  currentQuestionIndex: number;
  questionNumber: number;
  totalQuestions: number;
  totalStudents: number;
  minConfidence?: number;
  consensusFrames?: number;
  allowChangeWhileOpen?: boolean;
}): Promise<ResponseSessionRecord> {
  const now = Date.now();
  const id = `s_${now}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const session: ResponseSessionRecord = {
    id,
    schemaVersion: AI_CLASSROOM_SCHEMA_VERSION,
    kind: 'aic_response_session',
    classId: params.classId,
    className: params.className,
    examId: params.examId,
    examTitle: params.examTitle,
    subjectName: params.subjectName,
    teacherId: params.teacherId,
    teacherName: params.teacherName,
    currentQuestionId: params.currentQuestionId,
    currentQuestionIndex: params.currentQuestionIndex,
    questionNumber: params.questionNumber,
    totalQuestions: params.totalQuestions,
    status: 'idle',
    questionOpenedAt: null,
    questionClosedAt: null,
    isAnswerRevealed: false,
    totalStudents: params.totalStudents,
    minConfidence: params.minConfidence ?? 0.72,
    consensusFrames: params.consensusFrames ?? 5,
    allowChangeWhileOpen: params.allowChangeWhileOpen ?? true,
    syncedToEduTest: false,
    createdAt: now,
    updatedAt: now,
  };

  const docId = sessionDocId(id);
  const localMap = readLocalMap<ResponseSessionRecord>(LOCAL_SESSIONS_KEY);
  localMap[docId] = session;
  writeLocalMap(LOCAL_SESSIONS_KEY, localMap);

  await setDoc(doc(db, COLLECTION_NAME, docId), sanitizeForFirestore(session));
  await addIntegrationLog({
    sessionId: id,
    classId: params.classId,
    action: 'SESSION_OPEN',
    status: 'SUCCESS',
    actorId: params.teacherId,
    actorName: params.teacherName,
    summary: `Tạo phiên AI Classroom cho lớp ${params.className} — Đề: ${params.examTitle}`,
    recordCount: params.totalStudents,
  });
  return session;
}

export async function updateResponseSession(
  sessionId: string,
  updates: Partial<ResponseSessionRecord>
): Promise<void> {
  const docId = sessionDocId(sessionId);
  const patch = sanitizeForFirestore({
    ...updates,
    updatedAt: Date.now(),
  });
  const localMap = readLocalMap<ResponseSessionRecord>(LOCAL_SESSIONS_KEY);
  if (localMap[docId]) {
    localMap[docId] = { ...localMap[docId], ...patch } as ResponseSessionRecord;
    writeLocalMap(LOCAL_SESSIONS_KEY, localMap);
  }
  await setDoc(doc(db, COLLECTION_NAME, docId), patch, { merge: true });
}

export async function getRecentResponseSessions(classId?: string): Promise<ResponseSessionRecord[]> {
  try {
    const q = query(
      collection(db, COLLECTION_NAME),
      where('kind', '==', 'aic_response_session')
    );
    const snap = await getDocs(q);
    const list: ResponseSessionRecord[] = [];
    snap.forEach((d) => {
      const data = d.data() as ResponseSessionRecord;
      if (!classId || data.classId === classId) list.push(data);
    });
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    const localMap = readLocalMap<ResponseSessionRecord>(LOCAL_SESSIONS_KEY);
    return Object.values(localMap)
      .filter((s) => !classId || s.classId === classId)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }
}

export function subscribeResponseSession(
  sessionId: string,
  onChange: (session: ResponseSessionRecord | null) => void
): () => void {
  const ref = doc(db, COLLECTION_NAME, sessionDocId(sessionId));
  return onSnapshot(
    ref,
    (snap) => {
      onChange(snap.exists() ? (snap.data() as ResponseSessionRecord) : null);
    },
    (err) => {
      console.warn('subscribeResponseSession note:', err);
    }
  );
}

// ==================== STUDENT ANSWERS & GESTURE EVENTS ====================

export async function saveStudentAnswerRecord(
  record: StudentAnswerRecord,
  event?: GestureEventRecord
): Promise<void> {
  const aDocId = answerDocId(record.sessionId, record.questionId, record.studentId);
  const localMap = readLocalMap<StudentAnswerRecord>(LOCAL_ANSWERS_KEY);
  localMap[aDocId] = record;
  writeLocalMap(LOCAL_ANSWERS_KEY, localMap);

  const batch = writeBatch(db);
  batch.set(doc(db, COLLECTION_NAME, aDocId), sanitizeForFirestore(record));
  if (event) {
    batch.set(doc(db, COLLECTION_NAME, eventDocId(event.id)), sanitizeForFirestore(event));
  }
  await batch.commit();
}

export async function saveManualAnswerOverride(params: {
  session: ResponseSessionRecord;
  student: SeatPositionRecord;
  questionId: string;
  questionNumber: number;
  answer: AnswerChoice;
  existing?: StudentAnswerRecord | null;
  teacherId: string;
  teacherName: string;
  note?: string;
}): Promise<StudentAnswerRecord> {
  const now = Date.now();
  const fingerMap: Record<AnswerChoice, number> = { A: 1, B: 2, C: 3, D: 4 };
  const entry = {
    answer: params.answer,
    confidence: 1,
    status: 'CONFIRMED' as const,
    source: 'manual_override' as CvSourceMode,
    reason: params.note || 'MANUAL_TEACHER_OVERRIDE',
    changedBy: params.teacherName,
    timestamp: now,
  };

  const rec: StudentAnswerRecord = params.existing
    ? {
        ...params.existing,
        fingerCount: fingerMap[params.answer],
        answer: params.answer,
        confidence: 1,
        status: 'CONFIRMED',
        source: 'manual_override',
        isConfirmedByTeacher: true,
        updatedAt: now,
        history: [...(params.existing.history || []), entry],
      }
    : {
        id: buildAnswerDocKey(params.session.id, params.questionId, params.student.studentId),
        schemaVersion: AI_CLASSROOM_SCHEMA_VERSION,
        kind: 'aic_student_answer',
        sessionId: params.session.id,
        classId: params.session.classId,
        examId: params.session.examId,
        questionId: params.questionId,
        questionNumber: params.questionNumber,
        studentId: params.student.studentId,
        studentCode: params.student.studentCode,
        studentName: params.student.studentName,
        seatLabel: params.student.seatLabel,
        fingerCount: fingerMap[params.answer],
        answer: params.answer,
        confidence: 1,
        status: 'CONFIRMED',
        source: 'manual_override',
        isConfirmedByTeacher: true,
        firstDetectedAt: now,
        updatedAt: now,
        history: [entry],
      };

  await saveStudentAnswerRecord(rec);
  await addIntegrationLog({
    sessionId: params.session.id,
    classId: params.session.classId,
    action: 'MANUAL_ANSWER_OVERRIDE',
    status: 'SUCCESS',
    actorId: params.teacherId,
    actorName: params.teacherName,
    summary: `Giáo viên sửa đáp án câu ${params.questionNumber} của ${params.student.studentName} (${params.student.studentCode}) -> ${params.answer}`,
    recordCount: 1,
  });
  return rec;
}

export async function getSessionAnswers(sessionId: string): Promise<StudentAnswerRecord[]> {
  const q = query(
    collection(db, COLLECTION_NAME),
    where('kind', '==', 'aic_student_answer')
  );
  const snap = await getDocs(q);
  const rows: StudentAnswerRecord[] = [];
  snap.forEach((d) => {
    const data = d.data() as StudentAnswerRecord;
    if (data.sessionId === sessionId) rows.push(data);
  });
  return rows;
}

export function subscribeSessionAnswers(
  sessionId: string,
  onChange: (answers: StudentAnswerRecord[]) => void
): () => void {
  const q = query(
    collection(db, COLLECTION_NAME),
    where('kind', '==', 'aic_student_answer')
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows: StudentAnswerRecord[] = [];
      snap.forEach((d) => {
        const data = d.data() as StudentAnswerRecord;
        if (data.sessionId === sessionId) rows.push(data);
      });
      onChange(rows);
    },
    (err) => {
      console.warn('subscribeSessionAnswers note:', err);
    }
  );
}

export async function batchUpdateSessionAnswers(answers: StudentAnswerRecord[]): Promise<void> {
  if (!answers.length) return;
  const batchSize = 400;
  for (let i = 0; i < answers.length; i += batchSize) {
    const chunk = answers.slice(i, i + batchSize);
    const batch = writeBatch(db);
    for (const rec of chunk) {
      batch.set(
        doc(db, COLLECTION_NAME, answerDocId(rec.sessionId, rec.questionId, rec.studentId)),
        sanitizeForFirestore(rec),
        { merge: true }
      );
    }
    await batch.commit();
  }
}

// ==================== INTEGRATION LOGS ====================

export async function addIntegrationLog(
  input: Omit<IntegrationLogRecord, 'id' | 'schemaVersion' | 'kind' | 'timestamp'>
): Promise<void> {
  const now = Date.now();
  const id = `l_${now}_${Math.random().toString(36).slice(2, 6)}`;
  const record: IntegrationLogRecord = {
    ...input,
    id,
    schemaVersion: AI_CLASSROOM_SCHEMA_VERSION,
    kind: 'aic_integration_log',
    timestamp: now,
  };
  try {
    await setDoc(doc(db, COLLECTION_NAME, logDocId(id)), sanitizeForFirestore(record));
  } catch (err) {
    console.warn('addIntegrationLog note:', err);
  }
}

export async function getIntegrationLogs(sessionId?: string): Promise<IntegrationLogRecord[]> {
  try {
    const q = query(
      collection(db, COLLECTION_NAME),
      where('kind', '==', 'aic_integration_log')
    );
    const snap = await getDocs(q);
    const logs: IntegrationLogRecord[] = [];
    snap.forEach((d) => {
      const data = d.data() as IntegrationLogRecord;
      if (!sessionId || data.sessionId === sessionId) logs.push(data);
    });
    return logs.sort((a, b) => b.timestamp - a.timestamp).slice(0, 100);
  } catch {
    return [];
  }
}

// ==================== BACKUP & ROLLBACK (MIGRATION SAFETY) ====================

export async function exportAIClassroomBackup(
  exportedBy: string,
  classId?: string
): Promise<AIClassroomBackupSnapshot> {
  const kinds = [
    'aic_seat_position',
    'aic_response_session',
    'aic_student_answer',
    'aic_gesture_event',
    'aic_integration_log',
  ];

  const results = await Promise.all(
    kinds.map((k) => getDocs(query(collection(db, COLLECTION_NAME), where('kind', '==', k))))
  );

  const filterClass = <T extends { classId?: string }>(items: T[]) =>
    classId ? items.filter((i) => !i.classId || i.classId === classId) : items;

  const snapshot: AIClassroomBackupSnapshot = {
    schemaVersion: AI_CLASSROOM_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    exportedBy,
    classId,
    seatPositions: filterClass(results[0].docs.map((d) => d.data() as SeatPositionRecord)),
    sessions: filterClass(results[1].docs.map((d) => d.data() as ResponseSessionRecord)),
    studentAnswers: filterClass(results[2].docs.map((d) => d.data() as StudentAnswerRecord)),
    gestureEvents: filterClass(results[3].docs.map((d) => d.data() as GestureEventRecord)),
    integrationLogs: filterClass(results[4].docs.map((d) => d.data() as IntegrationLogRecord)),
  };

  await addIntegrationLog({
    classId,
    action: 'BACKUP_SNAPSHOT',
    status: 'SUCCESS',
    actorId: exportedBy,
    actorName: exportedBy,
    summary: `Xuất bản sao lưu AI Classroom (${snapshot.seatPositions.length} ghế, ${snapshot.sessions.length} phiên, ${snapshot.studentAnswers.length} đáp án)`,
    recordCount: snapshot.seatPositions.length + snapshot.sessions.length + snapshot.studentAnswers.length,
  });

  return snapshot;
}

export async function restoreAIClassroomBackup(
  snapshot: AIClassroomBackupSnapshot,
  actorId: string,
  actorName: string
): Promise<{ restoredCount: number }> {
  const items: Array<{ id: string; data: any }> = [];

  for (const s of snapshot.seatPositions || []) {
    items.push({ id: seatDocId(s.classId, s.studentId), data: s });
  }
  for (const sess of snapshot.sessions || []) {
    items.push({ id: sessionDocId(sess.id), data: sess });
  }
  for (const ans of snapshot.studentAnswers || []) {
    items.push({ id: answerDocId(ans.sessionId, ans.questionId, ans.studentId), data: ans });
  }

  let restoredCount = 0;
  const batchSize = 400;
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const batch = writeBatch(db);
    for (const item of chunk) {
      batch.set(doc(db, COLLECTION_NAME, item.id), sanitizeForFirestore(item.data), { merge: true });
      restoredCount += 1;
    }
    await batch.commit();
  }

  await addIntegrationLog({
    classId: snapshot.classId,
    action: 'ROLLBACK_SNAPSHOT',
    status: 'SUCCESS',
    actorId,
    actorName,
    summary: `Khôi phục / rollback thành công ${restoredCount} bản ghi AI Classroom từ snapshot ${snapshot.exportedAt}`,
    recordCount: restoredCount,
  });

  return { restoredCount };
}

export async function setSessionStatus(
  sessionId: string,
  status: SessionStatus,
  extra?: Partial<ResponseSessionRecord>
): Promise<void> {
  await updateResponseSession(sessionId, {
    status,
    ...(status === 'open' ? { questionOpenedAt: Date.now(), questionClosedAt: null } : {}),
    ...(status === 'closed' ? { questionClosedAt: Date.now() } : {}),
    ...extra,
  });
}

export async function deleteAIClassroomSession(sessionId: string): Promise<void> {
  const answers = await getSessionAnswers(sessionId);
  const batch = writeBatch(db);
  batch.delete(doc(db, COLLECTION_NAME, sessionDocId(sessionId)));
  for (const a of answers) {
    batch.delete(doc(db, COLLECTION_NAME, answerDocId(a.sessionId, a.questionId, a.studentId)));
  }
  await batch.commit();
}

export async function getResponseSessionById(sessionId: string): Promise<ResponseSessionRecord | null> {
  const snap = await getDoc(doc(db, COLLECTION_NAME, sessionDocId(sessionId)));
  return snap.exists() ? (snap.data() as ResponseSessionRecord) : null;
}
