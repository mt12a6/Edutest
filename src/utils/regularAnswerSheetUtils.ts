import { Exam, Question } from '../types';
import { getDefaultPointsForQuestionType } from '../services/schoolSettingsService';

export type AnswerSheetAttachmentMode =
  | 'none'
  | 'regular'
  | 'omr_attached'
  | 'omr_separate';

export type AnswerSheetPosition = 'top' | 'bottom';

export type RegularSheetColumns = 2 | 3;

export interface EssaySpaceConfig {
  mode: 'auto' | 'fixed';
  fixedLines: number;
  perQuestionLines?: Record<string, number>;
  showGuides?: boolean;
}

export const DEFAULT_ESSAY_SPACE_CONFIG: EssaySpaceConfig = {
  mode: 'auto',
  fixedLines: 5,
  perQuestionLines: {},
  showGuides: true,
};

export interface ExamContentBlock {
  type: 'text' | 'table' | 'image';
  text?: string;
  rows?: string[][];
  imageSrc?: string;
}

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
  writingLines: number;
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

/**
 * Computes suggested writing lines for an essay question based on points,
 * question length/word-limit, and cognitive demand cues.
 */
export function computeRecommendedEssayLines(q: Question): number {
  const pts = Number(q.points ?? getDefaultPointsForQuestionType('essay')) || 1;
  let baseLines = 4;
  if (pts <= 0.75) baseLines = 4;
  else if (pts <= 1.25) baseLines = 5;
  else if (pts <= 2.0) baseLines = 7;
  else if (pts <= 3.0) baseLines = 9;
  else if (pts <= 4.0) baseLines = 11;
  else baseLines = 13;

  const lower = (q.prompt || '').toLowerCase();
  const wordCueMatch = lower.match(/(\d{2,4})\s*(chữ|từ|words)/);
  const wordHint = wordCueMatch ? Number(wordCueMatch[1]) : 0;
  if (wordHint >= 400) baseLines = Math.max(baseLines, 14);
  else if (wordHint >= 250) baseLines = Math.max(baseLines, 10);
  else if (wordHint >= 120) baseLines = Math.max(baseLines, 7);

  if (q.sampleAnswer && q.sampleAnswer.length > 350) {
    baseLines = Math.max(baseLines, 9);
  }

  const hasHighDemandCue =
    /(chứng minh|phân tích|bình luận|viết đoạn văn|bài văn|vận dụng cao|so sánh|biện luận|giải thích chi tiết)/.test(
      lower
    );
  const levelBoost = hasHighDemandCue ? 2 : 0;

  return Math.max(3, Math.min(18, baseLines + levelBoost));
}

export function resolveEssayLinesForQuestion(
  q: Question,
  essayIndex: number,
  config?: Partial<EssaySpaceConfig>
): number {
  const overrideById = q.id ? config?.perQuestionLines?.[q.id] : undefined;
  const overrideByIdx = config?.perQuestionLines?.[`idx_${essayIndex}`];
  const explicit = overrideById ?? overrideByIdx;
  if (typeof explicit === 'number' && Number.isFinite(explicit)) {
    return Math.max(1, Math.min(28, Math.round(explicit)));
  }
  if (config?.mode === 'fixed') {
    return Math.max(1, Math.min(28, Math.round(config.fixedLines || 5)));
  }
  return computeRecommendedEssayLines(q);
}

function decodeBasicEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function parseHtmlTableToRows(tableHtml: string): string[][] {
  const rows: string[][] = [];
  const rowMatches = tableHtml.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || [];
  for (const rowHtml of rowMatches) {
    const cells: string[] = [];
    const cellRegex = /<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let m: RegExpExecArray | null;
    while ((m = cellRegex.exec(rowHtml)) !== null) {
      const cleaned = decodeBasicEntities(
        m[2]
          .replace(/<br\s*\/?>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      );
      cells.push(cleaned);
    }
    if (cells.length > 0) rows.push(cells);
  }
  return rows;
}

function parseMarkdownTableLines(lines: string[]): string[][] {
  const rows: string[][] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    const inner = trimmed.replace(/^\|/, '').replace(/\|$/, '');
    const cells = inner.split('|').map((c) => c.trim());
    // Skip markdown alignment separator rows like |---|---|
    if (cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
    if (cells.length > 0) rows.push(cells);
  }
  return rows;
}

/**
 * Splits a question prompt / content string containing HTML <table>, Markdown tables,
 * or <img> / [[IMG:...]] markers into ordered renderable blocks so PDF & Word exports
 * preserve tables and embedded images instead of stripping them.
 */
export function extractExamContentBlocks(raw: string): ExamContentBlock[] {
  const source = String(raw || '').trim();
  if (!source) return [];

  const blocks: ExamContentBlock[] = [];
  const pushTextChunk = (chunk: string) => {
    const cleaned = decodeBasicEntities(
      chunk
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
        .replace(/<li\b[^>]*>/gi, '• ')
        .replace(/<[^>]+>/g, '')
    )
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (!cleaned) return;

    // Split markdown pipe tables inside text chunk if present
    const lines = cleaned.split(/\r?\n/);
    let textBuf: string[] = [];
    let tableBuf: string[] = [];

    const flushText = () => {
      const joined = textBuf.join('\n').trim();
      if (joined) blocks.push({ type: 'text', text: joined });
      textBuf = [];
    };
    const flushTable = () => {
      if (tableBuf.length >= 2) {
        const rows = parseMarkdownTableLines(tableBuf);
        if (rows.length > 0) blocks.push({ type: 'table', rows });
      } else if (tableBuf.length === 1) {
        textBuf.push(tableBuf[0]);
      }
      tableBuf = [];
    };

    for (const line of lines) {
      const isPipeRow = /^\s*\|.*\|\s*$/.test(line);
      if (isPipeRow) {
        flushText();
        tableBuf.push(line);
      } else {
        flushTable();
        textBuf.push(line);
      }
    }
    flushTable();
    flushText();
  };

  // Match HTML <table>...</table>, <img ...>, or [[IMG:...]]
  const tokenRegex = /(<table\b[\s\S]*?<\/table>|<img\b[^>]*src\s*=\s*["']([^"']+)["'][^>]*\/?>|\[\[IMG:([^\]]+)\]\])/gi;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(source)) !== null) {
    if (m.index > lastIdx) {
      pushTextChunk(source.slice(lastIdx, m.index));
    }
    const token = m[1];
    if (/^<table\b/i.test(token)) {
      const rows = parseHtmlTableToRows(token);
      if (rows.length > 0) {
        blocks.push({ type: 'table', rows });
      }
    } else {
      const imgSrc = (m[2] || m[3] || '').trim();
      if (imgSrc) {
        blocks.push({ type: 'image', imageSrc: imgSrc });
      }
    }
    lastIdx = m.index + m[0].length;
  }
  if (lastIdx < source.length) {
    pushTextChunk(source.slice(lastIdx));
  }

  return blocks;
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
  const sortedQuestions = [...questions].sort(
    (a, b) => (a.questionNumber ?? 0) - (b.questionNumber ?? 0)
  );
  const p1Raw = sortedQuestions.filter((q) => (q.type || 'multiple_choice') === 'multiple_choice');
  const p2Raw = sortedQuestions.filter((q) => q.type === 'true_false');
  const p3Raw = sortedQuestions.filter((q) => q.type === 'fill_blank');
  const p4Raw = sortedQuestions.filter((q) => q.type === 'essay');

  const normalizeCodeKey = (val?: string | null) =>
    (val || '').trim().replace(/^0+(?=\d)/, '');

  const normalizedCode = (code || exam.examCode || exam.trialCode || '101').trim();
  const codeKey = normalizeCodeKey(normalizedCode);
  const examCodeKey = normalizeCodeKey(exam.examCode);
  const trialCodeKey = normalizeCodeKey(exam.trialCode);
  const has3DigitCustomExamCode = /^\d{3}$/.test((exam.examCode || '').trim());

  // Default exam code "101" (and "0101") ALWAYS preserves the original exam question order
  // unless the teacher explicitly set a different 3-digit base examCode (e.g. "201").
  const useOriginalOrder = Boolean(
    (examCodeKey && examCodeKey === codeKey) ||
      (trialCodeKey && trialCodeKey === codeKey) ||
      (codeKey === '101' && (!has3DigitCustomExamCode || examCodeKey === '101'))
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
  columns: RegularSheetColumns = 3,
  essaySpaceConfig?: Partial<EssaySpaceConfig>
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
    writingLines: resolveEssayLinesForQuestion(q, idx, essaySpaceConfig),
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

// ==================== AI-GRADED PAGE-1 COMPACT ANSWER SHEET SPEC (18.0 cm = 10200 dxa) ====================

export const AI_SHEET_PAGE_W_DXA = 11906; // 21.0 cm A4 width
export const AI_SHEET_PAGE_H_DXA = 16838; // 29.7 cm A4 height
export const AI_SHEET_MARGIN_TB_DXA = 850; // 1.5 cm top & bottom
export const AI_SHEET_MARGIN_LR_DXA = 853; // ~1.5 cm left & right (11906 - 2*853 = 10200 dxa)
export const AI_SHEET_CONTENT_W_DXA = 10200; // 18.0 cm exact

export const AI_SHEET_INFO_COL_WIDTHS = [5900, 2600, 1700] as const; // sum = 10200 dxa
export const AI_SHEET_GUIDE_HEIGHT_DXA = 295; // 0.52 cm
export const AI_SHEET_GRID_ROW_HEIGHT_DXA = 283; // 0.50 cm
export const AI_SHEET_GRID_COL_WIDTHS = [
  520, // Left label "Câu"
  435, 435, 435, 435, 435, 435, 435, 435, 435, 435, 435, 435, // 12 MC cols = 5220 -> Left total 5740 dxa
  140, // Center spacer (top/bottom borderless)
  640, // Right label "Câu"
  920, 920, 920, 920, // 4 TF cols (Ý a..Ý d) = 3680 -> Right total 4320 dxa
] as const; // sum = 5740 + 140 + 4320 = 10200 dxa

export const AI_SHEET_GUIDE_TEXT =
  'HƯỚNG DẪN:   Chọn: Ⓐ → ⓧ      |      Sửa: ⓧ → ●  &  Ⓑ → ◉      |      Chọn lại cũ: ◉ → ●  &  ● → ◉';

export const AI_SHEET_DIVIDER_TEXT =
  '──────────────────────  NỘI DUNG ĐỀ THI & BÀI LÀM TỰ LUẬN  ──────────────────────';

export interface AISheetHeaderOptions {
  showExamTitle: boolean;
  showSubject: boolean;
  showGrade: boolean;
}

export const DEFAULT_AI_SHEET_HEADER_OPTIONS: AISheetHeaderOptions = {
  showExamTitle: false,
  showSubject: false,
  showGrade: false,
};

/**
 * Builds the optional 1-line compact header placed strictly above Table 1
 * on Page-1 horizontal AI answer sheets. Returns null when all checkboxes are unchecked
 * so callers omit the line completely without leaving vertical whitespace.
 */
export function buildAISheetHeaderLine(
  exam: Pick<Exam, 'title' | 'subjectName' | 'grade'>,
  options?: Partial<AISheetHeaderOptions>
): string | null {
  if (!options) return null;
  const parts: string[] = [];
  if (options.showExamTitle) {
    const t = (exam.title || '').trim();
    if (t) parts.push(t.toUpperCase());
  }
  if (options.showSubject) {
    const s = (exam.subjectName || '').trim();
    if (s) parts.push(`Môn: ${s}`);
  }
  if (options.showGrade) {
    const g = String(exam.grade ?? '').trim();
    if (g) {
      parts.push(/^(khối|lớp)/i.test(g) ? g : `Khối ${g}`);
    }
  }
  if (parts.length === 0) return null;
  return parts.join('  ·  ');
}

export interface AISheetGridMcSlot {
  questionNumber: number | null; // null if unused slot beyond p1Count
}

export interface AISheetGridTfSlot {
  questionNumber: number | null; // e.g. 13..16; null if unused slot beyond p2Count
}

export interface AISheetGridBlock {
  mcSlots: AISheetGridMcSlot[]; // Always length 12
  tfSlots: AISheetGridTfSlot[]; // Always length 4
}

/**
 * Builds 1 or more 5-row x 19-column horizontal merged grid blocks (10200 dxa each).
 * For standard <=12 MC & <=4 TF exams (e.g. 12 + 4), returns a single 5x19 block:
 * Left = Câu 1..12, Right = Câu 13..16.
 */
export function buildAISheetGridBlocks(p1Count: number, p2Count: number): AISheetGridBlock[] {
  const mcTotal = Math.max(0, p1Count);
  const tfTotal = Math.max(0, p2Count);
  const mcBlocks = mcTotal > 0 ? Math.ceil(mcTotal / 12) : 0;
  const tfBlocks = tfTotal > 0 ? Math.ceil(tfTotal / 4) : 0;
  const blockCount = Math.max(1, mcBlocks, tfBlocks);

  const blocks: AISheetGridBlock[] = [];
  for (let b = 0; b < blockCount; b++) {
    const mcSlots: AISheetGridMcSlot[] = Array.from({ length: 12 }).map((_, cIdx) => {
      const qNum = b * 12 + cIdx + 1;
      return { questionNumber: qNum <= mcTotal ? qNum : null };
    });
    const tfSlots: AISheetGridTfSlot[] = Array.from({ length: 4 }).map((_, rIdx) => {
      const tfIdx = b * 4 + rIdx + 1;
      const qNum = mcTotal + tfIdx;
      return { questionNumber: tfIdx <= tfTotal ? qNum : null };
    });
    blocks.push({ mcSlots, tfSlots });
  }
  return blocks;
}


