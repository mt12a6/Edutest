import { Exam, Question } from '../types';
import { getDefaultPointsForQuestionType } from '../services/schoolSettingsService';

export type AnswerSheetAttachmentMode =
  | 'none'
  | 'regular'
  | 'omr_attached'
  | 'omr_separate';

export type RegularSheetColumns = 2 | 3;

export interface RegularSheetPart1Item {
  questionNumber: number;
  questionId: string;
}

export interface RegularSheetPart2Item {
  questionNumber: number;
  questionId: string;
  subKeys: ('a' | 'b' | 'c' | 'd')[];
}

export interface RegularSheetPart3ShortItem {
  questionNumber: number;
  questionId: string;
}

export interface RegularSheetPart4EssayItem {
  questionNumber: number;
  questionId: string;
  points: number;
}

export interface RegularAnswerSheetStructure {
  examCode: string;
  columns: RegularSheetColumns;
  part1Items: RegularSheetPart1Item[];
  part1Columns: RegularSheetPart1Item[][];
  part2Items: RegularSheetPart2Item[];
  part3ShortItems: RegularSheetPart3ShortItem[];
  part4EssayItems: RegularSheetPart4EssayItem[];
  essaySectionLabel: 'PHẦN III' | 'PHẦN IV';
  totalQuestionCount: number;
}

function deterministicShuffle<T>(list: T[], seedNum: number): T[] {
  if (list.length <= 1) return [...list];
  const copy = [...list];
  let m = copy.length;
  let s = seedNum;
  while (m) {
    s = (s * 9301 + 49297) % 233280;
    const i = Math.floor((s / 233280) * m--);
    const tmp = copy[m];
    copy[m] = copy[i];
    copy[i] = tmp;
  }
  return copy;
}

/**
 * Single source of truth for ordering Exam questions by examCode across
 * printed exams, Regular Answer Sheets, OMR Sheets, Word/PDF exports, and Manual Grading.
 */
export function resolveOrderedExamQuestionsByCode(
  exam: Exam,
  questions: Question[],
  code: string
): { p1: Question[]; p2: Question[]; p3: Question[]; p4: Question[] } {
  const p1Raw = questions.filter((q) => q.type === 'multiple_choice');
  const p2Raw = questions.filter((q) => q.type === 'true_false');
  const p3Raw = questions.filter((q) => q.type === 'fill_blank');
  const p4Raw = questions.filter((q) => q.type === 'essay');

  const normalizedCode = (code || exam.examCode || exam.trialCode || '101').trim();
  const useOriginalOrder = Boolean(
    (exam.examCode && exam.examCode === normalizedCode) ||
      (exam.trialCode && exam.trialCode === normalizedCode)
  );
  if (useOriginalOrder) {
    return { p1: p1Raw, p2: p2Raw, p3: p3Raw, p4: p4Raw };
  }

  const seed = (exam.id + '_' + normalizedCode)
    .split('')
    .reduce((acc, c) => acc + c.charCodeAt(0), 0);

  return {
    p1: deterministicShuffle(p1Raw, seed + 11),
    p2: deterministicShuffle(p2Raw, seed + 37),
    p3: deterministicShuffle(p3Raw, seed + 53),
    p4: deterministicShuffle(p4Raw, seed + 73),
  };
}

/**
 * Splits Part I questions into balanced column-major columns (e.g., C1..C10 in col 1, C11..C20 in col 2)
 * so teachers get compact, paper-saving grids.
 */
export function splitIntoColumnMajorColumns<T>(items: T[], columnCount: RegularSheetColumns): T[][] {
  if (items.length === 0) return [];
  const effectiveCols = Math.min(columnCount, items.length) as number;
  const rowsPerCol = Math.ceil(items.length / effectiveCols);
  const cols: T[][] = [];
  for (let c = 0; c < effectiveCols; c++) {
    const slice = items.slice(c * rowsPerCol, (c + 1) * rowsPerCol);
    if (slice.length > 0) cols.push(slice);
  }
  return cols;
}

/**
 * Dynamically derives the Regular Answer Sheet layout directly from Exam + Question[].
 * Never duplicates question records or fabricates missing keys.
 */
export function buildRegularAnswerSheetStructure(
  exam: Exam,
  questions: Question[],
  examCode: string,
  columns: RegularSheetColumns = 3
): RegularAnswerSheetStructure {
  const { p1, p2, p3, p4 } = resolveOrderedExamQuestionsByCode(exam, questions, examCode);

  const part1Items: RegularSheetPart1Item[] = p1.map((q, idx) => ({
    questionNumber: idx + 1,
    questionId: q.id,
  }));

  const part2Items: RegularSheetPart2Item[] = p2.map((q, idx) => ({
    questionNumber: idx + 1,
    questionId: q.id,
    subKeys: ['a', 'b', 'c', 'd'],
  }));

  const part3ShortItems: RegularSheetPart3ShortItem[] = p3.map((q, idx) => ({
    questionNumber: idx + 1,
    questionId: q.id,
  }));

  const defaultEssayPts = getDefaultPointsForQuestionType('essay');
  const part4EssayItems: RegularSheetPart4EssayItem[] = p4.map((q, idx) => ({
    questionNumber: idx + 1,
    questionId: q.id,
    points: q.points ?? defaultEssayPts,
  }));

  return {
    examCode: examCode || exam.examCode || exam.trialCode || '101',
    columns,
    part1Items,
    part1Columns: splitIntoColumnMajorColumns(part1Items, columns),
    part2Items,
    part3ShortItems,
    part4EssayItems,
    essaySectionLabel: p3.length > 0 ? 'PHẦN IV' : 'PHẦN III',
    totalQuestionCount: p1.length + p2.length + p3.length + p4.length,
  };
}
