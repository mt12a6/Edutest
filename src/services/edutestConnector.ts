/**
 * EduTest Connector
 *
 * Since this app IS EduTest, integration uses the official internal service layer
 * (`src/services/db.ts`) directly — no fake external APIs or unauthorized scraping.
 * Also provides Excel/CSV import & export (`xlsx`) for offline interoperability.
 */

import * as XLSX from 'xlsx';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Exam, ExamResult, Question, SchoolClass } from '../types';
import {
  AI_CLASSROOM_SCHEMA_VERSION,
  AnswerChoice,
  ResponseSessionRecord,
  SeatPositionRecord,
  StudentAnswerRecord,
} from '../types/aiClassroom';
import {
  getClasses,
  getExamQuestions,
  getExams,
  getPlickersStudents,
  invalidateResultsCache,
  logSystemAction,
  sanitizeForFirestore,
  saveLocalResult,
} from './db';
import {
  addIntegrationLog,
  bulkSaveSeatPositions,
  generateSeatQrToken,
  updateResponseSession,
} from './aiClassroomService';

export async function fetchEduTestCatalog(): Promise<{
  classes: SchoolClass[];
  exams: Exam[];
}> {
  const [classes, exams] = await Promise.all([getClasses(), getExams()]);
  return { classes, exams: exams.filter((e) => !e.isHidden) };
}

export async function fetchEduTestMultipleChoiceQuestions(examId: string): Promise<Question[]> {
  const all = await getExamQuestions(examId);
  return all.filter((q) => q.type === 'multiple_choice' && q.options);
}

/**
 * Import/bootstrap classroom seats directly from existing EduTest class roster (`PlickersStudent`)
 * without creating duplicate student tables.
 */
export async function syncRosterToSeatPositions(
  classId: string,
  colsPerRow = 6,
  actorName = 'teacher'
): Promise<SeatPositionRecord[]> {
  const students = await getPlickersStudents(classId);
  const now = Date.now();
  const seats: SeatPositionRecord[] = students.map((st, idx) => {
    const row = st.seatRow || Math.floor(idx / colsPerRow) + 1;
    const col = st.seatCol || (idx % colsPerRow) + 1;
    const rowLetter = String.fromCharCode(64 + Math.min(26, row));
    return {
      id: `${classId}_${st.id}`,
      schemaVersion: AI_CLASSROOM_SCHEMA_VERSION,
      kind: 'aic_seat_position',
      classId,
      studentId: st.id,
      studentCode: st.studentCode,
      studentName: st.displayName,
      seatLabel: st.seatLabel || `${rowLetter}${col}`,
      row,
      col,
      cardId: st.cardId,
      qrToken: st.qrToken || generateSeatQrToken(classId, st.studentCode),
      isParticipating: st.status !== 'disabled',
      updatedAt: now,
      updatedBy: actorName,
    };
  });

  await bulkSaveSeatPositions(seats);
  return seats;
}

/**
 * Explicit teacher-confirmed sync of final AI Classroom session scores to EduTest `results`.
 * Never called automatically while questions are open.
 */
export async function syncConfirmedSessionToEduTest(params: {
  session: ResponseSessionRecord;
  seats: SeatPositionRecord[];
  answers: StudentAnswerRecord[];
  questions: Question[];
  teacherId: string;
  teacherName: string;
}): Promise<{ syncedStudents: number }> {
  const { session, seats, answers, questions, teacherId, teacherName } = params;
  if (!answers.length) {
    throw new Error('Chưa có đáp án nào trong phiên để đồng bộ.');
  }

  const mcKeyMap = new Map<string, { correct: AnswerChoice; points: number }>();
  for (const q of questions) {
    if (q.type === 'multiple_choice' && q.correctOption) {
      mcKeyMap.set(q.id, { correct: q.correctOption, points: q.points || 1 });
    }
  }

  const totalQuestions = Math.max(1, mcKeyMap.size || session.totalQuestions);
  const maxRawPoints =
    Array.from(mcKeyMap.values()).reduce((sum, item) => sum + item.points, 0) || totalQuestions;

  const byStudent = new Map<string, StudentAnswerRecord[]>();
  for (const ans of answers) {
    const list = byStudent.get(ans.studentId) || [];
    list.push(ans);
    byStudent.set(ans.studentId, list);
  }

  const seatMap = new Map(seats.map((s) => [s.studentId, s]));
  const submittedAt = new Date().toISOString();
  let syncedStudents = 0;

  for (const [studentId, studentAnswers] of byStudent.entries()) {
    const seat = seatMap.get(studentId);
    let correctCount = 0;
    let wrongCount = 0;
    let rawScore = 0;
    const answersMap: Record<string, AnswerChoice> = {};

    for (const ans of studentAnswers) {
      if (!ans.answer) continue;
      answersMap[ans.questionId] = ans.answer;
      const key = mcKeyMap.get(ans.questionId);
      if (key) {
        if (ans.answer === key.correct) {
          correctCount += 1;
          rawScore += key.points;
        } else {
          wrongCount += 1;
        }
      }
    }

    const score10 = Number(((rawScore / maxRawPoints) * 10).toFixed(2));
    const percentage = Math.round((correctCount / totalQuestions) * 100);
    const resultId = `aic_res_${session.id}_${studentId}`;

    const result: ExamResult = {
      id: resultId,
      attemptId: `aic_att_${session.id}_${studentId}`,
      examId: session.examId,
      studentId,
      studentName: seat?.studentName || studentAnswers[0]?.studentName || studentId,
      studentEmail: seat?.studentCode ? `HS: ${seat.studentCode}` : 'AI Classroom',
      classId: session.classId,
      score: score10,
      maxScore: 10,
      correctCount,
      wrongCount,
      unattemptedCount: Math.max(0, totalQuestions - correctCount - wrongCount),
      percentage,
      submittedAt,
      status: 'completed',
      source: 'omr',
      feedback: `AI Classroom (Cử chỉ tay) · Lớp ${session.className} · Xác nhận bởi ${teacherName}`,
      graderId: teacherId,
      essayGradedBy: teacherName,
      essayGradedAt: submittedAt,
      answers: answersMap,
    };

    saveLocalResult(result);
    await setDoc(doc(db, 'results', resultId), sanitizeForFirestore(result), { merge: true });
    syncedStudents += 1;
  }

  invalidateResultsCache();

  await updateResponseSession(session.id, {
    status: 'finalized',
    syncedToEduTest: true,
    syncedAt: Date.now(),
  });

  await addIntegrationLog({
    sessionId: session.id,
    classId: session.classId,
    action: 'SYNC_TO_EDUTEST',
    status: 'SUCCESS',
    actorId: teacherId,
    actorName: teacherName,
    summary: `Đồng bộ điểm đã xác nhận của ${syncedStudents} học sinh sang EduTest (Đề: ${session.examTitle})`,
    recordCount: syncedStudents,
  });

  await logSystemAction(
    'AI_CLASSROOM_SYNC',
    teacherId,
    teacherName,
    `Đồng bộ ${syncedStudents} kết quả AI Classroom cho đề ${session.examTitle} (${session.className})`,
    session.examId,
    'exam'
  ).catch(() => {});

  return { syncedStudents };
}

// ==================== EXCEL / CSV IMPORT & EXPORT ====================

export function exportSeatMapToExcel(className: string, seats: SeatPositionRecord[]): void {
  const rows = seats.map((s, idx) => ({
    STT: idx + 1,
    'Mã học sinh': s.studentCode,
    'Họ và tên': s.studentName,
    'Lớp': s.classId,
    'Vị trí ghế': s.seatLabel,
    'Hàng': s.row,
    'Cột': s.col,
    'ID Thẻ QR': s.cardId ?? '',
    'Mã QR định danh': s.qrToken,
    'Tham gia': s.isParticipating ? 'Có' : 'Không',
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'SoDoChoNgoi');
  XLSX.writeFile(wb, `SoDoChoNgoi_${className.replace(/\s+/g, '_')}.xlsx`);
}

export async function parseSeatMapExcelFile(
  file: File,
  classId: string
): Promise<SeatPositionRecord[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet);
  const now = Date.now();

  return rawRows
    .map((row, idx): SeatPositionRecord | null => {
      const name = String(row['Họ và tên'] || row['Họ tên'] || row['name'] || row['displayName'] || '').trim();
      const code = String(row['Mã học sinh'] || row['Mã HS'] || row['studentCode'] || `HS${String(idx + 1).padStart(2, '0')}`).trim();
      if (!name) return null;

      const rNum = Number(row['Hàng'] || row['row']) || Math.floor(idx / 6) + 1;
      const cNum = Number(row['Cột'] || row['col']) || (idx % 6) + 1;
      const rowLetter = String.fromCharCode(64 + Math.min(26, Math.max(1, rNum)));
      const seatLabel = String(row['Vị trí ghế'] || row['Ghế'] || row['seatLabel'] || `${rowLetter}${cNum}`).trim();
      const cardIdRaw = Number(row['ID Thẻ QR'] || row['Thẻ'] || row['cardId']);
      const participateStr = String(row['Tham gia'] ?? 'Có').trim().toLowerCase();
      const studentId = `st_${classId}_${code}`.replace(/[^a-zA-Z0-9_-]/g, '_');

      return {
        id: `${classId}_${studentId}`,
        schemaVersion: AI_CLASSROOM_SCHEMA_VERSION,
        kind: 'aic_seat_position',
        classId,
        studentId,
        studentCode: code,
        studentName: name,
        seatLabel,
        row: rNum,
        col: cNum,
        ...(Number.isFinite(cardIdRaw) && cardIdRaw > 0 ? { cardId: cardIdRaw } : {}),
        qrToken: String(row['Mã QR định danh'] || generateSeatQrToken(classId, code)),
        isParticipating: participateStr !== 'không' && participateStr !== 'no' && participateStr !== '0',
        updatedAt: now,
      };
    })
    .filter((item): item is SeatPositionRecord => Boolean(item));
}

export async function exportSessionReportExcel(params: {
  session: ResponseSessionRecord;
  seats: SeatPositionRecord[];
  answers: StudentAnswerRecord[];
  questions: Question[];
  actorId: string;
  actorName: string;
}): Promise<void> {
  const { session, seats, answers, questions, actorId, actorName } = params;
  const keyMap = new Map(questions.map((q) => [q.id, q]));

  const summaryRows = seats.map((seat, idx) => {
    const stuAnswers = answers.filter((a) => a.studentId === seat.studentId);
    let correct = 0;
    let wrong = 0;
    const perQ: Record<string, string> = {};

    for (const a of stuAnswers) {
      const q = keyMap.get(a.questionId);
      perQ[`Câu ${a.questionNumber}`] = a.answer || '';
      if (a.answer && q?.correctOption) {
        if (a.answer === q.correctOption) correct += 1;
        else wrong += 1;
      }
    }

    const totalQ = Math.max(1, questions.length);
    const score = Number(((correct / totalQ) * 10).toFixed(2));
    return {
      STT: idx + 1,
      'Mã HS': seat.studentCode,
      'Họ và tên': seat.studentName,
      'Ghế': seat.seatLabel,
      'Số câu đúng': correct,
      'Số câu sai': wrong,
      'Điểm (/10)': score,
      ...perQ,
    };
  });

  const detailRows = answers
    .sort((a, b) => a.questionNumber - b.questionNumber || a.studentCode.localeCompare(b.studentCode))
    .map((a) => ({
      'Câu': a.questionNumber,
      'Mã HS': a.studentCode,
      'Họ và tên': a.studentName,
      'Ghế': a.seatLabel || '',
      'Đáp án cuối': a.answer || '',
      'Số ngón': a.fingerCount,
      'Độ tin cậy': `${Math.round((a.confidence || 0) * 100)}%`,
      'Trạng thái': a.status,
      'Nguồn': a.source,
      'Đúng/Sai': a.isCorrect === undefined ? '' : a.isCorrect ? 'Đúng' : 'Sai',
      'Số lần đổi': Math.max(0, (a.history?.length || 1) - 1),
      'Thời điểm': new Date(a.updatedAt).toLocaleString('vi-VN'),
    }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'TongHop');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailRows), 'ChiTietNhanDien');
  XLSX.writeFile(
    wb,
    `BaoCao_AIClassroom_${session.className.replace(/\s+/g, '_')}_${session.id}.xlsx`
  );

  await addIntegrationLog({
    sessionId: session.id,
    classId: session.classId,
    action: 'EXPORT_REPORT_EXCEL',
    status: 'SUCCESS',
    actorId,
    actorName,
    summary: `Xuất báo cáo Excel phiên ${session.id} (${summaryRows.length} học sinh, ${detailRows.length} bản ghi đáp án)`,
    recordCount: detailRows.length,
  });
}
