import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ParsedDocxQuestion, QuestionType, TrueFalseItem } from '../types';
import { normalizeMathFormulas } from './mathFormatter';
import { getDefaultPointsForQuestionType } from '../services/schoolSettingsService';
import { examHtmlToLinearText, splitAnswerSheetAndExam } from './examSheetSplitter';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export interface ExamParseResult {
  questions: ParsedDocxQuestion[];
  rawText: string;
  detectedTitle?: string;
  detectedGrade?: string;
  detectedSubject?: string;
  sourceMethod?: 'docx' | 'pdf_text' | 'pdf_ai' | 'pdf_ocr' | 'url_html' | 'json' | 'latex';
}

/**
 * Universal file parser for .docx and .pdf exam files.
 * Extracts text, options, answers, explanations, embedded images (drawings/diagrams),
 * and converts mathematical notation into standard LaTeX ($...$) for KaTeX rendering.
 */
export async function parseExamFile(file: File): Promise<ExamParseResult> {
  const fileNameLower = file.name.toLowerCase();

  if (fileNameLower.endsWith('.pdf')) {
    return parsePdfFile(file);
  }

  if (fileNameLower.endsWith('.json')) {
    return parseJsonFile(file);
  }

  if (fileNameLower.endsWith('.tex') || fileNameLower.endsWith('.latex')) {
    return parseLatexFile(file);
  }

  return parseDocxFile(file);
}

/**
 * Parses LaTeX (.tex) exam files (ex_test, dethi, and standard Vietnamese LaTeX packages)
 */
export async function parseLatexFile(file: File): Promise<ExamParseResult> {
  const text = await file.text();
  
  // Extract title if present
  let detectedTitle = file.name.replace(/\.(tex|latex)$/i, '');
  const titleMatch = text.match(/\\title\s*\{([^}]+)\}/i);
  if (titleMatch) {
    detectedTitle = titleMatch[1].trim();
  }

  // Detect grade and subject
  let detectedGrade = '12';
  if (/Lớp\s*10|10\s*THPT/i.test(text)) detectedGrade = '10';
  else if (/Lớp\s*11|11\s*THPT/i.test(text)) detectedGrade = '11';
  else if (/Lớp\s*12|12\s*THPT/i.test(text)) detectedGrade = '12';

  let detectedSubject = 'Toán';
  if (/Vật\s*l[ií]|Vật lý/i.test(text)) detectedSubject = 'Vật lí';
  else if (/Hóa\s*học|Hóa/i.test(text)) detectedSubject = 'Hóa học';
  else if (/Sinh\s*học|Sinh/i.test(text)) detectedSubject = 'Sinh học';
  else if (/Lịch\s*sử|Sử/i.test(text)) detectedSubject = 'Lịch sử';
  else if (/Địa\s*l[ií]|Địa lý/i.test(text)) detectedSubject = 'Địa lí';
  else if (/Tiếng\s*Anh|English/i.test(text)) detectedSubject = 'Tiếng Anh';

  // Helper to extract balanced curly braces { ... }
  const extractBraceBlocks = (str: string, maxCount = 4): string[] => {
    const blocks: string[] = [];
    let i = 0;
    while (i < str.length && blocks.length < maxCount) {
      if (str[i] === '{') {
        let depth = 1;
        let start = i + 1;
        let j = start;
        while (j < str.length && depth > 0) {
          if (str[j] === '{' && str[j - 1] !== '\\') depth++;
          else if (str[j] === '}' && str[j - 1] !== '\\') depth--;
          j++;
        }
        if (depth === 0) {
          blocks.push(str.slice(start, j - 1).trim());
          i = j;
          continue;
        }
      }
      i++;
    }
    return blocks;
  };

  // Helper to clean LaTeX formatting artifacts while keeping math formulas intact
  const cleanLatexText = (raw: string): string => {
    return raw
      .replace(/\\textbf\{([^}]+)\}/g, '$1')
      .replace(/\\textit\{([^}]+)\}/g, '$1')
      .replace(/\\text\{([^}]+)\}/g, '$1')
      .replace(/\\noindent\s*/g, '')
      .replace(/\\centering\s*/g, '')
      .replace(/\\\\/g, '\n')
      .replace(/\\par\s*/g, '\n')
      .trim();
  };

  const rawBlocks: string[] = [];

  // Match \begin{ex}...\end{ex} or \begin{cau}...\end{cau}
  const envRegex = /\\begin\{(?:ex|cau|question)\}([\s\S]*?)\\end\{(?:ex|cau|question)\}/gi;
  let match;
  while ((match = envRegex.exec(text)) !== null) {
    rawBlocks.push(match[1]);
  }

  // Fallback: If no environments matched, split by \item or "Câu X:"
  if (rawBlocks.length === 0) {
    const lines = text.split('\n');
    let currentBlock = '';
    for (const line of lines) {
      if (/^\\s*(\\item|Câu\s*\d+[:.]|Bài\s*\d+[:.])/i.test(line)) {
        if (currentBlock.trim()) rawBlocks.push(currentBlock);
        currentBlock = line + '\n';
      } else {
        currentBlock += line + '\n';
      }
    }
    if (currentBlock.trim()) rawBlocks.push(currentBlock);
  }

  const questions: ParsedDocxQuestion[] = [];

  rawBlocks.forEach((block, idx) => {
    const qNum = idx + 1;
    let explanation = '';
    let workBlock = block;

    // Extract \loigiai{...}
    const loigiaiIdx = workBlock.indexOf('\\loigiai');
    if (loigiaiIdx !== -1) {
      const rest = workBlock.slice(loigiaiIdx + 8);
      const extracted = extractBraceBlocks(rest, 1);
      if (extracted.length > 0) {
        explanation = cleanLatexText(extracted[0]);
      }
      workBlock = workBlock.slice(0, loigiaiIdx);
    }

    // 1. Check for True/False (\choiceTF)
    const choiceTFIdx = workBlock.indexOf('\\choiceTF');
    if (choiceTFIdx !== -1) {
      const promptPart = cleanLatexText(workBlock.slice(0, choiceTFIdx));
      const rest = workBlock.slice(choiceTFIdx + 9);
      const subItems = extractBraceBlocks(rest, 4);
      const keys: Array<'a' | 'b' | 'c' | 'd'> = ['a', 'b', 'c', 'd'];
      const subQuestions: TrueFalseItem[] = subItems.map((rawSub, sIdx) => {
        const isTrue = /\\True/i.test(rawSub);
        const cleanedSub = cleanLatexText(rawSub.replace(/\\(?:True|False)\s*/gi, ''));
        const optKey: 'a' | 'b' | 'c' | 'd' = keys[sIdx] || 'a';
        return {
          key: optKey,
          text: normalizeMathFormulas(cleanedSub),
          correct: isTrue
        };
      });

      questions.push({
        questionNumber: qNum,
        type: 'true_false',
        prompt: normalizeMathFormulas(promptPart || `Câu ${qNum}`),
        subQuestions,
        explanation: normalizeMathFormulas(explanation),
        points: getDefaultPointsForQuestionType('true_false'),
        warnings: subQuestions.length < 4 ? ['Câu Đúng/Sai chưa đủ 4 ý.'] : [],
        isAmbiguous: subQuestions.length < 4
      });
      return;
    }

    // 2. Check for Short Answer (\shortans{...})
    const shortansMatch = workBlock.match(/\\shortans\s*\{([^}]+)\}/i);
    if (shortansMatch) {
      const ansVal = cleanLatexText(shortansMatch[1]);
      const promptPart = cleanLatexText(workBlock.replace(/\\shortans\s*\{[^}]+\}/i, ''));
      const missingAns = !ansVal;
      questions.push({
        questionNumber: qNum,
        type: 'fill_blank',
        prompt: normalizeMathFormulas(promptPart || `Câu ${qNum}`),
        acceptableAnswers: ansVal ? [ansVal] : [],
        explanation: normalizeMathFormulas(explanation),
        points: getDefaultPointsForQuestionType('fill_blank'),
        isAmbiguous: missingAns,
        warnings: missingAns ? ['Chưa có đáp số đúng trong đề gốc — cần giáo viên nhập thủ công.'] : []
      });
      return;
    }

    // 3. Check for 4 Choices (\choice, \motcot, \haicot, \boncot)
    const choiceMatch = workBlock.match(/\\(?:choice|motcot|haicot|boncot)/i);
    if (choiceMatch && choiceMatch.index !== undefined) {
      const promptPart = cleanLatexText(workBlock.slice(0, choiceMatch.index));
      const rest = workBlock.slice(choiceMatch.index + choiceMatch[0].length);
      const rawOptions = extractBraceBlocks(rest, 4);

      let correctOpt: 'A' | 'B' | 'C' | 'D' | undefined = undefined;
      const optKeys: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
      const options: Record<'A' | 'B' | 'C' | 'D', string> = { A: '', B: '', C: '', D: '' };

      rawOptions.forEach((optText, oIdx) => {
        const k = optKeys[oIdx];
        if (!k) return;
        if (/\\True/i.test(optText)) {
          correctOpt = k;
        }
        options[k] = normalizeMathFormulas(cleanLatexText(optText.replace(/\\(?:True|False)\s*/gi, '')));
      });

      questions.push({
        questionNumber: qNum,
        type: 'multiple_choice',
        prompt: normalizeMathFormulas(promptPart || `Câu ${qNum}`),
        options,
        correctOption: correctOpt,
        explanation: normalizeMathFormulas(explanation),
        points: getDefaultPointsForQuestionType('multiple_choice'),
        isAmbiguous: !correctOpt,
        warnings: !correctOpt ? ['Chưa xác định được đáp án đúng từ tệp LaTeX — cần chọn thủ công.'] : []
      });
      return;
    }

    // 4. Default to Essay or Plain Text
    const promptClean = cleanLatexText(workBlock);
    questions.push({
      questionNumber: qNum,
      type: 'essay',
      prompt: normalizeMathFormulas(promptClean || `Câu ${qNum}: Bài tập tự luận`),
      sampleAnswer: explanation ? normalizeMathFormulas(explanation) : undefined,
      explanation: normalizeMathFormulas(explanation),
      points: getDefaultPointsForQuestionType('essay'),
      warnings: []
    });
  });

  return {
    questions,
    rawText: text,
    detectedTitle,
    detectedGrade,
    detectedSubject
  };
}

/**
 * Parses a .json File object (Azota / EduTest JSON export standard) with strict JSON parser
 * and robust LaTeX formula preservation without destructive double-unescaping
 */
export async function parseJsonFile(file: File): Promise<ExamParseResult> {
  const text = await file.text();
  try {
    let json: any;
    try {
      json = JSON.parse(text);
    } catch (parseErr: any) {
      // Find line and column of error if available
      const msg = parseErr.message || '';
      let lineColInfo = '';
      const posMatch = msg.match(/position\s+(\d+)/i);
      if (posMatch) {
        const charIdx = parseInt(posMatch[1], 10);
        const linesBefore = text.slice(0, charIdx).split('\n');
        const lineNum = linesBefore.length;
        const colNum = linesBefore[linesBefore.length - 1].length + 1;
        lineColInfo = ` (Lỗi tại Dòng ${lineNum}, Cột ${colNum})`;
      }
      throw new Error(`Cú pháp JSON không hợp lệ${lineColInfo}: ${msg}`);
    }

    const title = json.title || file.name.replace(/\.json$/i, '');
    const grade = String(json.grade || '12');
    const subject = json.subject || 'Toán';
    let rawList: any[] = [];

    if (Array.isArray(json)) {
      rawList = json;
    } else if (Array.isArray(json.questions)) {
      rawList = json.questions;
    } else if (json.data && Array.isArray(json.data.questions)) {
      rawList = json.data.questions;
    } else {
      throw new Error('Tệp JSON không chứa danh sách mảng câu hỏi (thiếu trường "questions").');
    }

    const questions: ParsedDocxQuestion[] = rawList.map((q, idx) => {
      const qType: QuestionType = q.type || 'multiple_choice';
      const correctOption = q.correctOption ? (String(q.correctOption).toUpperCase() as 'A' | 'B' | 'C' | 'D') : undefined;
      const acceptable = Array.isArray(q.acceptableAnswers)
        ? q.acceptableAnswers.map(String).filter(Boolean)
        : q.acceptableAnswer
        ? [String(q.acceptableAnswer)]
        : undefined;
      const warnings: string[] = [];
      if (qType === 'multiple_choice' && !correctOption) {
        warnings.push('Chưa có đáp án đúng trong tệp JSON — vui lòng chọn thủ công.');
      }
      if (qType === 'fill_blank' && (!acceptable || acceptable.length === 0)) {
        warnings.push('Chưa có đáp số đúng trong tệp JSON — vui lòng nhập thủ công.');
      }
      return {
        questionNumber: q.questionNumber || idx + 1,
        type: qType,
        prompt: q.prompt ? normalizeMathFormulas(q.prompt) : `Câu hỏi ${idx + 1}`,
        imageUrl: q.imageUrl,
        options: q.options ? {
          A: q.options.A !== undefined ? normalizeMathFormulas(String(q.options.A)) : '',
          B: q.options.B !== undefined ? normalizeMathFormulas(String(q.options.B)) : '',
          C: q.options.C !== undefined ? normalizeMathFormulas(String(q.options.C)) : '',
          D: q.options.D !== undefined ? normalizeMathFormulas(String(q.options.D)) : ''
        } : undefined,
        optionImages: q.optionImages,
        correctOption,
        subQuestions: q.subQuestions ? q.subQuestions.map((s: any) => ({
          key: s.key || 'a',
          text: s.text ? normalizeMathFormulas(String(s.text)) : '',
          correct: Boolean(s.correct),
          points: s.points
        })) : undefined,
        acceptableAnswers: acceptable,
        sampleAnswer: q.sampleAnswer ? normalizeMathFormulas(String(q.sampleAnswer)) : undefined,
        rubric: q.rubric ? String(q.rubric) : undefined,
        explanation: q.explanation ? normalizeMathFormulas(String(q.explanation)) : '',
        points: typeof q.points === 'number' && q.points > 0 ? q.points : getDefaultPointsForQuestionType(qType),
        isAmbiguous: warnings.length > 0,
        warnings
      };
    });

    return {
      questions,
      rawText: text,
      detectedTitle: title,
      detectedGrade: grade,
      detectedSubject: subject,
      sourceMethod: 'json'
    };
  } catch (err: any) {
    throw new Error(err?.message || 'Không thể đọc tệp đề thi JSON.');
  }
}

/**
 * Parses a .docx File object into structured questions with math formatting & images
 */
export async function parseDocxFile(file: File): Promise<ExamParseResult> {
  const arrayBuffer = await file.arrayBuffer();

  // Extract both HTML (with embedded images as base64 data URIs) and raw text using mammoth
  const [htmlResult, textResult] = await Promise.all([
    (mammoth as any).convertToHtml(
      { arrayBuffer },
      {
        convertImage: (mammoth as any).images.imgElement(async (element: any) => {
          const imageBuffer = await element.read('base64');
          return {
            src: `data:${element.contentType || 'image/png'};base64,${imageBuffer}`
          };
        })
      }
    ),
    mammoth.extractRawText({ arrayBuffer })
  ]);

  const rawHtml = htmlResult.value;
  const rawText = textResult.value;
  const split = splitAnswerSheetAndExam(rawText, rawHtml);
  const effectiveText = split.examText;

  const questions = parseExamTextAndHtml(rawText, rawHtml);

  // Extract title: when a "phiếu thi trắc nghiệm" is present at top, take its verbatim title untouched.
  let detectedTitle = '';
  if (split.hasAnswerSheet && split.sheetTitle) {
    detectedTitle = split.sheetTitle;
  } else {
    const lines = effectiveText.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length > 0 && !lines[0].toLowerCase().startsWith('câu') && !lines[0].toLowerCase().startsWith('question')) {
      detectedTitle = lines[0];
    }
  }

  // Detect grade and subject hints from exam text
  let detectedGrade = '6';
  const gradeMatch = effectiveText.match(/(?:Lớp|Khối|Grade)\s*([0-9]{1,2})\b/i);
  if (gradeMatch) detectedGrade = gradeMatch[1];

  let detectedSubject = 'Toán';
  if (/tin\s*học|tin\s*học\s*[6-9]|lập\s*trình|scratch|python|pascal|máy\s*tính/i.test(effectiveText)) {
    detectedSubject = 'Tin học';
  } else if (/khoa\s*học\s*tự\s*nhiên|khtn|vật\s*lý|hóa\s*học|sinh\s*học/i.test(effectiveText)) {
    detectedSubject = 'Khoa học tự nhiên';
  }

  return {
    questions,
    rawText: effectiveText,
    detectedTitle: detectedTitle || file.name.replace(/\.[^/.]+$/, ''),
    detectedGrade,
    detectedSubject,
    sourceMethod: 'docx'
  };
}

function mapAiQuestionsToParsed(rawList: any[]): ParsedDocxQuestion[] {
  return (rawList || []).map((q: any, idx: number) => {
    const qType: QuestionType = q.type || 'multiple_choice';
    const rawCorrect = typeof q.correctOption === 'string' ? q.correctOption.trim().toUpperCase() : '';
    const validCorrect: 'A' | 'B' | 'C' | 'D' | undefined =
      rawCorrect === 'A' || rawCorrect === 'B' || rawCorrect === 'C' || rawCorrect === 'D'
        ? rawCorrect
        : undefined;
    const acceptable = Array.isArray(q.acceptableAnswers)
      ? q.acceptableAnswers.map((v: any) => String(v || '').trim()).filter(Boolean)
      : undefined;

    const warnings: string[] = [];
    if (qType === 'multiple_choice' && !validCorrect) {
      warnings.push('Chưa có đáp án đúng trong tài liệu — vui lòng chọn A/B/C/D thủ công.');
    }
    if (qType === 'fill_blank' && (!acceptable || acceptable.length === 0)) {
      warnings.push('Chưa có đáp số trả lời ngắn — vui lòng nhập thủ công.');
    }
    if (q.missingAnswerWarning && warnings.length === 0) {
      warnings.push('Tài liệu gốc chưa ghi rõ đáp án — giáo viên cần rà soát lại.');
    }
    if (q.hasDiagram) {
      warnings.push('Câu hỏi có hình vẽ trong tài liệu gốc — vui lòng kiểm tra/đính kèm ảnh nếu cần.');
    }

    return {
      questionNumber: q.questionNumber || idx + 1,
      section: q.section === 1 || q.section === 2 || q.section === 3 || q.section === 4 ? q.section : undefined,
      sectionTitle: typeof q.sectionTitle === 'string' && q.sectionTitle.trim() ? q.sectionTitle.trim() : undefined,
      type: qType,
      prompt: normalizeMathFormulas(q.prompt || `Câu hỏi ${idx + 1}`),
      options: q.options
        ? {
            A: normalizeMathFormulas(q.options.A || ''),
            B: normalizeMathFormulas(q.options.B || ''),
            C: normalizeMathFormulas(q.options.C || ''),
            D: normalizeMathFormulas(q.options.D || ''),
          }
        : undefined,
      correctOption: validCorrect,
      subQuestions: q.subQuestions
        ? q.subQuestions.map((s: any) => ({
            ...s,
            text: normalizeMathFormulas(s.text || ''),
          }))
        : undefined,
      acceptableAnswers: acceptable,
      explanation: normalizeMathFormulas(q.explanation || ''),
      points:
        typeof q.points === 'number' && q.points > 0
          ? q.points
          : getDefaultPointsForQuestionType(qType),
      isAmbiguous: warnings.length > 0,
      warnings,
    };
  });
}

async function inspectPdfTextAndRenderImages(
  arrayBuffer: ArrayBuffer
): Promise<{ text: string; numPages: number; isLikelyScanned: boolean; renderPages: () => Promise<string[]> }> {
  const doc = await pdfjsLib.getDocument({ data: arrayBuffer.slice(0) }).promise;
  const numPages = doc.numPages;
  let fullText = '';

  for (let p = 1; p <= numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    // Reconstruct physical line breaks using hasEOL and Y-coordinate transitions
    let pageStr = '';
    let prevY: number | null = null;
    for (const item of tc.items as any[]) {
      const str = item?.str ?? '';
      const y = Array.isArray(item?.transform) ? Number(item.transform[5]) : null;
      if (prevY !== null && y !== null && Math.abs(y - prevY) > 3.5) {
        pageStr += '\n';
      } else if (pageStr && !pageStr.endsWith('\n') && !pageStr.endsWith(' ') && str && !str.startsWith(' ')) {
        pageStr += ' ';
      }
      pageStr += str;
      if (item?.hasEOL) {
        pageStr += '\n';
      }
      if (y !== null) prevY = y;
    }
    const cleanedPage = pageStr.replace(/[ \t]+\n/g, '\n').trim();
    if (cleanedPage) fullText += cleanedPage + '\n\n';
  }

  const avgCharsPerPage = fullText.trim().length / Math.max(1, numPages);
  const isLikelyScanned = avgCharsPerPage < 55;

  const renderPages = async (): Promise<string[]> => {
    const images: string[] = [];
    const limit = Math.min(numPages, 12);
    for (let p = 1; p <= limit; p++) {
      const page = await doc.getPage(p);
      const viewport = page.getViewport({ scale: 1.65 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport, canvas } as any).promise;
        images.push(canvas.toDataURL('image/jpeg', 0.84));
        canvas.width = 0;
        canvas.height = 0;
      }
    }
    return images;
  };

  return { text: fullText.trim(), numPages, isLikelyScanned, renderPages };
}

/**
 * Parses a .pdf File object (supports text PDFs, AI PDF parsing, and scanned PDF OCR fallback)
 */
export async function parsePdfFile(file: File): Promise<ExamParseResult> {
  const arrayBuffer = await file.arrayBuffer();
  let pdfInspect: Awaited<ReturnType<typeof inspectPdfTextAndRenderImages>> | null = null;
  try {
    pdfInspect = await inspectPdfTextAndRenderImages(arrayBuffer);
  } catch (err) {
    console.warn('Không đọc được cấu trúc pdfjs trực tiếp:', err);
  }

  const pdfSplit = pdfInspect?.text ? splitAnswerSheetAndExam(pdfInspect.text, '') : null;
  const verbatimSheetTitle = pdfSplit?.hasAnswerSheet && pdfSplit.sheetTitle ? pdfSplit.sheetTitle : undefined;

  // 1. If PDF has readable text, try fast AI text/PDF parse or local heuristic fallback
  const bytes = new Uint8Array(arrayBuffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const fileBase64 = btoa(binary);

  try {
    // For scanned PDFs, go straight to page image OCR if page count <= 12
    if (pdfInspect?.isLikelyScanned && typeof document !== 'undefined') {
      const pageImagesBase64 = await pdfInspect.renderPages();
      if (pageImagesBase64.length > 0) {
        const ocrRes = await fetch('/api/parse-exam', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pageImagesBase64,
            fileName: file.name,
            mimeType: 'image/jpeg',
            verbatimSheetTitle,
          }),
        });
        const ocrJson = await ocrRes.json();
        if (ocrRes.ok && ocrJson.success && ocrJson.data?.questions?.length > 0) {
          return {
            questions: mapAiQuestionsToParsed(ocrJson.data.questions),
            rawText: `[OCR PDF Scan: ${file.name} · ${pdfInspect.numPages} trang]`,
            detectedTitle: verbatimSheetTitle || ocrJson.data.title || file.name.replace(/\.pdf$/i, ''),
            detectedGrade: ocrJson.data.grade || '9',
            detectedSubject: ocrJson.data.subject || 'Toán',
            sourceMethod: 'pdf_ocr',
          };
        }
      }
    }

    // Standard PDF API parse
    const response = await fetch('/api/parse-exam', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileBase64,
        fileName: file.name,
        mimeType: 'application/pdf',
        verbatimSheetTitle,
      }),
    });

    const result = await response.json();
    if (response.ok && result.success && result.data?.questions?.length > 0) {
      return {
        questions: mapAiQuestionsToParsed(result.data.questions),
        rawText: pdfSplit?.examText || pdfInspect?.text || `[Đã phân tích từ PDF: ${file.name}]`,
        detectedTitle: verbatimSheetTitle || result.data.title || file.name.replace(/\.pdf$/i, ''),
        detectedGrade: result.data.grade || '9',
        detectedSubject: result.data.subject || 'Toán',
        sourceMethod: 'pdf_ai',
      };
    }

    // Fallback to local text parser if PDF contained selectable text
    if (pdfInspect?.text && pdfInspect.text.length >= 60) {
      const localQs = parseExamTextAndHtml(pdfInspect.text, '');
      if (localQs.length > 0) {
        return {
          questions: localQs,
          rawText: pdfSplit?.examText || pdfInspect.text,
          detectedTitle: verbatimSheetTitle || file.name.replace(/\.pdf$/i, ''),
          detectedGrade: '9',
          detectedSubject: 'Toán',
          sourceMethod: 'pdf_text',
        };
      }
    }

    throw new Error(result?.error || 'Không trích xuất được câu hỏi từ file PDF.');
  } catch (err: any) {
    // Final offline text-PDF fallback if AI endpoint failed/missing API key
    if (pdfInspect?.text && pdfInspect.text.length >= 60) {
      const localQs = parseExamTextAndHtml(pdfInspect.text, '');
      if (localQs.length > 0) {
        return {
          questions: localQs,
          rawText: pdfSplit?.examText || pdfInspect.text,
          detectedTitle: verbatimSheetTitle || file.name.replace(/\.pdf$/i, ''),
          detectedGrade: '9',
          detectedSubject: 'Toán',
          sourceMethod: 'pdf_text',
        };
      }
    }
    console.warn('Lỗi gọi API parse PDF:', err);
    throw new Error(
      err?.message ||
        'Không thể bóc tách file PDF (kể cả PDF scan). Vui lòng kiểm tra chất lượng file hoặc cấu hình GEMINI_API_KEY.'
    );
  }
}

function base64ToUint8Array(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * Imports an exam directly from a public URL, Google Docs link, or Google Drive file link.
 */
export async function parseExamFromUrl(
  url: string,
  googleAccessToken?: string | null
): Promise<ExamParseResult> {
  const res = await fetch('/api/import-from-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: url.trim(),
      googleAccessToken: googleAccessToken || undefined,
    }),
  });

  const payload = await res.json();
  if (!res.ok || !payload.success) {
    const err: any = new Error(payload?.error || 'Không thể tải đề thi từ đường link.');
    err.requiresGoogleAuth = Boolean(payload?.requiresGoogleAuth);
    throw err;
  }

  if (payload.kind === 'docx' && payload.base64) {
    const bytes = base64ToUint8Array(payload.base64);
    const file = new File([bytes.buffer as ArrayBuffer], payload.fileName || 'exam_from_link.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    return parseDocxFile(file);
  }

  if (payload.kind === 'pdf' && payload.base64) {
    const bytes = base64ToUint8Array(payload.base64);
    const file = new File([bytes.buffer as ArrayBuffer], payload.fileName || 'exam_from_link.pdf', {
      type: 'application/pdf',
    });
    return parsePdfFile(file);
  }

  const rawText = String(payload.text || '');
  const rawHtml = String(payload.html || '');
  const split = splitAnswerSheetAndExam(rawText, rawHtml);
  const verbatimSheetTitle = split.hasAnswerSheet && split.sheetTitle ? split.sheetTitle : undefined;

  const localQuestions = parseExamTextAndHtml(rawText, rawHtml);
  if (localQuestions.length >= 2) {
    return {
      questions: localQuestions,
      rawText: split.examText,
      detectedTitle: verbatimSheetTitle || payload.title || payload.fileName || 'Đề thi từ liên kết',
      detectedGrade: '9',
      detectedSubject: 'Toán',
      sourceMethod: 'url_html',
    };
  }

  // Fallback to AI text extraction for unstructured web articles
  const aiRes = await fetch('/api/parse-exam', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rawText: split.examText,
      verbatimSheetTitle,
      fileName: payload.title || payload.fileName || url,
    }),
  });
  const aiJson = await aiRes.json();
  if (aiRes.ok && aiJson.success && aiJson.data?.questions?.length > 0) {
    return {
      questions: mapAiQuestionsToParsed(aiJson.data.questions),
      rawText: split.examText,
      detectedTitle: verbatimSheetTitle || aiJson.data.title || payload.title || 'Đề thi từ liên kết',
      detectedGrade: aiJson.data.grade || '9',
      detectedSubject: aiJson.data.subject || 'Toán',
      sourceMethod: 'url_html',
    };
  }

  if (localQuestions.length > 0) {
    return {
      questions: localQuestions,
      rawText: split.examText,
      detectedTitle: verbatimSheetTitle || payload.title || 'Đề thi từ liên kết',
      sourceMethod: 'url_html',
    };
  }

  throw new Error(aiJson?.error || 'Đường link không chứa nội dung đề thi trắc nghiệm/tự luận hợp lệ.');
}

function detectSectionFromHeading(line: string): 1 | 2 | 3 | 4 | undefined {
  const lower = line.toLowerCase();
  if (/phần\s*(?:iv|4)\b|tự\s*luận/i.test(lower)) return 4;
  if (/phần\s*(?:iii|3)\b|trả\s*lời\s*ngắn|điền\s*(?:kết\s*quả|đáp\s*số|khuyết)/i.test(lower)) return 3;
  if (/phần\s*(?:ii|2)\b|đúng\s*[\/\-]\s*sai|đúng\s*hay\s*sai/i.test(lower)) return 2;
  if (/phần\s*(?:i|1)\b|nhiều\s*phương\s*án|trắc\s*nghiệm/i.test(lower)) return 1;
  return undefined;
}

const SECTION_HEADING_LINE_RE =
  /^\s*(?:PHẦN\s+(?:I|II|III|IV|1|2|3|4|A|B)\b[^\n]*|[IVX]+\.\s+(?:TRẮC\s+NGHIỆM|ĐÚNG\s*[\/\-]\s*SAI|TRẢ\s+LỜI\s+NGẮN|TỰ\s+LUẬN|ĐỌC\s+HIỂU)[^\n]*|PART\s+(?:I|II|III|IV|1|2|3|4|[A-D])\b[^\n]*)/i;

const SHARED_CONTEXT_CUE_RE =
  /^\s*(?:đọc\s+(?:đoạn|văn\s+bản|bài|bảng)|dựa\s+vào\s+(?:đoạn|thông\s+tin|bảng|số\s+liệu|hình)|cho\s+(?:đoạn|bảng\s+số\s+liệu|dữ\s+liệu)|read\s+the\s+following|use\s+the\s+following)/i;

function extractTrailingPreambleForNext(chunkText: string): {
  trimmedChunk: string;
  carriedSectionTitle?: string;
  carriedSection?: 1 | 2 | 3 | 4;
  carriedIntro?: string;
} {
  const lines = chunkText.split('\n');
  let cutIdx = lines.length;
  let carriedSectionTitle: string | undefined;
  let carriedSection: 1 | 2 | 3 | 4 | undefined;
  const carriedIntroLines: string[] = [];

  for (let idx = lines.length - 1; idx >= 1; idx--) {
    const line = lines[idx].trim();
    if (!line) continue;

    if (SECTION_HEADING_LINE_RE.test(line)) {
      carriedSectionTitle = line;
      carriedSection = detectSectionFromHeading(line);
      cutIdx = idx;
      break;
    }

    if (SHARED_CONTEXT_CUE_RE.test(line)) {
      carriedIntroLines.unshift(lines[idx]);
      cutIdx = idx;
      continue;
    }

    // Stop walking upward once we hit an option line, answer line, or substantive question body line
    if (/^(?:\*|\[x\]|\(\*\))?\s*[A-Da-d]\s*[\.\)]/i.test(line) || /^(?:Lời giải|Đáp án|Key)\s*[:.]/i.test(line)) {
      break;
    }

    // Allow carrying a trailing table/passage/instruction right after a section cue if one follows above
    if (carriedIntroLines.length > 0 && (line.startsWith('<table') || line.startsWith('[[IMG:') || line.length > 20)) {
      carriedIntroLines.unshift(lines[idx]);
      cutIdx = idx;
      continue;
    }
    break;
  }

  if (cutIdx === lines.length) {
    return { trimmedChunk: chunkText };
  }

  const trimmedChunk = lines.slice(0, cutIdx).join('\n').trim();
  const carriedIntro = carriedIntroLines.join('\n').trim() || undefined;
  return { trimmedChunk, carriedSectionTitle, carriedSection, carriedIntro };
}

function maskEmbeddedTablesAndImages(text: string): {
  masked: string;
  restore: (str: string) => string;
} {
  const tokens: string[] = [];
  const masked = text.replace(/<table\b[^>]*>[\s\S]*?<\/table>|\[\[IMG:[^\]]+\]\]/gi, (m) => {
    const idx = tokens.length;
    tokens.push(m);
    return `@@ET_BLK_${idx}@@`;
  });
  return {
    masked,
    restore: (str: string) =>
      str.replace(/@@ET_BLK_(\d+)@@/g, (_, idxStr) => tokens[Number(idxStr)] || ''),
  };
}

function extractInlineImagesFromSegment(segment: string): {
  cleanSegment: string;
  images: string[];
} {
  const images: string[] = [];
  const cleanSegment = segment
    .replace(/\[\[IMG:([^\]]+)\]\]/g, (_, src) => {
      if (src) images.push(src);
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { cleanSegment, images };
}

/**
 * Core parser supporting multiple Vietnamese & International exam formatting standards.
 * Automatically isolates any top "phiếu thi trắc nghiệm" and extracts verbatim the
 * exam immediately below it through the end, preserving tables, images, sections, and order.
 */
export function parseExamTextAndHtml(rawText: string, rawHtml: string): ParsedDocxQuestion[] {
  const split = splitAnswerSheetAndExam(rawText, rawHtml);
  const examPlainText = split.examText;
  const examHtml = split.examHtml;

  // 1. Answer key map from table or bottom section of the exam itself
  const answerKeyMap = extractAnswerKeyMap(examPlainText);

  // 2. Bold/underlined options in HTML (teacher markers) inside the exam slice
  const htmlCorrectMap = extractHtmlCorrectMap(examHtml);

  // 3. Question-to-image mapping from exam HTML structure
  const questionImageMap = extractHtmlQuestionImages(examHtml);
  const fallbackImages = extractAllHtmlImages(examHtml);

  // 4. Build ordered linear exam stream preserving <table> and [[IMG:...]] inline
  const isFullWebPageHtml = /<html\b|<body\b|<nav\b/i.test(examHtml);
  let workStream =
    examHtml && examHtml.trim().length > 0 && !isFullWebPageHtml
      ? examHtmlToLinearText(examHtml)
      : examPlainText;

  if (!workStream.trim()) {
    workStream = examPlainText;
  }

  // Exclude trailing answer-key matrix from creating fake questions when answer keys were detected
  const keySectionRegex = /(?:^|\n)\s*(?:BẢNG ĐÁP ÁN|ĐÁP ÁN|ANSWER KEY|KEY)\s*[:\n]/i;
  const keyMatch = workStream.match(keySectionRegex);
  if (keyMatch && keyMatch.index !== undefined && answerKeyMap.size >= 2 && keyMatch.index > workStream.length * 0.3) {
    workStream = workStream.slice(0, keyMatch.index).trim();
  }

  // Mask tables and inline image markers so regexes never match inside table cells or base64 data URIs
  const { masked: maskedStream, restore } = maskEmbeddedTablesAndImages(workStream);

  // Split masked stream into question blocks
  const questionRegex = /(?:^|\n)\s*(?:Câu|CÂU|Question|Bài)\s*([0-9]+)\s*[:.\-–]\s*/gi;

  const matches: Array<{ index: number; questionNumber: number }> = [];
  let match;
  while ((match = questionRegex.exec(maskedStream)) !== null) {
    matches.push({
      index: match.index,
      questionNumber: parseInt(match[1], 10)
    });
  }

  if (matches.length === 0) {
    const numRegex = /(?:^|\n)\s*([0-9]+)\s*[\.\)]\s+(?=[A-ZÀ-Ỹa-z0-9])/g;
    while ((match = numRegex.exec(maskedStream)) !== null) {
      matches.push({
        index: match.index,
        questionNumber: parseInt(match[1], 10)
      });
    }
  }

  const parsedQuestions: ParsedDocxQuestion[] = [];
  if (matches.length === 0) {
    return parsedQuestions;
  }

  // Inspect leading exam preamble before Question 1 (after the answer sheet ended)
  const leadingPreamble = restore(maskedStream.slice(0, matches[0].index)).trim();
  let currentSection: 1 | 2 | 3 | 4 | undefined = undefined;
  let currentSectionTitle: string | undefined = undefined;
  let pendingIntroForFirst = '';

  if (leadingPreamble) {
    const preambleLines = leadingPreamble.split('\n');
    const keptIntroLines: string[] = [];
    for (const rawLine of preambleLines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        if (keptIntroLines.length > 0) keptIntroLines.push('');
        continue;
      }
      if (SECTION_HEADING_LINE_RE.test(trimmed)) {
        currentSectionTitle = trimmed;
        currentSection = detectSectionFromHeading(trimmed);
        // When an answer sheet was present above, keep exact structure including section heading or non-heading lines
        if (split.hasAnswerSheet) {
          keptIntroLines.push(rawLine);
        }
        continue;
      }
      if (split.hasAnswerSheet || SHARED_CONTEXT_CUE_RE.test(trimmed) || trimmed.startsWith('<table') || trimmed.startsWith('[[IMG:')) {
        keptIntroLines.push(rawLine);
      }
    }
    pendingIntroForFirst = keptIntroLines.join('\n').trim();
  }

  let nextSectionTitle = currentSectionTitle;
  let nextSection = currentSection;
  let nextCarriedIntro = pendingIntroForFirst;

  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    const nextIndex = i + 1 < matches.length ? matches[i + 1].index : maskedStream.length;
    const rawChunk = maskedStream.slice(current.index, nextIndex);

    // Move any trailing PHẦN II / shared passage introducing Question i+1 out of chunk i
    const { trimmedChunk, carriedSectionTitle, carriedSection, carriedIntro } =
      i + 1 < matches.length
        ? extractTrailingPreambleForNext(rawChunk)
        : { trimmedChunk: rawChunk };

    const restoredChunk = restore(trimmedChunk);
    const fallbackImg = workStream.includes('[[IMG:') ? undefined : fallbackImages[i];
    const attachedImage = questionImageMap.get(current.questionNumber) || fallbackImg || undefined;

    const parsed = parseSingleQuestionChunk(
      restoredChunk,
      current.questionNumber,
      answerKeyMap,
      htmlCorrectMap,
      attachedImage,
      nextCarriedIntro,
      nextSection,
      nextSectionTitle
    );
    parsedQuestions.push(parsed);

    if (carriedSectionTitle) {
      nextSectionTitle = carriedSectionTitle;
      nextSection = carriedSection;
    }
    nextCarriedIntro = carriedIntro || '';
  }

  return parsedQuestions;
}

function parseSingleQuestionChunk(
  chunk: string,
  qNumber: number,
  answerKeyMap: Map<number, 'A' | 'B' | 'C' | 'D'>,
  htmlCorrectMap: Map<number, 'A' | 'B' | 'C' | 'D'>,
  attachedImage?: string,
  leadingIntro?: string,
  section?: 1 | 2 | 3 | 4,
  sectionTitle?: string
): ParsedDocxQuestion {
  const warnings: string[] = [];

  // Remove question prefix e.g. "Câu 1: "
  const cleanChunk = chunk.replace(/^\s*(?:Câu|CÂU|Question|Bài)?\s*[0-9]+\s*[:.\-–]\s*/i, '').trim();

  // Extract Explanation / Lời giải if present
  let promptAndOptions = cleanChunk;
  let explanation = '';

  const explanationMatch = promptAndOptions.match(/(?:^|\n)\s*(?:Lời giải|Hướng dẫn giải|Giải thích|Explanation)\s*[:.\-–]\s*([\s\S]*)$/i);
  if (explanationMatch && explanationMatch.index !== undefined) {
    explanation = explanationMatch[1].trim();
    promptAndOptions = promptAndOptions.substring(0, explanationMatch.index).trim();
  }

  let detectedCorrectFromInline: 'A' | 'B' | 'C' | 'D' | undefined = undefined;
  const inlineAnswerMatch = promptAndOptions.match(/(?:\n|\s)+(?:Đáp án(?:\s*đúng)?|Chọn(?:\s*đáp án)?|Key)\s*[:.\-–]\s*([A-D])\b\.?\s*$/i);
  if (inlineAnswerMatch && inlineAnswerMatch.index !== undefined) {
    detectedCorrectFromInline = inlineAnswerMatch[1].toUpperCase() as 'A' | 'B' | 'C' | 'D';
    promptAndOptions = promptAndOptions.substring(0, inlineAnswerMatch.index).trim();
  }

  // Mask embedded <table>...</table> and [[IMG:...]] while detecting question type and splitting options
  const { masked: maskedBody, restore } = maskEmbeddedTablesAndImages(promptAndOptions);

  const prependLeadingIntro = (rawPrompt: string): { prompt: string; primaryImg?: string } => {
    const combined = leadingIntro ? `${leadingIntro}\n\n${rawPrompt}` : rawPrompt;
    const { cleanSegment, images } = extractInlineImagesFromSegment(combined);
    const primaryImg = attachedImage || images[0];
    let finalText = cleanSegment;
    // Preserve extra images inline so zero images are ever dropped
    const extraImages = attachedImage ? images.filter((u) => u !== attachedImage) : images.slice(1);
    if (extraImages.length > 0) {
      const extraTags = extraImages
        .map((src) => `<img src="${src}" alt="Hình minh họa" class="max-h-72 max-w-full rounded-lg border my-2 object-contain" />`)
        .join('\n');
      finalText = `${finalText}\n${extraTags}`.trim();
    }
    return { prompt: finalText, primaryImg };
  };

  // 1. Detect if this is a True / False question (4 sub-items a, b, c, d)
  const isTrueFalseFormat =
    section === 2 ||
    /(?:đúng\s*[\/\-]\s*sai|đúng\s*hay\s*sai|khẳng định nào sau đây)/i.test(maskedBody) ||
    (/(?:^|\n)\s*[a-d]\s*[\)\.]/i.test(maskedBody) && !/(?:^|\n)\s*[A-D]\s*[\)\.]/i.test(maskedBody));

  if (isTrueFalseFormat) {
    const tfResult = parseTrueFalseQuestion(
      maskedBody,
      restore,
      qNumber,
      explanation,
      prependLeadingIntro,
      section,
      sectionTitle
    );
    if (tfResult) return tfResult;
  }

  // 2. Detect if this is a Fill-in-the-blank (Trả lời ngắn / Điền kết quả)
  const isFillBlankFormat =
    (section === 3 || /(?:điền\s*kết\s*quả|trả\s*lời\s*ngắn|kết\s*quả\s*bằng|đáp\s*số\s*:)/i.test(maskedBody)) &&
    !/(?:^|\s)[A-D]\s*[\.\)]/i.test(maskedBody);

  if (isFillBlankFormat) {
    return parseFillBlankQuestion(
      restore(maskedBody),
      qNumber,
      explanation,
      prependLeadingIntro,
      section,
      sectionTitle
    );
  }

  // 3. Detect if this is an Essay question (Tự luận)
  const isEssayFormat =
    (section === 4 || /(?:tự\s*luận|chứng\s*minh\s*rằng|hãy\s*giải\s*thích|bài\s*toán\s*sau)/i.test(maskedBody)) &&
    !/(?:^|\s)[A-D]\s*[\.\)]/i.test(maskedBody);

  if (isEssayFormat) {
    const { prompt, primaryImg } = prependLeadingIntro(restore(maskedBody));
    return {
      questionNumber: qNumber,
      section: section ?? 4,
      sectionTitle,
      type: 'essay',
      prompt: normalizeMathFormulas(prompt),
      imageUrl: primaryImg,
      explanation: normalizeMathFormulas(explanation),
      points: getDefaultPointsForQuestionType('essay'),
      warnings: []
    };
  }

  // 4. Default: Multiple Choice 4 options (A, B, C, D) — supports multi-line options and option tables/images
  const optionRegex =
    /(?:^|\s|\n)(\*|\[x\]|\(\*\))?\s*([A-D])\s*[\.\)]\s*([\s\S]+?)(?=(?:\s+(\*|\[x\]|\(\*\))?\s*[A-D]\s*[\.\)]|\n\s*(\*|\[x\]|\(\*\))?\s*[A-D]\s*[\.\)]|$))/gi;

  const foundOptions: Record<'A' | 'B' | 'C' | 'D', string> = {
    A: '',
    B: '',
    C: '',
    D: ''
  };
  const foundOptionImages: Partial<Record<'A' | 'B' | 'C' | 'D', string>> = {};

  let detectedCorrectFromAsterisk: 'A' | 'B' | 'C' | 'D' | undefined = undefined;

  const firstOptionIndex = maskedBody.search(/(?:^|\s|\n)(?:\*|\[x\]|\(\*\))?\s*[A-D]\s*[\.\)]/i);
  let rawPromptText = '';

  if (firstOptionIndex !== -1) {
    rawPromptText = restore(maskedBody.substring(0, firstOptionIndex).trim());
    const optionsSection = maskedBody.substring(firstOptionIndex);

    let optMatch;
    while ((optMatch = optionRegex.exec(optionsSection)) !== null) {
      const marker = optMatch[1];
      const optKey = optMatch[2].toUpperCase() as 'A' | 'B' | 'C' | 'D';
      const rawOptContent = restore(optMatch[3].trim());

      if (['A', 'B', 'C', 'D'].includes(optKey)) {
        const { cleanSegment, images } = extractInlineImagesFromSegment(rawOptContent);
        if (images[0]) {
          foundOptionImages[optKey] = images[0];
        }
        let finalOptText = cleanSegment;
        if (images.length > 1) {
          const extraTags = images
            .slice(1)
            .map((src) => `<img src="${src}" alt="Hình phương án ${optKey}" class="max-h-24 rounded border my-1 object-contain" />`)
            .join('\n');
          finalOptText = `${finalOptText}\n${extraTags}`.trim();
        }
        foundOptions[optKey] = normalizeMathFormulas(finalOptText);
        if (marker && (marker.includes('*') || marker.includes('[x]'))) {
          detectedCorrectFromAsterisk = optKey;
        }
      }
    }
  } else {
    rawPromptText = restore(maskedBody);
    warnings.push('Không tìm thấy các lựa chọn A, B, C, D theo định dạng chuẩn.');
  }

  let correctOption = detectedCorrectFromAsterisk
    || detectedCorrectFromInline
    || htmlCorrectMap.get(qNumber)
    || answerKeyMap.get(qNumber);

  const hasOptA = Boolean(foundOptions.A || foundOptionImages.A);
  const hasOptB = Boolean(foundOptions.B || foundOptionImages.B);
  const hasOptC = Boolean(foundOptions.C || foundOptionImages.C);
  const hasOptD = Boolean(foundOptions.D || foundOptionImages.D);

  if (!hasOptA || !hasOptB || !hasOptC || !hasOptD) {
    warnings.push('Một số đáp án A/B/C/D bị thiếu hoặc định dạng chưa đúng.');
  }

  if (!correctOption) {
    warnings.push('Chưa xác định được đáp án đúng từ tài liệu. Vui lòng chọn đáp án thủ công.');
  }

  const { prompt: finalPrompt, primaryImg } = prependLeadingIntro(rawPromptText || `Câu hỏi số ${qNumber}`);

  return {
    questionNumber: qNumber,
    section: section ?? 1,
    sectionTitle,
    type: 'multiple_choice',
    prompt: normalizeMathFormulas(finalPrompt),
    imageUrl: primaryImg,
    options: foundOptions,
    optionImages: Object.keys(foundOptionImages).length > 0 ? foundOptionImages : undefined,
    correctOption,
    explanation: normalizeMathFormulas(explanation),
    points: getDefaultPointsForQuestionType('multiple_choice'),
    isAmbiguous: warnings.length > 0,
    warnings
  };
}

function parseTrueFalseQuestion(
  maskedText: string,
  restore: (str: string) => string,
  qNumber: number,
  explanation: string,
  prependLeadingIntro: (rawPrompt: string) => { prompt: string; primaryImg?: string },
  section?: 1 | 2 | 3 | 4,
  sectionTitle?: string
): ParsedDocxQuestion | null {
  const itemRegex = /(?:^|\n|\s*)([a-d])\s*[\)\.]\s*([\s\S]+?)(?=(?:\n\s*[a-d]\s*[\)\.]|$))/gi;
  const subQuestions: TrueFalseItem[] = [];

  const firstIdx = maskedText.search(/(?:^|\n|\s*)[a-d]\s*[\)\.]/i);
  const rawPrompt = firstIdx !== -1 ? restore(maskedText.substring(0, firstIdx).trim()) : 'Chọn Đúng hoặc Sai cho mỗi ý kiến sau:';
  const itemsSection = firstIdx !== -1 ? maskedText.substring(firstIdx) : maskedText;

  let match;
  while ((match = itemRegex.exec(itemsSection)) !== null) {
    const key = match[1].toLowerCase() as 'a' | 'b' | 'c' | 'd';
    let statement = restore(match[2].trim());

    let isCorrect = true;
    if (/(?:\[S\]|\(Sai\)|\bSai\b|\bS\b)$/i.test(statement)) {
      isCorrect = false;
      statement = statement.replace(/(?:\[S\]|\(Sai\)|\bSai\b|\bS\b)$/i, '').trim();
    } else if (/(?:\[Đ\]|\[D\]|\(Đúng\)|\(Dung\)|\bĐúng\b|\bĐ\b)$/i.test(statement)) {
      isCorrect = true;
      statement = statement.replace(/(?:\[Đ\]|\[D\]|\(Đúng\)|\(Dung\)|\bĐúng\b|\bĐ\b)$/i, '').trim();
    }

    subQuestions.push({ key, text: normalizeMathFormulas(statement), correct: isCorrect });
  }

  if (subQuestions.length >= 2) {
    const { prompt, primaryImg } = prependLeadingIntro(rawPrompt || `Câu hỏi Đúng/Sai số ${qNumber}`);

    return {
      questionNumber: qNumber,
      section: section ?? 2,
      sectionTitle,
      type: 'true_false',
      prompt: normalizeMathFormulas(prompt),
      imageUrl: primaryImg,
      subQuestions,
      explanation: normalizeMathFormulas(explanation),
      points: getDefaultPointsForQuestionType('true_false'),
      warnings: subQuestions.length < 4 ? ['Câu hỏi Đúng/Sai có ít hơn 4 ý. Đã tự động nhận diện các ý có sẵn.'] : []
    };
  }

  return null;
}

function parseFillBlankQuestion(
  text: string,
  qNumber: number,
  explanation: string,
  prependLeadingIntro: (rawPrompt: string) => { prompt: string; primaryImg?: string },
  section?: 1 | 2 | 3 | 4,
  sectionTitle?: string
): ParsedDocxQuestion {
  const answerMatches = [...text.matchAll(/(?:Đáp số|Đáp án|(?<!Điền\s)Kết quả)\s*[:.\-–]\s*([^\n\r]+)/gi)];
  const answerMatch = answerMatches.length > 0 ? answerMatches[answerMatches.length - 1] : null;
  const acceptableAnswers: string[] = [];

  let rawPrompt = text;
  if (answerMatch && answerMatch.index !== undefined) {
    const rawAns = answerMatch[1].trim();
    if (rawAns) {
      acceptableAnswers.push(rawAns);
      if (rawAns.includes('.')) acceptableAnswers.push(rawAns.replace('.', ','));
      if (rawAns.includes(',')) acceptableAnswers.push(rawAns.replace(',', '.'));
    }
    rawPrompt = text.substring(0, answerMatch.index).trim();
  }

  const { prompt, primaryImg } = prependLeadingIntro(rawPrompt);
  const missingAns = acceptableAnswers.length === 0;
  return {
    questionNumber: qNumber,
    section: section ?? 3,
    sectionTitle,
    type: 'fill_blank',
    prompt: normalizeMathFormulas(prompt),
    imageUrl: primaryImg,
    acceptableAnswers,
    explanation: normalizeMathFormulas(explanation),
    points: getDefaultPointsForQuestionType('fill_blank'),
    isAmbiguous: missingAns,
    warnings: missingAns ? ['Chưa tìm thấy đáp án kết quả mẫu. Vui lòng nhập đáp số đúng thủ công.'] : []
  };
}

function extractAnswerKeyMap(text: string): Map<number, 'A' | 'B' | 'C' | 'D'> {
  const map = new Map<number, 'A' | 'B' | 'C' | 'D'>();
  const answerKeySectionRegex = /(?:BẢNG ĐÁP ÁN|ĐÁP ÁN|ANSWER KEY|KEY)\s*[:\n]([\s\S]*)$/i;
  const match = text.match(answerKeySectionRegex);
  if (!match) return map;

  const keyText = match[1];
  const itemRegex = /(?:Câu\s*)?([0-9]+)\s*[:.\-–\s]\s*([A-D])\b/gi;
  let itemMatch;
  while ((itemMatch = itemRegex.exec(keyText)) !== null) {
    const qNum = parseInt(itemMatch[1], 10);
    const key = itemMatch[2].toUpperCase() as 'A' | 'B' | 'C' | 'D';
    map.set(qNum, key);
  }
  return map;
}

function extractHtmlCorrectMap(html: string): Map<number, 'A' | 'B' | 'C' | 'D'> {
  const map = new Map<number, 'A' | 'B' | 'C' | 'D'>();
  const boldOptRegex = /(?:<strong>|<b>|<u>)\s*([A-D])\s*[\.\)]\s*(?:<\/strong>|<\/b>|<\/u>)/gi;
  const qHtmlRegex = /(?:^|>|\n)\s*(?:<[^>]+>)*\s*(?:Câu|CÂU|Question|Bài)\s*([0-9]+)\s*[:.\-–]/gi;
  
  const matches: Array<{ qNum: number; index: number }> = [];
  let m;
  while ((m = qHtmlRegex.exec(html)) !== null) {
    matches.push({ qNum: parseInt(m[1], 10), index: m.index });
  }

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const nextIdx = i + 1 < matches.length ? matches[i + 1].index : html.length;
    const chunkHtml = html.slice(cur.index, nextIdx);
    const boldMatch = chunkHtml.match(boldOptRegex);
    if (boldMatch) {
      const charMatch = boldMatch[0].match(/([A-D])/i);
      if (charMatch) {
        map.set(cur.qNum, charMatch[1].toUpperCase() as 'A' | 'B' | 'C' | 'D');
      }
    }
  }

  return map;
}

function extractHtmlQuestionImages(html: string): Map<number, string> {
  const map = new Map<number, string>();
  const qHtmlRegex = /(?:^|>|\n)\s*(?:<[^>]+>)*\s*(?:Câu|CÂU|Question|Bài)\s*([0-9]+)\s*[:.\-–]/gi;
  
  const matches: Array<{ qNum: number; index: number }> = [];
  let m;
  while ((m = qHtmlRegex.exec(html)) !== null) {
    matches.push({ qNum: parseInt(m[1], 10), index: m.index });
  }

  const imgRegex = /<img[^>]+src=["']([^"']+)["'][^>]*>/i;

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const nextIdx = i + 1 < matches.length ? matches[i + 1].index : html.length;
    const chunkHtml = html.slice(cur.index, nextIdx);
    const imgMatch = chunkHtml.match(imgRegex);
    if (imgMatch) {
      map.set(cur.qNum, imgMatch[1]);
    }
  }

  return map;
}

function extractAllHtmlImages(html: string): string[] {
  const images: string[] = [];
  const imgRegex = /<img[^>]+src=["']([^"']+)["'][^>]*>/gi;
  let match;
  while ((match = imgRegex.exec(html)) !== null) {
    images.push(match[1]);
  }
  return images;
}
