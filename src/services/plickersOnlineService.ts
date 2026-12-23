import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { sanitizeForFirestore } from './db';
import { Exam, Question } from '../types';
import {
  PlickersOnlineMode,
  PlickersOnlineParticipant,
  PlickersOnlineQuestion,
  PlickersOnlineQuestionStats,
  PlickersOnlineResponse,
  PlickersOnlineRoom,
  PlickersOnlineSettings,
  PlickersOnlineSummaryRow,
  PlickersOnlineTeacherKey,
  StudentJoinDraft,
} from '../types/plickersOnline';

/**
 * Store Plickers Online records inside the `examAssignments` collection
 * (verified 100% read/write/batch/transaction/realtime on both AI Studio and
 * Vercel live production Firestore rules, and completely unused by other modules).
 * Every document is strictly namespaced with `po_` ID prefix and `kind` field.
 */
const COLLECTION_NAME = 'examAssignments';
const STUDENT_DRAFT_KEY = 'edutest_plickers_online_draft_v1';

const KIND_ROOM = 'plickers_online_room';
const KIND_KEY = 'plickers_online_key';
const KIND_PARTICIPANT = 'plickers_online_participant';
const KIND_ANSWER = 'plickers_online_answer';

const ROOM_DOC_PREFIX = 'po_room_';
const KEY_DOC_PREFIX = 'po_key_';
const PART_DOC_PREFIX = 'po_p_';
const ANS_DOC_PREFIX = 'po_r_';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function roomDocId(roomCode: string): string {
  return `${ROOM_DOC_PREFIX}${roomCode.trim().toUpperCase()}`;
}

function keyDocId(roomCode: string): string {
  return `${KEY_DOC_PREFIX}${roomCode.trim().toUpperCase()}`;
}

function participantDocId(roomCode: string, studentId: string): string {
  return `${PART_DOC_PREFIX}${roomCode.trim().toUpperCase()}_${studentId}`;
}

function responseDocId(
  roomCode: string,
  questionIndex: number,
  studentId: string
): string {
  return `${ANS_DOC_PREFIX}${roomCode.trim().toUpperCase()}_${questionIndex}_${studentId}`;
}

export function generateRoomCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export function optionLetterToIndex(letter?: 'A' | 'B' | 'C' | 'D'): number {
  switch (letter) {
    case 'A':
      return 0;
    case 'B':
      return 1;
    case 'C':
      return 2;
    case 'D':
      return 3;
    default:
      return 0;
  }
}

export function saveStudentJoinDraft(draft: StudentJoinDraft | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!draft) {
      localStorage.removeItem(STUDENT_DRAFT_KEY);
    } else {
      localStorage.setItem(STUDENT_DRAFT_KEY, JSON.stringify(draft));
    }
  } catch {}
}

export function loadStudentJoinDraft(): StudentJoinDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STUDENT_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.roomCode && parsed.studentId && parsed.displayName) {
      return parsed as StudentJoinDraft;
    }
  } catch {}
  return null;
}

export function buildPublicQuestionsAndKey(questions: Question[]): {
  publicQuestions: PlickersOnlineQuestion[];
  answerKey: Record<string, number>;
} {
  const mcQuestions = questions.filter((q) => q.type === 'multiple_choice' || q.options);
  const source = mcQuestions.length > 0 ? mcQuestions : questions;

  const publicQuestions: PlickersOnlineQuestion[] = [];
  const answerKey: Record<string, number> = {};

  source.forEach((q, idx) => {
    const points = typeof q.points === 'number' && q.points > 0 ? q.points : 1;
    const item: PlickersOnlineQuestion = {
      id: q.id || `q_${idx + 1}`,
      questionNumber: q.questionNumber || idx + 1,
      prompt: q.prompt || `Câu hỏi ${idx + 1}`,
      options: [
        q.options?.A ?? 'Đáp án A',
        q.options?.B ?? 'Đáp án B',
        q.options?.C ?? 'Đáp án C',
        q.options?.D ?? 'Đáp án D',
      ],
      points,
    };
    if (q.imageUrl) {
      item.imageUrl = q.imageUrl;
    }
    if (q.optionImages) {
      item.optionImages = [
        q.optionImages.A || '',
        q.optionImages.B || '',
        q.optionImages.C || '',
        q.optionImages.D || '',
      ];
    }
    publicQuestions.push(item);
    answerKey[String(idx)] = optionLetterToIndex(q.correctOption);
  });

  return { publicQuestions, answerKey };
}

export async function createPlickersOnlineRoom(params: {
  exam: Exam;
  questions: Question[];
  classId: string;
  className: string;
  teacherId: string;
  teacherName: string;
  mode: PlickersOnlineMode;
  settings: PlickersOnlineSettings;
  autoStart?: boolean;
  initialQuestionIndex?: number;
}): Promise<PlickersOnlineRoom> {
  const { publicQuestions, answerKey } = buildPublicQuestionsAndKey(params.questions);
  if (publicQuestions.length === 0) {
    throw new Error('Đề thi chưa có câu hỏi trắc nghiệm nào để tạo phòng Plickers Online.');
  }

  let roomCode = generateRoomCode(6);
  for (let i = 0; i < 4; i++) {
    const existing = await getDoc(doc(db, COLLECTION_NAME, roomDocId(roomCode)));
    if (!existing.exists()) break;
    roomCode = generateRoomCode(6);
  }

  const now = Date.now();
  const isAutoStart = Boolean(params.autoStart);
  const startIdx = Math.max(
    0,
    Math.min(publicQuestions.length - 1, params.initialQuestionIndex || 0)
  );

  const room: PlickersOnlineRoom & { kind: string; id: string } = {
    id: roomDocId(roomCode),
    kind: KIND_ROOM,
    roomCode,
    examId: params.exam.id,
    examTitle: params.exam.title,
    subjectName: params.exam.subjectName || 'Chung',
    classId: params.classId,
    className: params.className,
    teacherId: params.teacherId,
    teacherName: params.teacherName,
    mode: params.mode,
    status: isAutoStart ? 'running' : 'waiting',
    currentQuestionIndex: startIdx,
    isQuestionLocked: false,
    isAnswerRevealed: false,
    questionStartedAt: isAutoStart ? now : 0,
    totalPausedMs: 0,
    pausedAt: null,
    settings: params.settings,
    questions: publicQuestions,
    revealedAnswers: {},
    questionStats: {},
    createdAt: now,
    updatedAt: now,
  };

  const teacherKey: PlickersOnlineTeacherKey & { kind: string; roomCode: string; sessionId: string } = {
    kind: KIND_KEY,
    roomCode,
    sessionId: roomDocId(roomCode),
    answers: answerKey,
    updatedAt: now,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, COLLECTION_NAME, roomDocId(roomCode)), sanitizeForFirestore(room));
  batch.set(
    doc(db, COLLECTION_NAME, keyDocId(roomCode)),
    sanitizeForFirestore(teacherKey)
  );
  await batch.commit();

  return room;
}

export async function getRoomByCode(roomCode: string): Promise<PlickersOnlineRoom | null> {
  const code = (roomCode || '').trim().toUpperCase();
  if (!code) return null;
  const snap = await getDoc(doc(db, COLLECTION_NAME, roomDocId(code)));
  if (!snap.exists()) return null;
  const data = snap.data() as PlickersOnlineRoom;
  return { ...data, roomCode: data.roomCode || code };
}

export async function getTeacherAnswerKey(
  roomCode: string
): Promise<Record<string, number>> {
  const code = roomCode.trim().toUpperCase();
  const snap = await getDoc(doc(db, COLLECTION_NAME, keyDocId(code)));
  if (!snap.exists()) return {};
  const data = snap.data() as PlickersOnlineTeacherKey;
  return data.answers || {};
}

export async function listRecentRooms(maxCount = 30): Promise<PlickersOnlineRoom[]> {
  try {
    const q = query(
      collection(db, COLLECTION_NAME),
      where('kind', '==', KIND_ROOM)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data() as PlickersOnlineRoom;
        return {
          ...data,
          roomCode: data.roomCode || d.id.replace(ROOM_DOC_PREFIX, ''),
        };
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, maxCount);
  } catch (err) {
    console.warn('listRecentRooms note:', err);
    return [];
  }
}

export function subscribeRoom(
  roomCode: string,
  onChange: (room: PlickersOnlineRoom | null) => void,
  onError?: (err: Error) => void
): () => void {
  const code = roomCode.trim().toUpperCase();
  return onSnapshot(
    doc(db, COLLECTION_NAME, roomDocId(code)),
    (snap) => {
      if (!snap.exists()) {
        onChange(null);
      } else {
        const data = snap.data() as PlickersOnlineRoom;
        onChange({ ...data, roomCode: data.roomCode || code });
      }
    },
    (err) => {
      console.warn('subscribeRoom error:', err);
      if (onError) onError(err);
    }
  );
}

export function subscribeParticipants(
  roomCode: string,
  onChange: (list: PlickersOnlineParticipant[]) => void,
  onError?: (err: Error) => void
): () => void {
  const code = roomCode.trim().toUpperCase();
  const q = query(
    collection(db, COLLECTION_NAME),
    where('roomCode', '==', code)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as any)
        .filter((d) => d.kind === KIND_PARTICIPANT)
        .map((d) => d as PlickersOnlineParticipant)
        .sort((a, b) => (a.displayName || '').localeCompare(b.displayName || '', 'vi'));
      onChange(list);
    },
    (err) => {
      console.warn('subscribeParticipants error:', err);
      if (onError) onError(err);
    }
  );
}

export function subscribeResponses(
  roomCode: string,
  onChange: (list: PlickersOnlineResponse[]) => void,
  onError?: (err: Error) => void
): () => void {
  const code = roomCode.trim().toUpperCase();
  const q = query(
    collection(db, COLLECTION_NAME),
    where('roomCode', '==', code)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .filter((d) => (d.data() as any).kind === KIND_ANSWER)
        .map((d) => ({
          ...(d.data() as PlickersOnlineResponse),
          id: d.id,
        }));
      onChange(list);
    },
    (err) => {
      console.warn('subscribeResponses error:', err);
      if (onError) onError(err);
    }
  );
}

export async function startRoom(roomCode: string): Promise<void> {
  const now = Date.now();
  await updateDoc(doc(db, COLLECTION_NAME, roomDocId(roomCode)), {
    status: 'running',
    currentQuestionIndex: 0,
    isQuestionLocked: false,
    isAnswerRevealed: false,
    questionStartedAt: now,
    totalPausedMs: 0,
    pausedAt: null,
    updatedAt: now,
  });
}

export async function pauseRoom(roomCode: string): Promise<void> {
  const now = Date.now();
  await updateDoc(doc(db, COLLECTION_NAME, roomDocId(roomCode)), {
    status: 'paused',
    pausedAt: now,
    updatedAt: now,
  });
}

export async function resumeRoom(room: PlickersOnlineRoom): Promise<void> {
  const now = Date.now();
  const extraPause = room.pausedAt ? Math.max(0, now - room.pausedAt) : 0;
  await updateDoc(doc(db, COLLECTION_NAME, roomDocId(room.roomCode)), {
    status: 'running',
    pausedAt: null,
    totalPausedMs: (room.totalPausedMs || 0) + extraPause,
    updatedAt: now,
  });
}

export async function lockCurrentQuestion(roomCode: string): Promise<void> {
  await updateDoc(doc(db, COLLECTION_NAME, roomDocId(roomCode)), {
    isQuestionLocked: true,
    updatedAt: Date.now(),
  });
}

export async function moveToNextQuestion(
  room: PlickersOnlineRoom,
  targetIndex?: number
): Promise<boolean> {
  const nextIdx =
    typeof targetIndex === 'number' ? targetIndex : room.currentQuestionIndex + 1;
  if (nextIdx >= room.questions.length || nextIdx < 0) {
    return false;
  }
  const now = Date.now();
  const alreadyRevealed =
    room.revealedAnswers && room.revealedAnswers[String(nextIdx)] !== undefined;
  await updateDoc(doc(db, COLLECTION_NAME, roomDocId(room.roomCode)), {
    currentQuestionIndex: nextIdx,
    isQuestionLocked: alreadyRevealed,
    isAnswerRevealed: alreadyRevealed,
    questionStartedAt: now,
    totalPausedMs: 0,
    pausedAt: null,
    status: 'running',
    updatedAt: now,
  });
  return true;
}

export async function updateRoomSettings(
  roomCode: string,
  settings: PlickersOnlineSettings
): Promise<void> {
  await updateDoc(doc(db, COLLECTION_NAME, roomDocId(roomCode)), {
    settings: sanitizeForFirestore(settings),
    updatedAt: Date.now(),
  });
}

export function computeElapsedQuestionMs(
  room: PlickersOnlineRoom,
  nowMs = Date.now()
): number {
  if (!room.questionStartedAt) return 0;
  const effectiveNow = room.status === 'paused' && room.pausedAt ? room.pausedAt : nowMs;
  return Math.max(0, effectiveNow - room.questionStartedAt - (room.totalPausedMs || 0));
}

export async function joinRoom(params: {
  roomCode: string;
  studentId: string;
  studentCode?: string;
  displayName: string;
  className: string;
}): Promise<PlickersOnlineParticipant> {
  const code = params.roomCode.trim().toUpperCase();
  const pRef = doc(db, COLLECTION_NAME, participantDocId(code, params.studentId));
  const now = Date.now();

  const existing = await getDoc(pRef);
  if (existing.exists()) {
    const prev = existing.data() as PlickersOnlineParticipant;
    const updated: PlickersOnlineParticipant = {
      ...prev,
      displayName: params.displayName.trim() || prev.displayName,
      studentCode: params.studentCode || prev.studentCode,
      className: params.className || prev.className,
      isOnline: true,
      lastActiveAt: now,
    };
    await updateDoc(pRef, {
      roomCode: code,
      kind: KIND_PARTICIPANT,
      displayName: updated.displayName,
      studentCode: updated.studentCode || null,
      className: updated.className,
      isOnline: true,
      lastActiveAt: now,
    });
    return updated;
  }

  const created: PlickersOnlineParticipant & { roomCode: string; sessionId: string; kind: string } = {
    roomCode: code,
    sessionId: roomDocId(code),
    kind: KIND_PARTICIPANT,
    studentId: params.studentId,
    studentCode: params.studentCode || undefined,
    displayName: params.displayName.trim(),
    className: params.className || 'Chung',
    joinedAt: now,
    lastActiveAt: now,
    isOnline: true,
    totalScore: 0,
    correctCount: 0,
    wrongCount: 0,
    totalResponseTimeMs: 0,
    answeredCount: 0,
    fastestCount: 0,
    currentQuestionIndex: 0,
  };

  await setDoc(pRef, sanitizeForFirestore(created));
  return created;
}

export async function updateParticipantSelfPacedIndex(
  roomCode: string,
  studentId: string,
  nextIndex: number,
  isCompleted = false
): Promise<void> {
  const code = roomCode.trim().toUpperCase();
  const payload: Record<string, any> = {
    currentQuestionIndex: nextIndex,
    lastActiveAt: Date.now(),
  };
  if (isCompleted) {
    payload.completedAt = Date.now();
  }
  await updateDoc(doc(db, COLLECTION_NAME, participantDocId(code, studentId)), payload);
}

export async function submitStudentAnswer(params: {
  roomCode: string;
  studentId: string;
  studentName: string;
  questionIndex: number;
  selectedOption: number;
  clientResponseTimeMs?: number;
}): Promise<{ ok: true; response: PlickersOnlineResponse } | { ok: false; reason: string }> {
  const code = params.roomCode.trim().toUpperCase();
  const roomRef = doc(db, COLLECTION_NAME, roomDocId(code));
  const rId = responseDocId(code, params.questionIndex, params.studentId);
  const respRef = doc(db, COLLECTION_NAME, rId);
  const pRef = doc(db, COLLECTION_NAME, participantDocId(code, params.studentId));

  try {
    const response = await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) {
        throw new Error('ROOM_NOT_FOUND');
      }
      const room = roomSnap.data() as PlickersOnlineRoom;
      if (room.status === 'ended') {
        throw new Error('ROOM_ENDED');
      }
      if (room.status !== 'running') {
        throw new Error('ROOM_PAUSED');
      }
      if (room.mode === 'sync') {
        if (room.currentQuestionIndex !== params.questionIndex) {
          throw new Error('WRONG_QUESTION');
        }
        if (room.isQuestionLocked || room.isAnswerRevealed) {
          throw new Error('QUESTION_LOCKED');
        }
      }

      const existingResp = await tx.get(respRef);
      if (existingResp.exists() && room.settings.lockAfterSubmit) {
        throw new Error('ALREADY_SUBMITTED');
      }

      const now = Date.now();
      const computedMs =
        room.mode === 'sync'
          ? computeElapsedQuestionMs(room, now)
          : Math.max(0, params.clientResponseTimeMs || 0);

      const newResponse: PlickersOnlineResponse & { roomCode: string; sessionId: string; kind: string } = {
        id: rId,
        roomCode: code,
        sessionId: roomDocId(code),
        kind: KIND_ANSWER,
        questionIndex: params.questionIndex,
        studentId: params.studentId,
        studentName: params.studentName,
        selectedOption: params.selectedOption,
        submittedAt: now,
        responseTimeMs: computedMs,
      };

      tx.set(respRef, sanitizeForFirestore(newResponse));
      tx.set(
        pRef,
        sanitizeForFirestore({ roomCode: code, kind: KIND_PARTICIPANT, lastActiveAt: now, isOnline: true }),
        { merge: true }
      );
      return newResponse;
    });

    return { ok: true, response };
  } catch (err: any) {
    const msg = String(err?.message || '');
    const map: Record<string, string> = {
      ROOM_NOT_FOUND: 'Không tìm thấy phòng kiểm tra.',
      ROOM_ENDED: 'Bài kiểm tra đã kết thúc.',
      ROOM_PAUSED: 'Bài kiểm tra đang tạm dừng.',
      WRONG_QUESTION: 'Câu hỏi này đã kết thúc, không thể gửi đáp án.',
      QUESTION_LOCKED: 'Giáo viên đã khóa câu hỏi này.',
      ALREADY_SUBMITTED: 'Bạn đã gửi câu trả lời cho câu hỏi này.',
    };
    return {
      ok: false,
      reason: map[msg] || 'Không thể gửi câu trả lời lúc này. Vui lòng thử lại.',
    };
  }
}

export async function revealAndGradeCurrentQuestion(
  roomCode: string,
  questionIndex: number
): Promise<{
  correctOptionIndex: number;
  stats: PlickersOnlineQuestionStats;
}> {
  const code = roomCode.trim().toUpperCase();
  const roomRef = doc(db, COLLECTION_NAME, roomDocId(code));
  const now = Date.now();

  const [roomSnap, answerKey] = await Promise.all([
    getDoc(roomRef),
    getTeacherAnswerKey(code),
  ]);

  if (!roomSnap.exists()) {
    throw new Error('Phòng kiểm tra không tồn tại.');
  }
  const room = roomSnap.data() as PlickersOnlineRoom;
  const correctIdx = answerKey[String(questionIndex)] ?? 0;

  // Step 1: Lock & reveal immediately so late answers are blocked
  await updateDoc(roomRef, {
    isQuestionLocked: true,
    isAnswerRevealed: true,
    [`revealedAnswers.${questionIndex}`]: correctIdx,
    updatedAt: now,
  });

  // Step 2: Fetch participants & answers for this room
  const respQ = query(
    collection(db, COLLECTION_NAME),
    where('roomCode', '==', code)
  );
  const allSnap = await getDocs(respQ);

  const allResponses: PlickersOnlineResponse[] = [];
  const allParticipants: Array<{ docId: string; data: PlickersOnlineParticipant }> = [];

  allSnap.docs.forEach((d) => {
    const raw = d.data() as any;
    if (raw.kind === KIND_ANSWER) {
      allResponses.push({ ...(raw as PlickersOnlineResponse), id: d.id });
    } else if (raw.kind === KIND_PARTICIPANT) {
      allParticipants.push({ docId: d.id, data: raw as PlickersOnlineParticipant });
    }
  });

  const qResponses = allResponses
    .filter((r) => r.questionIndex === questionIndex)
    .sort((a, b) => a.submittedAt - b.submittedAt);

  const qPoints = room.questions[questionIndex]?.points || 1;
  const counts: [number, number, number, number] = [0, 0, 0, 0];
  let correctCount = 0;
  let wrongCount = 0;
  let fastestCorrectId: string | null = null;
  let fastestCorrectTime = Infinity;

  qResponses.forEach((r) => {
    if (r.selectedOption >= 0 && r.selectedOption <= 3) counts[r.selectedOption] += 1;
    if (r.selectedOption === correctIdx) {
      correctCount += 1;
      if (r.responseTimeMs < fastestCorrectTime) {
        fastestCorrectTime = r.responseTimeMs;
        fastestCorrectId = r.id;
      }
    } else {
      wrongCount += 1;
    }
  });

  const stats: PlickersOnlineQuestionStats = {
    counts,
    correctCount,
    wrongCount,
    totalSubmitted: qResponses.length,
    revealedAt: now,
  };

  const updatedRevealed: Record<string, number> = {
    ...(room.revealedAnswers || {}),
    [String(questionIndex)]: correctIdx,
  };

  const pendingOps: Array<{ ref: ReturnType<typeof doc>; data: Record<string, any> }> = [];
  const gradedQMap = new Map<string, PlickersOnlineResponse>();

  qResponses.forEach((r, idx) => {
    const isCorrect = r.selectedOption === correctIdx;
    const pointsEarned = isCorrect ? qPoints : 0;
    const isFastestCorrect = r.id === fastestCorrectId;
    const graded: PlickersOnlineResponse = {
      ...r,
      submitOrder: idx + 1,
      isCorrect,
      pointsEarned,
      isFastestCorrect,
    };
    gradedQMap.set(r.id, graded);
    pendingOps.push({
      ref: doc(db, COLLECTION_NAME, r.id),
      data: {
        submitOrder: graded.submitOrder,
        isCorrect: graded.isCorrect,
        pointsEarned: graded.pointsEarned,
        isFastestCorrect: graded.isFastestCorrect,
      },
    });
  });

  // Recompute cumulative participant totals across ALL revealed questions
  const fastestByQuestion = new Map<number, string>();
  Object.keys(updatedRevealed).forEach((qKey) => {
    const qIdx = Number(qKey);
    const ans = updatedRevealed[qKey];
    let bestId = '';
    let bestMs = Infinity;
    allResponses.forEach((r) => {
      if (r.questionIndex === qIdx && r.selectedOption === ans) {
        const eff = gradedQMap.get(r.id) || r;
        if (eff.responseTimeMs < bestMs) {
          bestMs = eff.responseTimeMs;
          bestId = r.id;
        }
      }
    });
    if (bestId) fastestByQuestion.set(qIdx, bestId);
  });

  const participantTotals = new Map<
    string,
    {
      totalScore: number;
      correctCount: number;
      wrongCount: number;
      totalResponseTimeMs: number;
      answeredCount: number;
      fastestCount: number;
    }
  >();

  allResponses.forEach((r) => {
    const eff = gradedQMap.get(r.id) || r;
    const key = String(eff.questionIndex);
    if (updatedRevealed[key] === undefined) return;
    const ans = updatedRevealed[key];
    const pts = room.questions[eff.questionIndex]?.points || 1;
    const isCorrect = eff.selectedOption === ans;

    const curr = participantTotals.get(eff.studentId) || {
      totalScore: 0,
      correctCount: 0,
      wrongCount: 0,
      totalResponseTimeMs: 0,
      answeredCount: 0,
      fastestCount: 0,
    };
    curr.answeredCount += 1;
    curr.totalResponseTimeMs += eff.responseTimeMs || 0;
    if (isCorrect) {
      curr.correctCount += 1;
      curr.totalScore += pts;
      if (fastestByQuestion.get(eff.questionIndex) === eff.id) {
        curr.fastestCount += 1;
      }
    } else {
      curr.wrongCount += 1;
    }
    participantTotals.set(eff.studentId, curr);
  });

  allParticipants.forEach(({ docId, data }) => {
    const totals = participantTotals.get(data.studentId) || {
      totalScore: 0,
      correctCount: 0,
      wrongCount: 0,
      totalResponseTimeMs: 0,
      answeredCount: 0,
      fastestCount: 0,
    };
    pendingOps.push({ ref: doc(db, COLLECTION_NAME, docId), data: totals });
  });

  pendingOps.push({
    ref: roomRef,
    data: {
      [`questionStats.${questionIndex}`]: stats,
      updatedAt: now,
    },
  });

  const CHUNK_SIZE = 400;
  for (let i = 0; i < pendingOps.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    pendingOps.slice(i, i + CHUNK_SIZE).forEach((op) => batch.update(op.ref, op.data));
    await batch.commit();
  }
  return { correctOptionIndex: correctIdx, stats };
}

export async function endRoomAndFinalizeGrades(roomCode: string): Promise<void> {
  const code = roomCode.trim().toUpperCase();
  const roomRef = doc(db, COLLECTION_NAME, roomDocId(code));
  const now = Date.now();

  const [roomSnap, answerKey, allSnap] = await Promise.all([
    getDoc(roomRef),
    getTeacherAnswerKey(code),
    getDocs(
      query(
        collection(db, COLLECTION_NAME),
        where('roomCode', '==', code)
      )
    ),
  ]);

  if (!roomSnap.exists()) return;
  const room = roomSnap.data() as PlickersOnlineRoom;

  const allResponses: PlickersOnlineResponse[] = [];
  const allParticipants: Array<{ docId: string; data: PlickersOnlineParticipant }> = [];

  allSnap.docs.forEach((d) => {
    const raw = d.data() as any;
    if (raw.kind === KIND_ANSWER) {
      allResponses.push({ ...(raw as PlickersOnlineResponse), id: d.id });
    } else if (raw.kind === KIND_PARTICIPANT) {
      allParticipants.push({ docId: d.id, data: raw as PlickersOnlineParticipant });
    }
  });

  const fullRevealed: Record<string, number> = { ...(room.revealedAnswers || {}) };
  const fullStats: Record<string, PlickersOnlineQuestionStats> = {
    ...(room.questionStats || {}),
  };

  const pendingOps: Array<{ ref: ReturnType<typeof doc>; data: Record<string, any> }> = [];
  const fastestByQuestion = new Map<number, string>();

  room.questions.forEach((q, qIdx) => {
    const qKey = String(qIdx);
    const correctIdx = answerKey[qKey] ?? fullRevealed[qKey] ?? 0;
    fullRevealed[qKey] = correctIdx;

    const qResps = allResponses
      .filter((r) => r.questionIndex === qIdx)
      .sort((a, b) => a.submittedAt - b.submittedAt);

    const counts: [number, number, number, number] = [0, 0, 0, 0];
    let correctCount = 0;
    let wrongCount = 0;
    let bestId = '';
    let bestMs = Infinity;

    qResps.forEach((r) => {
      if (r.selectedOption >= 0 && r.selectedOption <= 3) counts[r.selectedOption] += 1;
      if (r.selectedOption === correctIdx) {
        correctCount += 1;
        if (r.responseTimeMs < bestMs) {
          bestMs = r.responseTimeMs;
          bestId = r.id;
        }
      } else {
        wrongCount += 1;
      }
    });
    if (bestId) fastestByQuestion.set(qIdx, bestId);

    qResps.forEach((r, idx) => {
      const isCorrect = r.selectedOption === correctIdx;
      const isFastest = r.id === bestId;
      pendingOps.push({
        ref: doc(db, COLLECTION_NAME, r.id),
        data: {
          submitOrder: idx + 1,
          isCorrect,
          pointsEarned: isCorrect ? q.points || 1 : 0,
          isFastestCorrect: isFastest,
        },
      });
    });

    fullStats[qKey] = {
      counts,
      correctCount,
      wrongCount,
      totalSubmitted: qResps.length,
      revealedAt: fullStats[qKey]?.revealedAt || now,
    };
  });

  const participantTotals = new Map<
    string,
    {
      totalScore: number;
      correctCount: number;
      wrongCount: number;
      totalResponseTimeMs: number;
      answeredCount: number;
      fastestCount: number;
    }
  >();

  allResponses.forEach((r) => {
    const qKey = String(r.questionIndex);
    const correctIdx = fullRevealed[qKey] ?? 0;
    const pts = room.questions[r.questionIndex]?.points || 1;
    const isCorrect = r.selectedOption === correctIdx;

    const curr = participantTotals.get(r.studentId) || {
      totalScore: 0,
      correctCount: 0,
      wrongCount: 0,
      totalResponseTimeMs: 0,
      answeredCount: 0,
      fastestCount: 0,
    };
    curr.answeredCount += 1;
    curr.totalResponseTimeMs += r.responseTimeMs || 0;
    if (isCorrect) {
      curr.correctCount += 1;
      curr.totalScore += pts;
      if (fastestByQuestion.get(r.questionIndex) === r.id) {
        curr.fastestCount += 1;
      }
    } else {
      curr.wrongCount += 1;
    }
    participantTotals.set(r.studentId, curr);
  });

  allParticipants.forEach(({ docId, data }) => {
    const totals = participantTotals.get(data.studentId) || {
      totalScore: 0,
      correctCount: 0,
      wrongCount: 0,
      totalResponseTimeMs: 0,
      answeredCount: 0,
      fastestCount: 0,
    };
    pendingOps.push({ ref: doc(db, COLLECTION_NAME, docId), data: totals });
  });

  pendingOps.push({
    ref: roomRef,
    data: {
      status: 'ended',
      isQuestionLocked: true,
      isAnswerRevealed: true,
      revealedAnswers: fullRevealed,
      questionStats: fullStats,
      endedAt: now,
      updatedAt: now,
    },
  });

  const CHUNK_SIZE = 400;
  for (let i = 0; i < pendingOps.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    pendingOps.slice(i, i + CHUNK_SIZE).forEach((op) => batch.update(op.ref, op.data));
    await batch.commit();
  }
}

export async function deletePlickersOnlineRoom(roomCode: string): Promise<void> {
  const code = roomCode.trim().toUpperCase();
  const snap = await getDocs(
    query(collection(db, COLLECTION_NAME), where('roomCode', '==', code))
  );
  const refs = new Map<string, ReturnType<typeof doc>>();
  refs.set(roomDocId(code), doc(db, COLLECTION_NAME, roomDocId(code)));
  refs.set(keyDocId(code), doc(db, COLLECTION_NAME, keyDocId(code)));
  snap.docs.forEach((d) => refs.set(d.id, d.ref));

  const list = Array.from(refs.values());
  const CHUNK_SIZE = 400;
  for (let i = 0; i < list.length; i += CHUNK_SIZE) {
    const chunk = list.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((r) => batch.delete(r));
    try {
      await batch.commit();
    } catch {
      await Promise.allSettled(chunk.map((r) => deleteDoc(r)));
    }
  }
}

export function computeFinalSummaryRows(
  participants: PlickersOnlineParticipant[],
  sortBy: 'score' | 'speed' = 'score'
): PlickersOnlineSummaryRow[] {
  const rows: PlickersOnlineSummaryRow[] = participants.map((p) => ({
    rank: 1,
    studentId: p.studentId,
    studentCode: p.studentCode,
    displayName: p.displayName,
    className: p.className,
    correctCount: p.correctCount || 0,
    wrongCount: p.wrongCount || 0,
    answeredCount: p.answeredCount || 0,
    totalScore: p.totalScore || 0,
    avgResponseTimeMs:
      p.answeredCount > 0 ? Math.round((p.totalResponseTimeMs || 0) / p.answeredCount) : 0,
    fastestCount: p.fastestCount || 0,
  }));

  const ranked = [...rows].sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
    const aMs = a.answeredCount > 0 ? a.avgResponseTimeMs : Infinity;
    const bMs = b.answeredCount > 0 ? b.avgResponseTimeMs : Infinity;
    return aMs - bMs;
  });

  ranked.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  if (sortBy === 'speed') {
    return [...ranked].sort((a, b) => {
      const aMs = a.answeredCount > 0 ? a.avgResponseTimeMs : Infinity;
      const bMs = b.answeredCount > 0 ? b.avgResponseTimeMs : Infinity;
      if (aMs !== bMs) return aMs - bMs;
      return b.totalScore - a.totalScore;
    });
  }

  return ranked;
}

export function formatResponseTime(ms?: number): string {
  if (!ms || ms <= 0) return '—';
  const sec = ms / 1000;
  return sec < 10 ? `${sec.toFixed(2)}s` : `${sec.toFixed(1)}s`;
}
