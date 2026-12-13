/**
 * Utilities for verbatim exam extraction when a source document contains a
 * "phiếu thi trắc nghiệm" (multiple-choice answer sheet) immediately above
 * the actual exam ("đề thi").
 *
 * Rules:
 * - Title: Extract verbatim from the top "phiếu thi trắc nghiệm" header without
 *   editing, rephrasing, or substituting.
 * - Content: Extract verbatim the entire exam immediately adjacent below the
 *   answer sheet, from its very first content through the end of the exam,
 *   preserving order, structure, questions, options, images, tables, and data.
 */

export interface SheetExamSplitResult {
  hasAnswerSheet: boolean;
  sheetTitle: string;
  examText: string;
  examHtml: string;
}

const SHEET_HEADER_RE =
  /(?:phiếu\s+(?:thi|trả\s+lời|tô\s+đáp\s+án|làm\s+bài)(?:\s+trắc\s+nghiệm)?|answer\s+sheet|phiếu\s+trắc\s+nghiệm)/i;

const ORG_BOILERPLATE_RE =
  /^(?:cộng\s+hòa\s+xã\s+hội|độc\s+lập\s*[-–]\s*tự\s+do|sở\s+giáo\s+dục|sở\s+gd|phòng\s+giáo\s+dục|phòng\s+gd|ubnd\b|ủy\s+ban\s+nhân\s+dân|trường\s+(?:thpt|thcs|tiểu\s+học|ptth|th|th-thcs|thcs-thpt)|năm\s+học\b|kỳ\s+thi\s+chính\s+thức\s*$)/i;

const STUDENT_META_RE =
  /(?:họ\s+và\s+tên|họ\s+tên|thí\s+sinh|số\s+báo\s+danh|\bsbd\b|mã\s+đề(?:\s+thi)?|phòng\s+thi|ngày\s+sinh|chữ\s+ký|giám\s+thị|điểm\s*(?:bài\s*thi|số|bằng\s*chữ)?\s*[:.]|lời\s+phê|\blớp\s*[:.]|\bmôn\s+thi\s*[:.]|\bthời\s+gian\s*[:.]|\bngày\s+thi\s*[:.])/i;

const SHEET_BUBBLE_ROW_RE =
  /(?:(?:câu|c\.?)?\s*\d{1,3}\s*[:.\-|]?\s*(?:\[\s*A\s*\]|\(\s*A\s*\)|○\s*A|◯\s*A|\bA\b)\s*(?:\[\s*B\s*\]|\(\s*B\s*\)|○\s*B|◯\s*B|\bB\b)\s*(?:\[\s*C\s*\]|\(\s*C\s*\)|○\s*C|◯\s*C|\bC\b)\s*(?:\[\s*D\s*\]|\(\s*D\s*\)|○\s*D|◯\s*D|\bD\b)|^\s*(?:\[\s*[a-dA-DĐS]\s*\]|\(\s*[a-dA-DĐS]\s*\)|[○◯⃝□☐])\s+(?:\[\s*[a-dA-DĐS]\s*\]|\(\s*[a-dA-DĐS]\s*\)|[○◯⃝□☐])|^\s*\d{1,3}\s+\d{1,3}\s+\d{1,3}|^\s*(?:0\s+1\s+2\s+3\s+4\s+5\s+6\s+7\s+8\s+9|\[\s*\]\s*\[\s*\]))/i;

const REAL_EXAM_START_RE =
  /^\s*(?:đề\s+(?:thi|kiểm\s+tra|chính\s+thức|tham\s+khảo|minh\s+họa)|bài\s+(?:thi|kiểm\s+tra)|phần\s+(?:i|ii|iii|iv|1|2|3|4|a|b)\b|[ivx]+\.\s*(?:trắc\s+nghiệm|tự\s+luận|đúng\s*[\/\-]\s*sai|trả\s+lời\s+ngắn|đọc\s+hiểu)|part\s+(?:i|ii|iii|iv|1|2|3|4|[a-d])\b)/i;

const REAL_QUESTION_LINE_RE =
  /^\s*(?:câu|question|bài)\s*\d+\s*[:.\-–]\s*(.+)$/i;

function decodeBasicHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function stripTagsToText(html: string): string {
  return decodeBasicHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|h[1-6]|li|tr)>/gi, '\n')
      .replace(/<\/(?:td|th)>/gi, ' ')
      .replace(/<[^>]+>/g, '')
  );
}

/**
 * Checks if a question-like line is actually an empty answer-sheet bubble row
 * (e.g. "Câu 1: A B C D", "Câu 1 | [ ] [ ] [ ] [ ]", "1. ○ ○ ○ ○")
 * rather than a real exam question.
 */
function isAnswerGridLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (SHEET_BUBBLE_ROW_RE.test(trimmed)) return true;

  // Pattern like "Câu 1: A B C D" or "Câu 1: A. B. C. D." with no text inside options
  const emptyAbcdRow =
    /^(?:(?:câu|bài)?\s*\d{1,3}\s*[:.\-–]?\s*)?(?:[\[\(○◯⃝]?\s*A\s*[\]\).]?)\s+(?:[\[\(○◯⃝]?\s*B\s*[\]\).]?)\s+(?:[\[\(○◯⃝]?\s*C\s*[\]\).]?)\s+(?:[\[\(○◯⃝]?\s*D\s*[\]\).]?)\s*$/i;
  if (emptyAbcdRow.test(trimmed)) return true;

  // Pure True/False bubble line: "a) Đ S  b) Đ S  c) Đ S  d) Đ S"
  const emptyTfRow =
    /^(?:câu\s*\d+\s*[:.]?\s*)?(?:[a-d][\)\.]?\s*(?:đ\s*s|đúng\s*sai|\[?\s*\]?\s*){1,2}\s*){2,}$/i;
  if (emptyTfRow.test(trimmed)) return true;

  // Short-answer blank box line: "Câu 1: [ ][ ][ ][ ]" or "1. ___ ___ ___ ___"
  const emptyShortRow = /^(?:(?:câu)?\s*\d{1,3}\s*[:.]?\s*)?(?:\[\s*\]|☐|□|_{2,}|…{2,}|\.{4,}){2,}\s*$/i;
  if (emptyShortRow.test(trimmed)) return true;

  return false;
}

function isRealQuestionLine(line: string): boolean {
  const m = line.match(REAL_QUESTION_LINE_RE);
  if (!m) return false;
  if (isAnswerGridLine(line)) return false;
  const tail = (m[1] || '').trim();
  // Real questions have meaningful words/math rather than only A B C D or blanks
  return tail.length >= 6 && /[a-zA-ZÀ-ỹ0-9]{2,}/.test(tail);
}

function isAnswerSheetTableHtml(tableHtml: string): boolean {
  const plain = stripTagsToText(tableHtml).replace(/\s+/g, ' ').trim();
  if (!plain) return false;
  if (SHEET_HEADER_RE.test(plain)) return true;

  // Count how many cells contain just option letters A/B/C/D, Đ/S, digits 0-9, or question numbers
  const cells = [...tableHtml.matchAll(/<(?:td|th)[^>]*>([\s\S]*?)<\/(?:td|th)>/gi)].map((m) =>
    stripTagsToText(m[1]).replace(/\s+/g, ' ').trim()
  );
  if (cells.length >= 8) {
    const bubbleCells = cells.filter(
      (c) =>
        c === '' ||
        /^(?:[A-D]|[a-d]|[ĐS]|Đúng|Sai|\d{1,3}|Câu\s*\d{1,3}|[0-9]|○|◯|⃝|☐|□|\[?\s*\]?|\(\s*\)|A\s*B\s*C\s*D)$/i.test(
          c
        )
    );
    if (bubbleCells.length / cells.length >= 0.7) {
      return true;
    }
  }

  // Also detect student info table at the top of a sheet (Họ tên, SBD, Mã đề, Điểm, Chữ ký)
  if (STUDENT_META_RE.test(plain) && !REAL_QUESTION_LINE_RE.test(plain)) {
    const hasLongPrompt = plain.length > 420 && /(?:A\.\s+\S+.*B\.\s+\S+)/i.test(plain);
    if (!hasLongPrompt) return true;
  }

  return false;
}

/**
 * Extracts the exact verbatim title from the top "phiếu thi trắc nghiệm" block.
 * Preserves exact wording, casing, punctuation, and spacing (never rewrites or substitutes).
 */
export function extractVerbatimSheetTitle(headerLines: string[]): string {
  const nonEmpty = headerLines
    .map((l) => l.replace(/\r/g, '').trimEnd())
    .filter((l) => l.trim().length > 0);
  if (nonEmpty.length === 0) return '';

  // Find candidate lines before student metadata / bubble grid
  const candidates: string[] = [];
  for (const rawLine of nonEmpty) {
    const trimmed = rawLine.trim();
    if (STUDENT_META_RE.test(trimmed) || isAnswerGridLine(trimmed)) break;
    if (/^(?:lưu ý|hướng dẫn|thí sinh|chú ý|tô kín|ghi chú)\b/i.test(trimmed)) break;
    if (/^[-_=*.•]{4,}$/.test(trimmed)) continue;
    candidates.push(trimmed);
  }

  if (candidates.length === 0) {
    return nonEmpty[0].trim();
  }

  // If the first line explicitly contains "PHIẾU THI TRẮC NGHIỆM" (or similar), check if it already includes the full title
  const sheetIdx = candidates.findIndex((l) => SHEET_HEADER_RE.test(l));
  if (sheetIdx !== -1) {
    const sheetLine = candidates[sheetIdx];
    const remainingAfterMarker = sheetLine.replace(SHEET_HEADER_RE, '').replace(/^[\s:\-–—]+/, '').trim();
    // If the sheet marker line itself contains a descriptive title (e.g. "PHIẾU THI TRẮC NGHIỆM - ĐỀ KIỂM TRA..."),
    // return it verbatim (plus next title subtitle only if it is purely generic? No, keep verbatim!).
    if (remainingAfterMarker.length >= 4) {
      return sheetLine;
    }
    // If the sheet line is solely "PHIẾU THI TRẮC NGHIỆM" and there is an adjacent title line right after it
    // (before student metadata), keep verbatim without inventing dashes or altering text.
    const nextLine = candidates[sheetIdx + 1];
    if (nextLine && !ORG_BOILERPLATE_RE.test(nextLine)) {
      return `${sheetLine} ${nextLine}`;
    }
    return sheetLine;
  }

  // Otherwise skip pure administrative org lines at the very top if a specific title follows
  let idx = 0;
  while (idx < candidates.length - 1 && ORG_BOILERPLATE_RE.test(candidates[idx])) {
    idx++;
  }
  return candidates[idx];
}

/**
 * Splits a document (rawText and optional rawHtml) into:
 * - The top "phiếu thi trắc nghiệm" verbatim title
 * - The exact contiguous exam content immediately adjacent below the sheet, through EOF.
 *
 * When no top answer sheet exists, returns hasAnswerSheet: false with original inputs untouched.
 */
export function splitAnswerSheetAndExam(rawText: string, rawHtml = ''): SheetExamSplitResult {
  const normalizedText = (rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // Step 1: HTML-first structural analysis when HTML is provided (Word .docx / URL HTML)
  if (rawHtml && rawHtml.trim().length > 0) {
    const htmlSplit = splitHtmlAnswerSheetAndExam(rawHtml, normalizedText);
    if (htmlSplit) {
      return htmlSplit;
    }
  }

  // Step 2: Plain-text line-by-line analysis (PDF text / plain text)
  return splitPlainTextAnswerSheetAndExam(normalizedText, rawHtml);
}

function splitPlainTextAnswerSheetAndExam(normalizedText: string, rawHtml: string): SheetExamSplitResult {
  const lines = normalizedText.split('\n');
  const limitScan = Math.min(lines.length, 160);

  let explicitSheetLineIdx = -1;
  let gridLineCount = 0;
  let lastSheetLineIdx = -1;
  let studentMetaLineIdx = -1;

  for (let i = 0; i < limitScan; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // Stop scanning for sheet start if we already hit real exam questions before seeing any sheet cue
    if (explicitSheetLineIdx === -1 && gridLineCount < 2) {
      if (isRealQuestionLine(line) || REAL_EXAM_START_RE.test(line)) {
        break;
      }
    }

    if (explicitSheetLineIdx === -1 && SHEET_HEADER_RE.test(line)) {
      explicitSheetLineIdx = i;
      lastSheetLineIdx = i;
      continue;
    }

    if (STUDENT_META_RE.test(line) && (explicitSheetLineIdx !== -1 || i < 20)) {
      if (studentMetaLineIdx === -1) studentMetaLineIdx = i;
      lastSheetLineIdx = Math.max(lastSheetLineIdx, i);
      continue;
    }

    if (isAnswerGridLine(line)) {
      gridLineCount++;
      lastSheetLineIdx = Math.max(lastSheetLineIdx, i);
      continue;
    }

    // If inside an explicit sheet header/grid, allow short sheet instructions/section headers/blank box labels
    if (explicitSheetLineIdx !== -1 || gridLineCount >= 2) {
      // Check if this line clearly starts the adjacent exam!
      if (isRealQuestionLine(line)) {
        break;
      }
      if (REAL_EXAM_START_RE.test(line)) {
        // Distinguish "PHẦN I" inside an answer-sheet grid from "PHẦN I. ..." starting the actual exam below
        const nextNonEmpty = findNextNonEmptyLine(lines, i + 1);
        const isSheetSectionHeader =
          /^phần\s+(?:i|ii|iii|iv)\b/i.test(line) &&
          line.length < 45 &&
          nextNonEmpty !== null &&
          isAnswerGridLine(nextNonEmpty);

        if (isSheetSectionHeader) {
          lastSheetLineIdx = i;
          continue;
        }
        // Adjacent exam begins right at line `i`!
        break;
      }

      // Sheet instructional/footer lines (e.g. "Thí sinh tô kín...", "Chú ý:", "HẾT PHIẾU", dashed separator)
      if (
        /^(?:thí\s+sinh\s+tô|tô\s+kín|không\s+gạch|giám\s+thị|chú\s+ý|hướng\s+dẫn|phần\s+(?:trắc\s+nghiệm|tự\s+luận|trả\s+lời)|bảng\s+tô|mã\s+đề|sbd|\d{1,3}$|[-_=*.]{3,}|[a-d]\s+[đs]\s*)+/i.test(
          line
        ) ||
        line.length <= 28
      ) {
        lastSheetLineIdx = i;
        continue;
      }

      // If we hit a normal long line that isn't part of the sheet (e.g. exam institution header or title below the sheet)
      if (lastSheetLineIdx !== -1 && (gridLineCount >= 2 || studentMetaLineIdx !== -1)) {
        break;
      }
    }
  }

  const hasSheet =
    (explicitSheetLineIdx !== -1 && (gridLineCount >= 1 || studentMetaLineIdx !== -1 || lastSheetLineIdx > explicitSheetLineIdx)) ||
    gridLineCount >= 3;

  if (!hasSheet || lastSheetLineIdx === -1) {
    return {
      hasAnswerSheet: false,
      sheetTitle: '',
      examText: normalizedText,
      examHtml: rawHtml,
    };
  }

  // Find the first non-empty line immediately after `lastSheetLineIdx`
  let examStartLineIdx = lastSheetLineIdx + 1;
  while (examStartLineIdx < lines.length) {
    const trimmed = lines[examStartLineIdx].trim();
    if (!trimmed || /^[-_=*.]{4,}$/.test(trimmed)) {
      examStartLineIdx++;
      continue;
    }
    break;
  }

  if (examStartLineIdx >= lines.length) {
    // Document only contained an answer sheet with no exam below
    return {
      hasAnswerSheet: false,
      sheetTitle: '',
      examText: normalizedText,
      examHtml: rawHtml,
    };
  }

  const examText = lines.slice(examStartLineIdx).join('\n').trim();
  const hasExamBody =
    examText.length >= 25 &&
    (REAL_QUESTION_LINE_RE.test(examText) ||
      /(?:câu|question|bài)\s*\d+\s*[:.\-–]/im.test(examText) ||
      /(?:^|\n)\s*\d+\s*[\.\)]\s+\S+/m.test(examText) ||
      REAL_EXAM_START_RE.test(examText));

  if (!hasExamBody) {
    return {
      hasAnswerSheet: false,
      sheetTitle: '',
      examText: normalizedText,
      examHtml: rawHtml,
    };
  }

  const sheetHeaderScope = lines.slice(0, Math.min(lastSheetLineIdx + 1, lines.length));
  const sheetTitle = extractVerbatimSheetTitle(sheetHeaderScope);

  return {
    hasAnswerSheet: true,
    sheetTitle,
    examText,
    examHtml: rawHtml,
  };
}

function findNextNonEmptyLine(lines: string[], startIdx: number): string | null {
  for (let i = startIdx; i < lines.length && i < startIdx + 6; i++) {
    const t = lines[i].trim();
    if (t) return t;
  }
  return null;
}

/**
 * Splits HTML at top-level block boundaries (`<p>`, `<h1..6>`, `<table>`, `<div>`, `<hr>`, etc.)
 * so embedded tables and images from the top answer sheet are cleanly separated from the
 * verbatim exam content below.
 */
function splitHtmlAnswerSheetAndExam(rawHtml: string, fallbackText: string): SheetExamSplitResult | null {
  // Tokenize top-level HTML blocks accurately (including nested tables)
  const blockRegex = /<(table|p|div|h[1-6]|ul|ol|blockquote|pre|hr|section|header|article)\b[^>]*>(?:[\s\S]*?<\/\1>)?|<hr\s*\/?>|<img\b[^>]*\/?>/gi;
  const blocks: Array<{ html: string; start: number; end: number; tag: string; text: string }> = [];

  // Note: simple top-level scan accounting for nested tables/divs so inner <table>/<div> don't split outer <table>
  let pos = 0;
  const len = rawHtml.length;
  while (pos < len) {
    const lt = rawHtml.indexOf('<', pos);
    if (lt === -1) break;
    // Skip comments
    if (rawHtml.startsWith('<!--', lt)) {
      const closeComment = rawHtml.indexOf('-->', lt + 4);
      pos = closeComment === -1 ? len : closeComment + 3;
      continue;
    }
    const tagMatch = rawHtml.slice(lt).match(/^<\/?([a-zA-Z0-9]+)\b[^>]*>/);
    if (!tagMatch) {
      pos = lt + 1;
      continue;
    }
    const fullOpen = tagMatch[0];
    const tag = tagMatch[1].toLowerCase();
    if (fullOpen.startsWith('</') || fullOpen.endsWith('/>') || tag === 'hr' || tag === 'img' || tag === 'br') {
      const end = lt + fullOpen.length;
      if (tag === 'hr' || tag === 'img') {
        blocks.push({ html: fullOpen, start: lt, end, tag, text: '' });
      }
      pos = end;
      continue;
    }

    // Find matching closing tag for this block
    let depth = 1;
    let cursor = lt + fullOpen.length;
    const openOrCloseRe = new RegExp(`<(\\/)?${tag}\\b[^>]*>`, 'gi');
    openOrCloseRe.lastIndex = cursor;
    let m: RegExpExecArray | null;
    let end = len;
    while ((m = openOrCloseRe.exec(rawHtml)) !== null) {
      const mStr = m[0];
      if (mStr.endsWith('/>')) continue;
      if (m[1]) {
        depth--;
        if (depth === 0) {
          end = m.index + mStr.length;
          break;
        }
      } else {
        depth++;
      }
    }
    const blockHtml = rawHtml.slice(lt, end);
    const blockText = stripTagsToText(blockHtml).trim();
    blocks.push({ html: blockHtml, start: lt, end, tag, text: blockText });
    pos = end;
  }

  // Fallback check if regex unused
  void blockRegex;
  if (blocks.length < 2) return null;

  let explicitSheetIdx = -1;
  let sheetGridCount = 0;
  let studentMetaIdx = -1;
  let lastSheetBlockIdx = -1;

  const maxScan = Math.min(blocks.length, 90);
  for (let i = 0; i < maxScan; i++) {
    const b = blocks[i];
    const txt = b.text;

    if (explicitSheetIdx === -1 && sheetGridCount === 0 && studentMetaIdx === -1) {
      if (isRealQuestionLine(txt) || REAL_EXAM_START_RE.test(txt)) {
        return null;
      }
    }

    if (explicitSheetIdx === -1 && SHEET_HEADER_RE.test(txt)) {
      explicitSheetIdx = i;
      lastSheetBlockIdx = i;
      continue;
    }

    if (b.tag === 'table' && isAnswerSheetTableHtml(b.html)) {
      sheetGridCount++;
      lastSheetBlockIdx = i;
      continue;
    }

    if (STUDENT_META_RE.test(txt) && (explicitSheetIdx !== -1 || i < 12) && !isRealQuestionLine(txt)) {
      if (studentMetaIdx === -1) studentMetaIdx = i;
      lastSheetBlockIdx = i;
      continue;
    }

    if (isAnswerGridLine(txt)) {
      sheetGridCount++;
      lastSheetBlockIdx = i;
      continue;
    }

    if (explicitSheetIdx !== -1 || sheetGridCount >= 1) {
      // Check if an embedded OMR sheet image sits immediately inside the sheet block
      if (b.tag === 'img' || (/<img\b/i.test(b.html) && txt.length < 40)) {
        if (lastSheetBlockIdx >= i - 2) {
          lastSheetBlockIdx = i;
          continue;
        }
      }
      if (b.tag === 'hr') {
        lastSheetBlockIdx = i;
        break;
      }
      if (isRealQuestionLine(txt) || REAL_EXAM_START_RE.test(txt)) {
        break;
      }
      if (txt.length === 0) {
        continue;
      }
      if (
        /^(?:thí\s+sinh\s+tô|tô\s+kín|không\s+gạch|giám\s+thị|chú\s+ý|hướng\s+dẫn|phần\s+(?:i|ii|iii|iv)|mã\s+đề|sbd|điểm)/i.test(
          txt
        ) &&
        txt.length < 180
      ) {
        lastSheetBlockIdx = i;
        continue;
      }
      // Reached start of adjacent exam below!
      break;
    }
  }

  const hasSheet =
    (explicitSheetIdx !== -1 && (sheetGridCount >= 1 || studentMetaIdx !== -1 || lastSheetBlockIdx > explicitSheetIdx)) ||
    sheetGridCount >= 1;

  if (!hasSheet || lastSheetBlockIdx === -1) {
    return null;
  }

  let examBlockIdx = lastSheetBlockIdx + 1;
  while (examBlockIdx < blocks.length) {
    const b = blocks[examBlockIdx];
    if (b.tag === 'hr' || (!b.text && !/<img\b/i.test(b.html))) {
      examBlockIdx++;
      continue;
    }
    break;
  }

  if (examBlockIdx >= blocks.length) {
    return null;
  }

  const examHtml = rawHtml.slice(blocks[examBlockIdx].start).trim();
  const examPlainFromHtml = stripTagsToText(examHtml)
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (
    examPlainFromHtml.length < 25 ||
    !(
      /(?:câu|question|bài)\s*\d+\s*[:.\-–]/im.test(examPlainFromHtml) ||
      /(?:^|\n)\s*\d+\s*[\.\)]\s+\S+/m.test(examPlainFromHtml) ||
      REAL_EXAM_START_RE.test(examPlainFromHtml)
    )
  ) {
    return null;
  }

  // Collect header lines up to end of sheet for verbatim title extraction
  const sheetLines: string[] = [];
  for (let i = 0; i <= lastSheetBlockIdx; i++) {
    const parts = blocks[i].text.split('\n');
    for (const p of parts) {
      if (p.trim()) sheetLines.push(p.trim());
    }
  }
  const sheetTitle = extractVerbatimSheetTitle(sheetLines);

  // Align plain-text exam slice from fallbackText if possible so rawText matches examHtml identically
  let examText = examPlainFromHtml;
  const plainFallback = splitPlainTextAnswerSheetAndExam(fallbackText, examHtml);
  if (plainFallback.hasAnswerSheet && plainFallback.examText.length >= 25) {
    examText = plainFallback.examText;
  }

  return {
    hasAnswerSheet: true,
    sheetTitle,
    examText,
    examHtml,
  };
}

/**
 * Converts exam HTML (from mammoth/URL) into an ordered linear text stream that
 * preserves embedded <table>...</table> blocks and <img> tags inline at their exact
 * positions without dropping tables or data.
 */
export function examHtmlToLinearText(examHtml: string): string {
  if (!examHtml || !examHtml.trim()) return '';

  // Protect <table>...</table> blocks as single compact HTML lines
  const tables: string[] = [];
  let work = examHtml.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (tbl) => {
    const cleanTbl = cleanExamHtmlTable(tbl);
    const token = `\n@@EDUTEST_TABLE_${tables.length}@@\n`;
    tables.push(cleanTbl);
    return token;
  });

  // Protect inline <img> tags as tokens
  const imgs: string[] = [];
  work = work.replace(/<img\b[^>]*src=["']([^"']+)["'][^>]*\/?>/gi, (_, src) => {
    const token = `\n@@EDUTEST_IMG_${imgs.length}@@\n`;
    imgs.push(src);
    return token;
  });

  // Convert structural tags to exact newlines
  work = work
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|h[1-6]|li|blockquote|section|article|tr)>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, '');

  work = decodeBasicHtmlEntities(work)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Restore tables and image markers
  work = work.replace(/@@EDUTEST_TABLE_(\d+)@@/g, (_, idxStr) => tables[Number(idxStr)] || '');
  work = work.replace(/@@EDUTEST_IMG_(\d+)@@/g, (_, idxStr) => `[[IMG:${imgs[Number(idxStr)] || ''}]]`);

  return work.trim();
}

/**
 * Keeps only clean structural markup on extracted HTML tables (`<table>`, `<tr>`,
 * `<th>`, `<td>`, `colspan`, `rowspan`, nested `<img src="...">`, text) so they
 * remain verbatim, safe, and free of noisy Word XML styling attributes.
 */
export function cleanExamHtmlTable(tableHtml: string): string {
  return tableHtml
    .replace(/\r?\n/g, ' ')
    .replace(/<(table|thead|tbody|tfoot|tr)\b[^>]*>/gi, '<$1>')
    .replace(/<(th|td)\b([^>]*)>/gi, (_, tag, attrs) => {
      const colspan = attrs.match(/colspan=["']?(\d+)["']?/i);
      const rowspan = attrs.match(/rowspan=["']?(\d+)["']?/i);
      const kept = [
        colspan ? ` colspan="${colspan[1]}"` : '',
        rowspan ? ` rowspan="${rowspan[1]}"` : '',
      ].join('');
      return `<${tag.toLowerCase()}${kept}>`;
    })
    .replace(/<\/?(?:p|span|div|strong|b|em|i|u|font)\b[^>]*>/gi, (tagStr) => {
      const lower = tagStr.toLowerCase();
      if (/^<\/?(strong|b|em|i|u)\b/.test(lower)) {
        return lower.replace(/^<(\/?)(strong|b|em|i|u).*?>$/, '<$1$2>');
      }
      return ' ';
    })
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/>\s+</g, '><')
    .trim();
}
