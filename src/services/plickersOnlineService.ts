import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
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

const ROOMS_COLLECTION = 'plickersOnlineRooms';
const STUDENT_DRAFT_KEY = 'edutest_plickers_online_draft_v1';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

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
  // Prefer multiple-choice questions that have options A/B/C/D
  const mcQuestions = questions.filter((q) => q.type === 'multiple_choice' || q.options);
  const source = mcQuestions.length > 0 ? mcQuestions : questions;

  const publicQuestions: PlickersOnlineQuestion[] = [];
  const answerKey: Record<string, number> = {};

  source.forEach((q, idx) => {
    const points = typeof q.points === 'number' && q.points > 0 ? q.points : 1;
    publicQuestions.push({
      id: q.id || `q_${idx + 1}`,
      questionNumber: q.questionNumber || idx + 1,
      prompt: q.prompt || `Câu hỏi ${idx + 1}`,
      imageUrl: q.imageUrl || undefined,
      options: [
        q.options?.A ?? 'Đáp án A',
        q.options?.B ?? 'Đáp án B',
        q.options?.C ?? 'Đáp án C',
        q.options?.D ?? 'Đáp án D',
      ],
      optionImages: q.optionImages
        ? [
            q.optionImages.A || '',
            q.optionImages.B || '',
            q.optionImages.C || '',
            q.optionImages.D || '',
          ]
        : undefined,
      points,
    });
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
}): Promise<PlickersOnlineRoom> {
  const { publicQuestions, answerKey } = buildPublicQuestionsAndKey(params.questions);
  if (publicQuestions.length === 0) {
    throw new Error('Đề thi chưa có câu hỏi trắc nghiệm nào để tạo phòng Plickers Online.');
  }

  let roomCode = generateRoomCode(6);
  // Ensure uniqueness
  for (let i = 0; i < 4; i++) {
    const existing = await getDoc(doc(db, ROOMS_COLLECTION, roomCode));
    if (!existing.exists()) break;
    roomCode = generateRoomCode(6);
  }

  const now = Date.now();
  const room: PlickersOnlineRoom = {
    roomCode,
    examId: params.exam.id,
    examTitle: params.exam.title,
    subjectName: params.exam.subjectName || 'Chung',
    classId: params.classId,
    className: params.className,
    teacherId: params.teacherId,
    teacherName: params.teacherName,
    mode: params.mode,
    status: 'waiting',
    currentQuestionIndex: 0,
    isQuestionLocked: false,
    isAnswerRevealed: false,
    questionStartedAt: 0,
    totalPausedMs: 0,
    pausedAt: null,
    settings: params.settings,
    questions: publicQuestions,
    revealedAnswers: {},
    questionStats: {},
    createdAt: now,
    updatedAt: now,
  };

  const teacherKey: PlickersOnlineTeacherKey = {
    answers: answerKey,
    updatedAt: now,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, ROOMS_COLLECTION, roomCode), sanitizeForFirestore(room));
  batch.set(
    doc(db, ROOMS_COLLECTION, roomCode, 'teacherKey', 'answers'),
    sanitizeForFirestore(teacherKey)
  );
  await batch.commit();

  return room;
}

export async function getRoomByCode(roomCode: string): Promise<PlickersOnlineRoom | null> {
  const code = (roomCode || '').trim().toUpperCase();
  if (!code) return null;
  const snap = await getDoc(doc(db, ROOMS_COLLECTION, code));
  if (!snap.exists()) return null;
  return { ...(snap.data() as PlickersOnlineRoom), roomCode: snap.id };
}

export async function getTeacherAnswerKey(
  roomCode: string
): Promise<Record<string, number>> {
  const code = roomCode.trim().toUpperCase();
  const snap = await getDoc(doc(db, ROOMS_COLLECTION, code, 'teacherKey', 'answers'));
  if (!snap.exists()) return {};
  const data = snap.data() as PlickersOnlineTeacherKey;
  return data.answers || {};
}

export async function listRecentRooms(maxCount = 30): Promise<PlickersOnlineRoom[]> {
  try {
    const q = query(
      collection(db, ROOMS_COLLECTION),
      orderBy('createdAt', 'desc'),
      limit(maxCount)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as PlickersOnlineRoom),
      roomCode: d.id,
    }));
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
    doc(db, ROOMS_COLLECTION, code),
    (snap) => {
      if (!snap.exists()) {
        onChange(null);
      } else {
        onChange({ ...(snap.data() as PlickersOnlineRoom), roomCode: snap.id });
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
  onChange: (list: PlickersOnlineParticipant[]) => void
): () => void {
  const code = roomCode.trim().toUpperCase();
  return onSnapshot(
    collection(db, ROOMS_COLLECTION, code, 'participants'),
    (snap) => {
      const list = snap.docs
        .map((d) => ({ ...(d.data() as PlickersOnlineParticipant), studentId: d.id }))
        .sort((a, b) => a.displayName.localeCompare(b.displayName, 'vi'));
      onChange(list);
    },
    (err) => console.warn('subscribeParticipants error:', err)
  );
}

export function subscribeResponses(
  roomCode: string,
  onChange: (list: PlickersOnlineResponse[]) => void
): () => void {
  const code = roomCode.trim().toUpperCase();
  return onSnapshot(
    collection(db, ROOMS_COLLECTION, code, 'responses'),
    (snap) => {
      const list = snap.docs.map((d) => ({
        ...(d.data() as PlickersOnlineResponse),
        id: d.id,
      }));
      onChange(list);
    },
    (err) => console.warn('subscribeResponses error:', err)
  );
}

export async function startRoom(roomCode: string): Promise<void> {
  const now = Date.now();
  await updateDoc(doc(db, ROOMS_COLLECTION, roomCode.toUpperCase()), {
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
  await updateDoc(doc(db, ROOMS_COLLECTION, roomCode.toUpperCase()), {
    status: 'paused',
    pausedAt: now,
    updatedAt: now,
  });
}

export async function resumeRoom(room: PlickersOnlineRoom): Promise<void> {
  const now = Date.now();
  const extraPause = room.pausedAt ? Math.max(0, now - room.pausedAt) : 0;
  await updateDoc(doc(db, ROOMS_COLLECTION, room.roomCode), {
    status: 'running',
    pausedAt: null,
    totalPausedMs: (room.totalPausedMs || 0) + extraPause,
    updatedAt: now,
  });
}

export async function lockCurrentQuestion(roomCode: string): Promise<void> {
  await updateDoc(doc(db, ROOMS_COLLECTION, roomCode.toUpperCase()), {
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
  await updateDoc(doc(db, ROOMS_COLLECTION, room.roomCode), {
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
  await updateDoc(doc(db, ROOMS_COLLECTION, roomCode.toUpperCase()), {
    settings: sanitizeForFirestore(settings),
    updatedAt: Date.now(),
  });
}

/**
 * Computes exact elapsed ms for the current question accounting for pause intervals.
 */
export function computeElapsedQuestionMs(
  room: PlickersOnlineRoom,
  nowMs = Date.now()
): number {
  if (!room.questionStartedAt) return 0;
  const effectiveNow = room.status === 'paused' && room.pausedAt ? room.pausedAt : nowMs;
  return Math.max(0, effectiveNow - room.questionStartedAt - (room.totalPausedMs || 0));
}

/**
 * Idempotently registers a student into the room while preserving existing score on reconnect.
 */
export async function joinRoom(params: {
  roomCode: string;
  studentId: string;
  studentCode?: string;
  displayName: string;
  className: string;
}): Promise<PlickersOnlineParticipant> {
  const code = params.roomCode.trim().toUpperCase();
  const participantRef = doc(db, ROOMS_COLLECTION, code, 'participants', params.studentId);
  const now = Date.now();

  const existing = await getDoc(participantRef);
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
    await updateDoc(participantRef, {
      displayName: updated.displayName,
      studentCode: updated.studentCode || null,
      className: updated.className,
      isOnline: true,
      lastActiveAt: now,
    });
    return updated;
  }

  const created: PlickersOnlineParticipant = {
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

  await setDoc(participantRef, sanitizeForFirestore(created));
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
  await updateDoc(doc(db, ROOMS_COLLECTION, code, 'participants', studentId), payload);
}

/**
 * Atomically submits a student answer via Firestore transaction.
 * Rejects late answers if teacher locked/revealed the question or changed question in sync mode.
 */
export async function submitStudentAnswer(params: {
  roomCode: string;
  studentId: string;
  studentName: string;
  questionIndex: number;
  selectedOption: number; // 0..3
  clientResponseTimeMs?: number;
}): Promise<{ ok: true; response: PlickersOnlineResponse } | { ok: false; reason: string }> {
  const code = params.roomCode.trim().toUpperCase();
  const roomRef = doc(db, ROOMS_COLLECTION, code);
  const respId = `${params.questionIndex}_${params.studentId}`;
  const respRef = doc(db, ROOMS_COLLECTION, code, 'responses', respId);
  const participantRef = doc(db, ROOMS_COLLECTION, code, 'participants', params.studentId);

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

      const newResponse: PlickersOnlineResponse = {
        id: respId,
        questionIndex: params.questionIndex,
        studentId: params.studentId,
        studentName: params.studentName,
        selectedOption: params.selectedOption,
        submittedAt: now,
        responseTimeMs: computedMs,
      };

      tx.set(respRef, sanitizeForFirestore(newResponse));
      tx.set(
        participantRef,
        sanitizeForFirestore({ lastActiveAt: now, isOnline: true }),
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
    return { ok: false, reason: map[msg] || 'Không thể gửi câu trả lời lúc này. Vui lòng thử lại.' };
  }
}

/**
 * Teacher action: HIỂN THỊ ĐÁP ÁN ĐÚNG
 * 1. Immediately locks & reveals the question so no late submissions can enter.
 * 2. Grades all submitted answers, assigns submitOrder & fastest correct flag.
 * 3. Recomputes participant cumulative totals & question statistics in a batch.
 */
export async function revealAndGradeCurrentQuestion(
  roomCode: string,
  questionIndex: number
): Promise<{
  correctOptionIndex: number;
  stats: PlickersOnlineQuestionStats;
}> {
  const code = roomCode.trim().toUpperCase();
  const roomRef = doc(db, ROOMS_COLLECTION, code);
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

  // Step 1: Atomically lock & reveal immediately so late students are blocked
  await updateDoc(roomRef, {
    isQuestionLocked: true,
    isAnswerRevealed: true,
    [`revealedAnswers.${questionIndex}`]: correctIdx,
    updatedAt: now,
  });

  // Step 2: Fetch responses & participants to grade cleanly and deterministically
  const [respSnap, partSnap] = await Promise.all([
    getDocs(collection(db, ROOMS_COLLECTION, code, 'responses')),
    getDocs(collection(db, ROOMS_COLLECTION, code, 'participants')),
  ]);

  const allResponses = respSnap.docs.map((d) => ({
    ...(d.data() as PlickersOnlineResponse),
    id: d.id,
  }));

  const qResponses = allResponses
    .filter((r) => r.questionIndex === questionIndex)
    .sort((a, b) => a.submittedAt - b.submittedAt);

  const qPoints = room.questions[questionIndex]?.points || 1;
  const counts: [number, number, number, number] = [0, 0, 0, 0];
  let correctCount = 0;
  let wrongCount = 0;
  let fastestCorrectId: string | null = null;
  let fastestCorrectTime = Infinity;

  // Determine fastest correct submission
  qResponses.forEach((r) => {
    if (r.selectedOption >= 0 && r.selectedOption <= 3) {
      counts[r.selectedOption] += 1;
    }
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

  // Update response docs with graded status + recompute full participant totals from revealed questions
  const updatedRevealed: Record<string, number> = {
    ...(room.revealedAnswers || {}),
    [String(questionIndex)]: correctIdx,
  };

  const gradedQMap = new Map<string, PlickersOnlineResponse>();
  const batch = writeBatch(db);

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
    batch.update(doc(db, ROOMS_COLLECTION, code, 'responses', r.id), {
      submitOrder: graded.submitOrder,
      isCorrect: graded.isCorrect,
      pointsEarned: graded.pointsEarned,
      isFastestCorrect: graded.isFastestCorrect,
    });
  });

  // Recompute cumulative stats across ALL revealed questions for idempotency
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

  // First track fastest correct per question across all revealed questions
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

  partSnap.docs.forEach((pDoc) => {
    const totals = participantTotals.get(pDoc.id) || {
      totalScore: 0,
      correctCount: 0,
      wrongCount: 0,
      totalResponseTimeMs: 0,
      answeredCount: 0,
      fastestCount: 0,
    };
    batch.update(doc(db, ROOMS_COLLECTION, code, 'participants', pDoc.id), totals);
  });

  batch.update(roomRef, {
    [`questionStats.${questionIndex}`]: stats,
    updatedAt: now,
  });

  await batch.commit();

  return { correctOptionIndex: correctIdx, stats };
}

/**
 * Ends the room and grades ALL questions so final summary table is 100% accurate
 * (especially important for Self-Paced mode).
 */
export async function endRoomAndFinalizeGrades(roomCode: string): Promise<void> {
  const code = roomCode.trim().toUpperCase();
  const roomRef = doc(db, ROOMS_COLLECTION, code);
  const now = Date.now();

  const [roomSnap, answerKey, respSnap, partSnap] = await Promise.all([
    getDoc(roomRef),
    getTeacherAnswerKey(code),
    getDocs(collection(db, ROOMS_COLLECTION, code, 'responses')),
    getDocs(collection(db, ROOMS_COLLECTION, code, 'participants')),
  ]);

  if (!roomSnap.exists()) return;
  const room = roomSnap.data() as PlickersOnlineRoom;
  const allResponses = respSnap.docs.map((d) => ({
    ...(d.data() as PlickersOnlineResponse),
    id: d.id,
  }));

  const fullRevealed: Record<string, number> = { ...(room.revealedAnswers || {}) };
  const fullStats: Record<string, PlickersOnlineQuestionStats> = {
    ...(room.questionStats || {}),
  };

  const batch = writeBatch(db);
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
      batch.update(doc(db, ROOMS_COLLECTION, code, 'responses', r.id), {
        submitOrder: idx + 1,
        isCorrect,
        pointsEarned: isCorrect ? q.points || 1 : 0,
        isFastestCorrect: isFastest,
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

  // Recompute final participant totals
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

  partSnap.docs.forEach((pDoc) => {
    const totals = participantTotals.get(pDoc.id) || {
      totalScore: 0,
      correctCount: 0,
      wrongCount: 0,
      totalResponseTimeMs: 0,
      answeredCount: 0,
      fastestCount: 0,
    };
    batch.update(doc(db, ROOMS_COLLECTION, code, 'participants', pDoc.id), totals);
  });

  batch.update(roomRef, {
    status: 'ended',
    isQuestionLocked: true,
    isAnswerRevealed: true,
    revealedAnswers: fullRevealed,
    questionStats: fullStats,
    endedAt: now,
    updatedAt: now,
  });

  await batch.commit();
}

export async function deletePlickersOnlineRoom(roomCode: string): Promise<void> {
  const code = roomCode.trim().toUpperCase();
  await deleteDoc(doc(db, ROOMS_COLLECTION, code));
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

  // Rank primarily by score desc, then avg speed asc (ignoring 0 answered)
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
