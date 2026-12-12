import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { jsPDF } from 'jspdf';
import { Exam, Question } from '../types';
import { OMRTemplateConfig, OMRTemplatePresetId } from '../types/omr';
import { createDefaultOMRTemplate, buildVariantKeyFromExam } from './omrSheetSpec';
import { createTemplateFromLibraryPreset } from './omrTemplateLibrary';
import { OMRSheetSvg } from '../components/omr/OMRSheetSvg';
import {
  exportOMRSheetToDocx,
  renderSvgMarkupToPngDataUrl,
} from './omrSheetExportUtils';
import { exportExamToWord } from './docxExportUtils';
import { latexToUnicodeMath, stripCommentsAndHtml } from './mathConverter';
import {
  getCachedSchoolConfig,
  getDefaultPointsForQuestionType,
} from '../services/schoolSettingsService';

export type ExamBundleMode =
  | 'exam'
  | 'omr_only'
  | 'exam_with_omr'
  | 'bundle_codes'
  | 'answers';

function sanitizeSlug(text: string): string {
  return (text || 'De_thi_EduTest')
    .replace(/[^a-zA-Z0-9à-ỹÀ-Ỹ\s-_]/g, '')
    .trim()
    .replace(/\s+/g, '_');
}

export function deterministicShuffleQuestions(list: Question[], seedNum: number): Question[] {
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

export function getQuestionsForExamCode(
  exam: Exam,
  questions: Question[],
  code: string
): { p1: Question[]; p2: Question[]; p3: Question[]; p4: Question[] } {
  const p1Raw = questions.filter((q) => q.type === 'multiple_choice');
  const p2Raw = questions.filter((q) => q.type === 'true_false');
  const p3Raw = questions.filter((q) => q.type === 'fill_blank');
  const p4Raw = questions.filter((q) => q.type === 'essay');

  const useOriginalOrder = Boolean(
    (exam.examCode && exam.examCode === code) || (exam.trialCode && exam.trialCode === code)
  );
  if (useOriginalOrder) {
    return { p1: p1Raw, p2: p2Raw, p3: p3Raw, p4: p4Raw };
  }

  const seed = (exam.id + '_' + code)
    .split('')
    .reduce((acc, c) => acc + c.charCodeAt(0), 0);

  return {
    p1: deterministicShuffleQuestions(p1Raw, seed + 11),
    p2: deterministicShuffleQuestions(p2Raw, seed + 37),
    p3: deterministicShuffleQuestions(p3Raw, seed + 53),
    p4: deterministicShuffleQuestions(p4Raw, seed + 73),
  };
}

/**
 * Builds an OMR template tailored either directly to the exam (auto-hiding unused sections)
 * or from a selected 2026 Library Preset (e.g. Official 2026 THPT Reference CV 1257).
 */
export function buildExamPrintOMRTemplate(
  exam: Exam,
  questions: Question[],
  options: {
    presetId?: 'auto' | OMRTemplatePresetId;
    schoolName?: string;
    paperSize?: 'A4' | 'A5';
    fontFamily?: 'Arial' | 'Times New Roman';
    codes?: string[];
  } = {}
): OMRTemplateConfig {
  const schoolCfg = getCachedSchoolConfig();
  const fontFamily = options.fontFamily || schoolCfg.defaultFontFamily || 'Arial';
  const schoolUpper = (options.schoolName || schoolCfg.schoolName).toUpperCase();

  if (options.presetId && options.presetId !== 'auto' && options.presetId !== 'custom') {
    const base = createTemplateFromLibraryPreset(options.presetId);
    const codeList =
      options.codes && options.codes.length > 0
        ? options.codes
        : [exam.examCode || '101', '102', '103', '104'].filter((v, i, a) => a.indexOf(v) === i);

    return {
      ...base,
      linkedExamId: exam.id,
      fontFamily,
      schoolName: schoolUpper,
      subjectName: exam.subjectName || base.subjectName,
      grade: exam.grade || base.grade,
      title: exam.title || base.title,
      examCodes: codeList.map((c) => buildVariantKeyFromExam(exam, questions, c)),
      sheetLayout: {
        ...(base.sheetLayout || {}),
        paperSize: base.isOfficialReference ? 'A4' : options.paperSize || base.sheetLayout?.paperSize || 'A4',
      },
    };
  }

  const autoTpl = createDefaultOMRTemplate(exam, questions);
  return {
    ...autoTpl,
    schoolName: schoolUpper,
    fontFamily,
    title: exam.title || autoTpl.title,
    sheetLayout: {
      ...(autoTpl.sheetLayout || {}),
      paperSize: options.paperSize || autoTpl.sheetLayout?.paperSize || 'A4',
    },
  };
}

interface TextPageRenderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  y: number;
}

const PDF_W = 1240; // ~150 DPI A4
const PDF_H = 1754;
const MARGIN_L = 88;
const MARGIN_R = 80;
const CONTENT_W = PDF_W - MARGIN_L - MARGIN_R;
const BOTTOM_Y = PDF_H - 86;

function createBlankPage(): TextPageRenderer {
  const canvas = document.createElement('canvas');
  canvas.width = PDF_W;
  canvas.height = PDF_H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PDF_W, PDF_H);
  return { canvas, ctx, y: 76 };
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = String(text || '').split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

function renderExamPagesToDataUrls(params: {
  exam: Exam;
  questions: Question[];
  code: string;
  schoolName: string;
  departmentName: string;
  examHeaderTitle: string;
  fontFamily: 'Arial' | 'Times New Roman';
}): string[] {
  const { exam, questions, code, schoolName, departmentName, examHeaderTitle, fontFamily } = params;
  const { p1, p2, p3, p4 } = getQuestionsForExamCode(exam, questions, code);
  const pages: TextPageRenderer[] = [createBlankPage()];
  let pg = pages[0];
  const fontCss =
    fontFamily === 'Times New Roman'
      ? '"Times New Roman", Times, serif'
      : 'Arial, Helvetica, sans-serif';

  const ensureSpace = (neededH: number) => {
    if (pg.y + neededH > BOTTOM_Y) {
      pg = createBlankPage();
      pages.push(pg);
    }
  };

  const drawWrapped = (
    text: string,
    opts: {
      size?: number;
      bold?: boolean;
      italic?: boolean;
      color?: string;
      indent?: number;
      lineGap?: number;
    } = {}
  ) => {
    const size = opts.size ?? 22;
    const indent = opts.indent ?? 0;
    const lineGap = opts.lineGap ?? Math.round(size * 1.42);
    const weight = opts.bold ? '700' : '400';
    const style = opts.italic ? 'italic' : 'normal';
    pg.ctx.font = `${style} ${weight} ${size}px ${fontCss}`;
    pg.ctx.fillStyle = opts.color ?? '#0f172a';
    pg.ctx.textAlign = 'left';

    const lines = wrapTextLines(pg.ctx, text, CONTENT_W - indent);
    for (const line of lines) {
      ensureSpace(lineGap + 4);
      pg.ctx.font = `${style} ${weight} ${size}px ${fontCss}`;
      pg.ctx.fillStyle = opts.color ?? '#0f172a';
      pg.ctx.fillText(line, MARGIN_L + indent, pg.y);
      pg.y += lineGap;
    }
  };

  // Header
  const halfW = CONTENT_W / 2;
  pg.ctx.textAlign = 'center';
  pg.ctx.fillStyle = '#0f172a';
  pg.ctx.font = `700 20px ${fontCss}`;
  pg.ctx.fillText(departmentName.toUpperCase(), MARGIN_L + halfW * 0.5, pg.y);
  pg.ctx.fillText(examHeaderTitle.toUpperCase(), MARGIN_L + halfW * 1.5, pg.y);
  pg.y += 28;

  pg.ctx.font = `700 21px ${fontCss}`;
  pg.ctx.fillText(schoolName.toUpperCase(), MARGIN_L + halfW * 0.5, pg.y);
  pg.ctx.fillText(
    `MÔN: ${(exam.subjectName || 'CHUNG').toUpperCase()} – KHỐI ${exam.grade || '10'}`,
    MARGIN_L + halfW * 1.5,
    pg.y
  );
  pg.y += 26;

  pg.ctx.font = `italic 19px ${fontCss}`;
  pg.ctx.fillText(`Mã đề thi: ${code}`, MARGIN_L + halfW * 0.5, pg.y);
  pg.ctx.fillText(
    `Thời gian làm bài: ${exam.durationMinutes || 45} phút (không kể phát đề)`,
    MARGIN_L + halfW * 1.5,
    pg.y
  );
  pg.y += 18;

  pg.ctx.strokeStyle = '#0f172a';
  pg.ctx.lineWidth = 2.5;
  pg.ctx.beginPath();
  pg.ctx.moveTo(MARGIN_L, pg.y);
  pg.ctx.lineTo(PDF_W - MARGIN_R, pg.y);
  pg.ctx.stroke();
  pg.y += 28;

  // Student info box
  pg.ctx.strokeStyle = '#94a3b8';
  pg.ctx.lineWidth = 1.5;
  pg.ctx.strokeRect(MARGIN_L, pg.y, CONTENT_W, 56);
  pg.ctx.textAlign = 'left';
  pg.ctx.font = `400 20px ${fontCss}`;
  pg.ctx.fillStyle = '#1e293b';
  pg.ctx.fillText(
    'Họ và tên thí sinh: ....................................................   Lớp: ..............   SBD: ................',
    MARGIN_L + 16,
    pg.y + 35
  );
  pg.y += 82;

  // Title
  pg.ctx.textAlign = 'center';
  pg.ctx.font = `700 26px ${fontCss}`;
  pg.ctx.fillStyle = '#0f172a';
  pg.ctx.fillText(exam.title.toUpperCase(), PDF_W / 2, pg.y);
  pg.y += 38;
  pg.ctx.textAlign = 'left';

  const drawSectionBanner = (title: string) => {
    ensureSpace(56);
    pg.ctx.fillStyle = '#f1f5f9';
    pg.ctx.fillRect(MARGIN_L, pg.y - 22, CONTENT_W, 34);
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.fillRect(MARGIN_L, pg.y - 22, 5, 34);
    pg.ctx.font = `700 21px ${fontCss}`;
    pg.ctx.fillText(title, MARGIN_L + 14, pg.y + 2);
    pg.y += 28;
  };

  if (p1.length > 0) {
    drawSectionBanner(`PHẦN I. Trắc nghiệm nhiều phương án lựa chọn (Câu 1 – Câu ${p1.length})`);
    p1.forEach((q, idx) => {
      ensureSpace(72);
      drawWrapped(`Câu ${idx + 1}: ${latexToUnicodeMath(q.prompt)}`, {
        size: 21,
        bold: true,
        lineGap: 29,
      });
      if (q.options) {
        (['A', 'B', 'C', 'D'] as const).forEach((k) => {
          drawWrapped(`${k}. ${latexToUnicodeMath(q.options?.[k] || '')}`, {
            size: 20,
            indent: 24,
            lineGap: 27,
          });
        });
      }
      pg.y += 8;
    });
  }

  if (p2.length > 0) {
    drawSectionBanner(`PHẦN II. Câu trắc nghiệm đúng / sai (Câu 1 – Câu ${p2.length})`);
    p2.forEach((q, idx) => {
      ensureSpace(84);
      drawWrapped(`Câu ${idx + 1}: ${latexToUnicodeMath(q.prompt)}`, {
        size: 21,
        bold: true,
        lineGap: 29,
      });
      (q.subQuestions || []).forEach((sub) => {
        drawWrapped(`${sub.key}) ${latexToUnicodeMath(sub.text)}`, {
          size: 20,
          indent: 24,
          lineGap: 27,
        });
      });
      pg.y += 8;
    });
  }

  if (p3.length > 0) {
    drawSectionBanner(`PHẦN III. Câu trả lời ngắn (Câu 1 – Câu ${p3.length})`);
    p3.forEach((q, idx) => {
      ensureSpace(64);
      drawWrapped(`Câu ${idx + 1}: ${latexToUnicodeMath(q.prompt)}`, {
        size: 21,
        bold: true,
        lineGap: 29,
      });
      drawWrapped('Trả lời (ghi và tô vào phiếu OMR): ........................................', {
        size: 19,
        italic: true,
        indent: 24,
        color: '#475569',
      });
      pg.y += 8;
    });
  }

  if (p4.length > 0) {
    const essayLabel = p3.length > 0 ? 'PHẦN IV' : 'PHẦN III';
    drawSectionBanner(`${essayLabel}. Tự luận`);
    p4.forEach((q, idx) => {
      ensureSpace(72);
      const pts = q.points ?? getDefaultPointsForQuestionType('essay');
      drawWrapped(`Câu ${idx + 1} (${pts} điểm): ${latexToUnicodeMath(q.prompt)}`, {
        size: 21,
        bold: true,
        lineGap: 29,
      });
      pg.y += 10;
    });
  }

  ensureSpace(44);
  pg.ctx.textAlign = 'center';
  pg.ctx.font = `700 20px ${fontCss}`;
  pg.ctx.fillStyle = '#475569';
  pg.ctx.fillText(`---------- HẾT (Mã đề ${code}) ----------`, PDF_W / 2, pg.y + 18);

  return pages.map((p) => {
    const url = p.canvas.toDataURL('image/jpeg', 0.92);
    p.canvas.width = 0;
    p.canvas.height = 0;
    return url;
  });
}

function renderAnswerPagesToDataUrls(params: {
  exam: Exam;
  questions: Question[];
  code: string;
  schoolName: string;
  teacherName: string;
  fontFamily: 'Arial' | 'Times New Roman';
}): string[] {
  const { exam, questions, code, schoolName, teacherName, fontFamily } = params;
  const { p1, p2, p3, p4 } = getQuestionsForExamCode(exam, questions, code);
  const pages: TextPageRenderer[] = [createBlankPage()];
  let pg = pages[0];
  const fontCss =
    fontFamily === 'Times New Roman'
      ? '"Times New Roman", Times, serif'
      : 'Arial, Helvetica, sans-serif';

  const ensureSpace = (neededH: number) => {
    if (pg.y + neededH > BOTTOM_Y) {
      pg = createBlankPage();
      pages.push(pg);
    }
  };

  pg.ctx.textAlign = 'center';
  pg.ctx.fillStyle = '#0f172a';
  pg.ctx.font = `700 24px ${fontCss}`;
  pg.ctx.fillText('ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM CHÍNH THỨC', PDF_W / 2, pg.y);
  pg.y += 30;
  pg.ctx.font = `700 20px ${fontCss}`;
  pg.ctx.fillText(
    `${schoolName.toUpperCase()} · ${exam.title.toUpperCase()} · MÃ ĐỀ ${code}`,
    PDF_W / 2,
    pg.y
  );
  pg.y += 38;
  pg.ctx.textAlign = 'left';

  if (p1.length > 0) {
    ensureSpace(64);
    pg.ctx.font = `700 21px ${fontCss}`;
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.fillText('1. PHẦN I (TRẮC NGHIỆM A/B/C/D):', MARGIN_L, pg.y);
    pg.y += 28;
    const cols = 10;
    const cellW = CONTENT_W / cols;
    for (let i = 0; i < p1.length; i += cols) {
      ensureSpace(66);
      const chunk = p1.slice(i, i + cols);
      chunk.forEach((q, cIdx) => {
        const x = MARGIN_L + cIdx * cellW;
        pg.ctx.strokeStyle = '#334155';
        pg.ctx.strokeRect(x, pg.y, cellW, 56);
        pg.ctx.textAlign = 'center';
        pg.ctx.font = `700 17px ${fontCss}`;
        pg.ctx.fillStyle = '#475569';
        pg.ctx.fillText(`C${i + cIdx + 1}`, x + cellW / 2, pg.y + 20);
        pg.ctx.font = `700 21px ${fontCss}`;
        pg.ctx.fillStyle = q.correctOption ? '#047857' : '#94a3b8';
        pg.ctx.fillText(q.correctOption || '---', x + cellW / 2, pg.y + 45);
      });
      pg.y += 62;
    }
    pg.ctx.textAlign = 'left';
    pg.y += 14;
  }

  if (p2.length > 0) {
    ensureSpace(64);
    pg.ctx.font = `700 21px ${fontCss}`;
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.fillText('2. PHẦN II (ĐÚNG / SAI):', MARGIN_L, pg.y);
    pg.y += 28;
    p2.forEach((q, idx) => {
      ensureSpace(34);
      const subMap = (q.subQuestions || []).reduce((acc, s) => {
        acc[s.key] = s.correct ? 'Đ' : 'S';
        return acc;
      }, {} as Record<string, string>);
      pg.ctx.font = `600 19px ${fontCss}`;
      pg.ctx.fillStyle = '#1e293b';
      pg.ctx.fillText(
        `Câu ${idx + 1}:   a) ${subMap.a || '-'}   b) ${subMap.b || '-'}   c) ${subMap.c || '-'}   d) ${subMap.d || '-'}`,
        MARGIN_L + 16,
        pg.y
      );
      pg.y += 28;
    });
    pg.y += 12;
  }

  if (p3.length > 0) {
    ensureSpace(64);
    pg.ctx.font = `700 21px ${fontCss}`;
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.fillText('3. PHẦN III (TRẢ LỜI NGẮN):', MARGIN_L, pg.y);
    pg.y += 28;
    p3.forEach((q, idx) => {
      ensureSpace(34);
      const ans =
        q.acceptableAnswers && q.acceptableAnswers.length > 0
          ? q.acceptableAnswers.join(' hoặc ')
          : q.correctOption || q.sampleAnswer || 'Chưa thiết lập';
      pg.ctx.font = `600 19px ${fontCss}`;
      pg.ctx.fillStyle = '#047857';
      pg.ctx.fillText(`Câu ${idx + 1}: ${ans}`, MARGIN_L + 16, pg.y);
      pg.y += 28;
    });
    pg.y += 12;
  }

  if (p4.length > 0) {
    ensureSpace(64);
    pg.ctx.font = `700 21px ${fontCss}`;
    pg.ctx.fillStyle = '#0f172a';
    pg.ctx.fillText(
      `4. ${p3.length > 0 ? 'PHẦN IV' : 'PHẦN III'} (HƯỚNG DẪN CHẤM TỰ LUẬN):`,
      MARGIN_L,
      pg.y
    );
    pg.y += 28;
    p4.forEach((q, idx) => {
      const pts = q.points ?? getDefaultPointsForQuestionType('essay');
      const lines = wrapTextLines(
        pg.ctx,
        `Câu ${idx + 1} (${pts} đ): ${stripCommentsAndHtml(q.sampleAnswer || q.rubric || q.prompt)}`,
        CONTENT_W - 20
      );
      pg.ctx.font = `400 18px ${fontCss}`;
      pg.ctx.fillStyle = '#334155';
      for (const ln of lines) {
        ensureSpace(28);
        pg.ctx.fillText(ln, MARGIN_L + 16, pg.y);
        pg.y += 25;
      }
      pg.y += 8;
    });
  }

  ensureSpace(40);
  pg.ctx.textAlign = 'right';
  pg.ctx.font = `italic 18px ${fontCss}`;
  pg.ctx.fillStyle = '#475569';
  pg.ctx.fillText(`Người lập hướng dẫn chấm: ${teacherName}`, PDF_W - MARGIN_R, pg.y + 18);

  return pages.map((p) => {
    const url = p.canvas.toDataURL('image/jpeg', 0.92);
    p.canvas.width = 0;
    p.canvas.height = 0;
    return url;
  });
}

export async function exportExamBundleToPdf(params: {
  exam: Exam;
  questions: Question[];
  mode: ExamBundleMode;
  codes: string[];
  schoolName: string;
  departmentName?: string;
  examHeaderTitle: string;
  teacherName: string;
  fontFamily: 'Arial' | 'Times New Roman';
  omrTemplate: OMRTemplateConfig;
  preFillExamCodeBubbles: boolean;
  includeAnswerKeyAtEnd: boolean;
  onProgress?: (label: string) => void;
}): Promise<void> {
  const {
    exam,
    questions,
    mode,
    codes,
    schoolName,
    departmentName,
    examHeaderTitle,
    teacherName,
    fontFamily,
    omrTemplate,
    preFillExamCodeBubbles,
    includeAnswerKeyAtEnd,
    onProgress,
  } = params;

  const schoolCfg = getCachedSchoolConfig();
  const resolvedDept = departmentName || schoolCfg.departmentName;
  const targetCodes = codes.length > 0 ? codes : [exam.examCode || '101'];
  const paperSize = omrTemplate.sheetLayout?.paperSize || 'A4';
  const omrFormat = paperSize === 'A5' ? 'a5' : 'a4';
  const omrW = paperSize === 'A5' ? 148 : 210;
  const omrH = paperSize === 'A5' ? 210 : 297;
  const omrRenderW = paperSize === 'A5' ? 1480 : 2100;
  const omrRenderH = paperSize === 'A5' ? 2100 : 2970;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: mode === 'omr_only' ? omrFormat : 'a4',
    compress: true,
  });

  let hasWrittenFirstPage = false;
  const appendA4Jpeg = (dataUrl: string) => {
    if (hasWrittenFirstPage) pdf.addPage('a4', 'portrait');
    pdf.addImage(dataUrl, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    hasWrittenFirstPage = true;
  };
  const appendOmrSheet = async (code: string) => {
    onProgress?.(`Đang kết xuất Phiếu OMR Mã đề ${code}...`);
    const svgMarkup = renderToStaticMarkup(
      React.createElement(OMRSheetSvg, {
        template: { ...omrTemplate, fontFamily },
        prefill: { examCode: code, preFillExamCodeBubbles },
      })
    );
    const pngDataUrl = await renderSvgMarkupToPngDataUrl(svgMarkup, omrRenderW, omrRenderH);
    if (hasWrittenFirstPage) pdf.addPage(omrFormat, 'portrait');
    pdf.addImage(pngDataUrl, 'PNG', 0, 0, omrW, omrH, undefined, 'FAST');
    hasWrittenFirstPage = true;
  };

  for (const code of targetCodes) {
    if (mode === 'exam' || mode === 'exam_with_omr' || mode === 'bundle_codes') {
      onProgress?.(`Đang tạo Đề thi Mã ${code}...`);
      const examImgs = renderExamPagesToDataUrls({
        exam,
        questions,
        code,
        schoolName,
        departmentName: resolvedDept,
        examHeaderTitle,
        fontFamily,
      });
      examImgs.forEach(appendA4Jpeg);
    }

    if (mode === 'omr_only' || mode === 'exam_with_omr' || mode === 'bundle_codes') {
      await appendOmrSheet(code);
    }

    if (mode === 'answers') {
      onProgress?.(`Đang tạo Đáp án Mã ${code}...`);
      const ansImgs = renderAnswerPagesToDataUrls({
        exam,
        questions,
        code,
        schoolName,
        teacherName,
        fontFamily,
      });
      ansImgs.forEach(appendA4Jpeg);
    }
  }

  if (
    includeAnswerKeyAtEnd &&
    (mode === 'exam_with_omr' || mode === 'bundle_codes')
  ) {
    for (const code of targetCodes) {
      onProgress?.(`Đang thêm Đáp án Mã ${code}...`);
      const ansImgs = renderAnswerPagesToDataUrls({
        exam,
        questions,
        code,
        schoolName,
        teacherName,
        fontFamily,
      });
      ansImgs.forEach(appendA4Jpeg);
    }
  }

  const slug = sanitizeSlug(exam.title);
  const modeSuffix =
    mode === 'omr_only'
      ? 'Phieu_OMR'
      : mode === 'exam_with_omr'
      ? 'De_thi_kem_OMR'
      : mode === 'bundle_codes'
      ? 'Bo_de_va_OMR'
      : mode === 'answers'
      ? 'Dap_an'
      : 'De_thi';
  pdf.save(`${modeSuffix}_${slug}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function exportExamBundleToWord(params: {
  exam: Exam;
  questions: Question[];
  mode: ExamBundleMode;
  codes: string[];
  schoolName: string;
  departmentName?: string;
  fontFamily: 'Arial' | 'Times New Roman';
  omrTemplate: OMRTemplateConfig;
  preFillExamCodeBubbles: boolean;
  includeAnswerKeyAtEnd: boolean;
}): Promise<void> {
  const {
    exam,
    questions,
    mode,
    codes,
    schoolName,
    departmentName,
    fontFamily,
    omrTemplate,
    preFillExamCodeBubbles,
    includeAnswerKeyAtEnd,
  } = params;

  const targetCodes = codes.length > 0 ? codes : [exam.examCode || '101'];

  if (mode === 'omr_only') {
    await exportOMRSheetToDocx(
      { ...omrTemplate, fontFamily },
      { examCode: targetCodes[0], preFillExamCodeBubbles }
    );
    return;
  }

  if (mode === 'answers') {
    const { p1, p2, p3, p4 } = getQuestionsForExamCode(exam, questions, targetCodes[0]);
    await exportExamToWord(exam, [...p1, ...p2, ...p3, ...p4], 'answers_only', {
      schoolName,
      departmentName,
      fontFamily,
      examCode: targetCodes[0],
    });
    return;
  }

  for (const code of targetCodes) {
    const { p1, p2, p3, p4 } = getQuestionsForExamCode(exam, questions, code);
    const orderedQs = [...p1, ...p2, ...p3, ...p4];
    await exportExamToWord(
      exam,
      orderedQs,
      includeAnswerKeyAtEnd ? 'full_combined' : 'exam_only',
      {
        schoolName,
        departmentName,
        fontFamily,
        examCode: code,
        includeOMRSheet: mode === 'exam_with_omr' || mode === 'bundle_codes',
        omrTemplate: { ...omrTemplate, fontFamily },
        preFillExamCodeBubbles,
      }
    );
  }
}
