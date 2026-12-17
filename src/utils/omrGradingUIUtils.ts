import {
  OMRCellReadState,
  OMRImageQuality,
  OMROptionLetter,
  OMRPart1QuestionResult,
  OMRPart2QuestionResult,
  OMRPart3ShortQuestionResult,
  OMRPart3ShortReading,
  OMRQuestionGradeStatus,
  OMRRowReading,
  OMRScanAnalysis,
  OMRSubKey,
  OMRTemplateConfig,
  OMRTrueFalseValue,
} from '../types/omr';
import { computeOMRScoreBreakdown } from './omrSheetSpec';

/**
 * Unified 5-Color Convention across Left Sheet Overlay, Right Results Panel, and Summary Cards.
 * Strictly separates:
 * - green: Student filled the correct answer
 * - red: Student filled the wrong answer
 * - yellow: Needs verification (uncertain / multiple / faint / erasure / blurry / indeterminate)
 * - gray: Student left blank (never auto-flagged as recognition error)
 * - blue: Standard correct answer key configured by the teacher
 */
export type OMRVisualSemantic =
  | 'correct'
  | 'wrong'
  | 'needs_review'
  | 'blank'
  | 'correct_key';

export const OMR_COLOR_TOKENS: Record<
  OMRVisualSemantic,
  {
    label: string;
    shortLabel: string;
    strokeHex: string;
    badgeBgHex: string;
    cardClass: string;
    badgeClass: string;
    dotClass: string;
    ringClass: string;
  }
> = {
  correct: {
    label: 'Đúng',
    shortLabel: 'Đúng',
    strokeHex: '#16a34a',
    badgeBgHex: '#16a34a',
    cardClass: 'bg-emerald-50 border-emerald-300 text-emerald-900',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    dotClass: 'bg-emerald-600',
    ringClass: 'ring-2 ring-emerald-500 border-emerald-500',
  },
  wrong: {
    label: 'Sai',
    shortLabel: 'Sai',
    strokeHex: '#dc2626',
    badgeBgHex: '#dc2626',
    cardClass: 'bg-rose-50 border-rose-300 text-rose-900',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
    dotClass: 'bg-rose-600',
    ringClass: 'ring-2 ring-rose-500 border-rose-500',
  },
  needs_review: {
    label: 'Cần kiểm tra',
    shortLabel: 'Cần KT',
    strokeHex: '#eab308',
    badgeBgHex: '#d97706',
    cardClass: 'bg-amber-50 border-amber-400 text-amber-950',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-400',
    dotClass: 'bg-amber-500',
    ringClass: 'ring-2 ring-amber-500 border-amber-500',
  },
  blank: {
    label: 'Bỏ trống',
    shortLabel: 'Trống',
    strokeHex: '#64748b',
    badgeBgHex: '#64748b',
    cardClass: 'bg-slate-50 border-slate-300 text-slate-700',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-slate-500',
    ringClass: 'ring-2 ring-slate-400 border-slate-400',
  },
  correct_key: {
    label: 'Đáp án chuẩn',
    shortLabel: 'ĐA chuẩn',
    strokeHex: '#2563eb',
    badgeBgHex: '#2563eb',
    cardClass: 'bg-blue-50 border-blue-300 text-blue-900',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-300',
    dotClass: 'bg-blue-600',
    ringClass: 'ring-2 ring-blue-500 border-blue-500',
  },
};

export type OMRSelectionTarget =
  | { section: 'part1'; questionNumber: number }
  | { section: 'part2'; questionNumber: number; subKey?: OMRSubKey }
  | { section: 'part3_short'; questionNumber: number };

export function serializeOMRTarget(target: OMRSelectionTarget | null): string {
  if (!target) return '';
  if (target.section === 'part1') return `p1:${target.questionNumber}`;
  if (target.section === 'part2') {
    return target.subKey
      ? `p2:${target.questionNumber}:${target.subKey}`
      : `p2:${target.questionNumber}`;
  }
  return `p3s:${target.questionNumber}`;
}

export function getVerificationKeyPart1(q: number): string {
  return `p1:${q}`;
}

export function getVerificationKeyPart2(q: number, sk: OMRSubKey): string {
  return `p2:${q}:${sk}`;
}

export function getVerificationKeyPart3Short(q: number): string {
  return `p3s:${q}`;
}

export type OMRVerificationSource = 'auto' | 'teacher_verified' | 'teacher_edited';

export interface OMRVerificationEntry {
  source: Exclude<OMRVerificationSource, 'auto'>;
  verifiedValue: string | null;
  previousAutoValue: string | null;
  previousAutoState: OMRCellReadState;
  verifiedAt: string;
}

export type OMRVerificationMap = Record<string, OMRVerificationEntry>;

export interface OMRChangeLogEntry {
  id: string;
  targetKey: string;
  targetLabel: string;
  action: 'confirm' | 'edit';
  fromLabel: string;
  toLabel: string;
  timestamp: string;
}

export type OMRSpecialRecognitionCase =
  | 'correct_single'
  | 'wrong_single'
  | 'blank'
  | 'multiple'
  | 'faint'
  | 'erasure'
  | 'blurry'
  | 'indeterminate'
  | 'no_key';

export interface OMRRecognitionDiagnostics {
  caseType: OMRSpecialRecognitionCase;
  caseLabel: string;
  semantic: OMRVisualSemantic;
  suggestedAnswer: string | null;
  sortedBubbles: Array<{ label: string; fillScore: number; coreDarkRatio: number }>;
  confidencePercent: number;
  explanation: string;
}

export function mapGradeStatusToSemantic(
  status: OMRQuestionGradeStatus | OMRPart3ShortQuestionResult['status']
): OMRVisualSemantic {
  switch (status) {
    case 'correct':
      return 'correct';
    case 'wrong':
      return 'wrong';
    case 'multiple':
    case 'ambiguous':
    case 'manual_pending':
      return 'needs_review';
    case 'blank':
    case 'no_key':
    default:
      return 'blank';
  }
}

export function classifySpecialRecognitionCase<T extends string>(params: {
  reading?: OMRRowReading<T> | null;
  gradeStatus: OMRQuestionGradeStatus;
  quality?: OMRImageQuality | null;
  verificationEntry?: OMRVerificationEntry;
}): OMRRecognitionDiagnostics {
  const { reading, gradeStatus, quality, verificationEntry } = params;
  const bubbles = [...(reading?.bubbles || [])]
    .map((b) => ({
      label: b.label,
      fillScore: b.fillScore,
      coreDarkRatio: b.coreDarkRatio,
    }))
    .sort((a, b) => b.fillScore - a.fillScore);

  const confidencePercent = Math.round((reading?.confidence ?? 0) * 100);
  const top1 = bubbles[0];
  const top2 = bubbles[1];
  const suggested =
    reading?.candidates && reading.candidates.length > 0
      ? String(reading.candidates[0])
      : top1 && top1.fillScore >= 0.165
      ? top1.label
      : null;

  // Teacher already verified/edited this item -> grading status reflects confirmed truth
  if (verificationEntry) {
    const semantic = mapGradeStatusToSemantic(gradeStatus);
    if (gradeStatus === 'correct') {
      return {
        caseType: 'correct_single',
        caseLabel: 'Tô đúng (GV đã xác nhận)',
        semantic,
        suggestedAnswer: suggested,
        sortedBubbles: bubbles,
        confidencePercent: 100,
        explanation: 'Giáo viên đã kiểm tra và xác nhận đáp án học sinh trùng khớp đáp án chuẩn.',
      };
    }
    if (gradeStatus === 'wrong') {
      return {
        caseType: 'wrong_single',
        caseLabel: 'Tô sai (GV đã xác nhận)',
        semantic,
        suggestedAnswer: suggested,
        sortedBubbles: bubbles,
        confidencePercent: 100,
        explanation: 'Giáo viên đã kiểm tra và xác nhận đáp án học sinh chọn không khớp đáp án chuẩn.',
      };
    }
    if (gradeStatus === 'blank') {
      return {
        caseType: 'blank',
        caseLabel: 'Bỏ trống (GV đã xác nhận)',
        semantic: 'blank',
        suggestedAnswer: null,
        sortedBubbles: bubbles,
        confidencePercent: 100,
        explanation: 'Giáo viên xác nhận học sinh bỏ trống câu này (không tính lỗi nhận diện).',
      };
    }
  }

  // Automatic recognition classification
  if (gradeStatus === 'correct') {
    return {
      caseType: 'correct_single',
      caseLabel: 'Tô đúng 1 đáp án',
      semantic: 'correct',
      suggestedAnswer: reading?.value ? String(reading.value) : suggested,
      sortedBubbles: bubbles,
      confidencePercent,
      explanation: reading?.value
        ? `Nhận diện rõ đáp án ${reading.value} (${confidencePercent}% tin cậy) — khớp đáp án chuẩn.`
        : 'Khớp đáp án chuẩn.',
    };
  }

  if (gradeStatus === 'wrong') {
    return {
      caseType: 'wrong_single',
      caseLabel: 'Tô sai 1 đáp án',
      semantic: 'wrong',
      suggestedAnswer: reading?.value ? String(reading.value) : suggested,
      sortedBubbles: bubbles,
      confidencePercent,
      explanation: reading?.value
        ? `Học sinh tô ${reading.value} (${confidencePercent}% tin cậy) — khác đáp án chuẩn.`
        : 'Khác đáp án chuẩn.',
    };
  }

  if (gradeStatus === 'blank') {
    return {
      caseType: 'blank',
      caseLabel: 'Học sinh bỏ trống',
      semantic: 'blank',
      suggestedAnswer: null,
      sortedBubbles: bubbles,
      confidencePercent: Math.max(confidencePercent, 80),
      explanation: 'Không có ô nào vượt ngưỡng tô — học sinh để trống (không tự gán lỗi nhận diện).',
    };
  }

  if (gradeStatus === 'no_key') {
    return {
      caseType: 'no_key',
      caseLabel: 'Chưa có đáp án chuẩn',
      semantic: 'blank',
      suggestedAnswer: reading?.value ? String(reading.value) : suggested,
      sortedBubbles: bubbles,
      confidencePercent,
      explanation: 'Mã đề chưa thiết lập đáp án chuẩn cho câu này.',
    };
  }

  // Yellow needs-review special cases (multiple / faint / erasure / blurry / indeterminate)
  if (reading?.state === 'multiple' || gradeStatus === 'multiple') {
    const cands = (reading?.candidates || []).join(', ');
    return {
      caseType: 'multiple',
      caseLabel: 'Tô nhiều đáp án',
      semantic: 'needs_review',
      suggestedAnswer: null,
      sortedBubbles: bubbles,
      confidencePercent,
      explanation:
        reading?.reason ||
        `Phát hiện nhiều ô có nét tô (${cands || 'từ 2 ô trở lên'}) — cần GV đối chiếu ảnh gốc.`,
    };
  }

  if (quality?.isBlurry && quality.blurScore < 2.2) {
    return {
      caseType: 'blurry',
      caseLabel: 'Vùng nhận diện mờ / nhòe',
      semantic: 'needs_review',
      suggestedAnswer: suggested,
      sortedBubbles: bubbles,
      confidencePercent,
      explanation:
        reading?.reason ||
        'Ảnh tại vùng nhận diện bị mờ/nhòe — không tự suy đoán, cần giáo viên kiểm tra.',
    };
  }

  if (
    top1 &&
    top2 &&
    top1.fillScore >= 0.25 &&
    top2.fillScore >= 0.165 &&
    (top1.fillScore - top2.fillScore < 0.34 ||
      (reading?.candidates && reading.candidates.length >= 2))
  ) {
    return {
      caseType: 'erasure',
      caseLabel: 'Nghi tẩy chưa sạch',
      semantic: 'needs_review',
      suggestedAnswer: suggested,
      sortedBubbles: bubbles,
      confidencePercent,
      explanation:
        reading?.reason ||
        `Ô ${top1.label} (${Math.round(top1.fillScore * 100)}%) và ${top2.label} (${Math.round(
          top2.fillScore * 100
        )}%) có độ đậm gần nhau — nghi vấn tẩy chưa sạch.`,
    };
  }

  if (top1 && top1.fillScore >= 0.14 && top1.fillScore < 0.30) {
    return {
      caseType: 'faint',
      caseLabel: 'Tô quá mờ',
      semantic: 'needs_review',
      suggestedAnswer: suggested,
      sortedBubbles: bubbles,
      confidencePercent,
      explanation:
        reading?.reason ||
        `Ô ${top1.label} tô nhạt (${Math.round(top1.fillScore * 100)}%) chưa đủ ngưỡng chắc chắn.`,
    };
  }

  return {
    caseType: 'indeterminate',
    caseLabel: 'Không xác định được',
    semantic: 'needs_review',
    suggestedAnswer: suggested,
    sortedBubbles: bubbles,
    confidencePercent,
    explanation:
      reading?.reason || 'Tín hiệu ô tô không đủ rõ ràng — chờ giáo viên kiểm tra và xác nhận.',
  };
}

/**
 * Merges raw OMR readings + teacher edits + explicit teacher verification states
 * so confirming an ambiguous question as Blank ('null') cleanly resolves its pending status.
 */
export function buildEffectiveAnswersAndStates(params: {
  template: OMRTemplateConfig;
  analysis: OMRScanAnalysis | null;
  locked: boolean;
  part1Edits: Record<number, OMROptionLetter | null>;
  part2Edits: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>>;
  part3ShortEdits: Record<number, string>;
  verificationMap: OMRVerificationMap;
}): {
  part1Answers: Record<number, OMROptionLetter | null>;
  part1States: Record<number, { state: OMRCellReadState }>;
  part2Answers: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>>;
  part2States: Record<number, Record<OMRSubKey, { state: OMRCellReadState }>>;
  part3ShortAnswers: Record<number, string>;
  part3ShortReadings: Record<number, OMRPart3ShortReading> | undefined;
} {
  const {
    template,
    analysis,
    locked,
    part1Edits,
    part2Edits,
    part3ShortEdits,
    verificationMap,
  } = params;

  const part1Answers: Record<number, OMROptionLetter | null> = {};
  const part1States: Record<number, { state: OMRCellReadState }> = {};
  for (let q = 1; q <= template.part1Count; q++) {
    const r = analysis?.part1Readings?.[q];
    const vEntry = verificationMap[getVerificationKeyPart1(q)];
    if (locked) {
      const val = part1Edits[q] ?? null;
      part1Answers[q] = val;
      if (vEntry) {
        part1States[q] = { state: val ? 'selected' : 'blank' };
      } else if (r?.state === 'ambiguous' && val && val === r.value) {
        part1States[q] = { state: 'ambiguous' };
      } else {
        part1States[q] = { state: val ? 'selected' : r?.state || 'blank' };
      }
    } else {
      part1Answers[q] =
        r?.state === 'selected' || r?.state === 'ambiguous' ? r.value : null;
      part1States[q] = { state: r?.state || 'blank' };
    }
  }

  const subKeys: OMRSubKey[] = ['a', 'b', 'c', 'd'];
  const part2Answers: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>> = {};
  const part2States: Record<number, Record<OMRSubKey, { state: OMRCellReadState }>> = {};

  for (let q = 1; q <= template.part2Count; q++) {
    const rBlock = analysis?.part2Readings?.[q];
    part2Answers[q] = { a: null, b: null, c: null, d: null };
    part2States[q] = {
      a: { state: 'blank' },
      b: { state: 'blank' },
      c: { state: 'blank' },
      d: { state: 'blank' },
    };
    for (const sk of subKeys) {
      const sr = rBlock?.[sk];
      const vEntry = verificationMap[getVerificationKeyPart2(q, sk)];
      if (locked) {
        const val = part2Edits[q]?.[sk] ?? null;
        part2Answers[q][sk] = val;
        if (vEntry) {
          part2States[q][sk] = { state: val ? 'selected' : 'blank' };
        } else if (sr?.state === 'ambiguous' && val && val === sr.value) {
          part2States[q][sk] = { state: 'ambiguous' };
        } else {
          part2States[q][sk] = { state: val ? 'selected' : sr?.state || 'blank' };
        }
      } else {
        part2Answers[q][sk] =
          sr?.state === 'selected' || sr?.state === 'ambiguous' ? sr.value : null;
        part2States[q][sk] = { state: sr?.state || 'blank' };
      }
    }
  }

  const p3ShortCount = Math.max(0, template.part3ShortCount || 0);
  const part3ShortAnswers: Record<number, string> = {};
  const part3ShortReadings: Record<number, OMRPart3ShortReading> | undefined = analysis?.part3ShortReadings
    ? { ...analysis.part3ShortReadings }
    : undefined;

  for (let q = 1; q <= p3ShortCount; q++) {
    const raw = analysis?.part3ShortReadings?.[q];
    const vEntry = verificationMap[getVerificationKeyPart3Short(q)];
    const entered = locked
      ? part3ShortEdits[q] ?? ''
      : raw?.recognizedText ?? '';
    part3ShortAnswers[q] = entered;
    if (part3ShortReadings && raw && vEntry) {
      part3ShortReadings[q] = {
        ...raw,
        state: entered.trim() ? 'selected' : 'blank',
        recognizedText: entered,
        needsManualReview: false,
      };
    }
  }

  return {
    part1Answers,
    part1States,
    part2Answers,
    part2States,
    part3ShortAnswers,
    part3ShortReadings,
  };
}

export interface UnifiedOMRStatistics {
  totalItems: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  needsReviewCount: number;
  noKeyCount: number;
  confirmedScore: number;
  provisionalScore: number;
  potentialMaxScore: number;
  maxScore: number;
  hasPendingVerification: boolean;
  verifiedByTeacherCount: number;
  editedByTeacherCount: number;
  pendingTargets: OMRSelectionTarget[];
}

/**
 * Single source of truth for statistics shown in the UI:
 * - Every Part I question = 1 unit
 * - Every Part II sub-item (a, b, c, d) = 1 independent unit
 * - Every Part III Short question = 1 unit
 * Guarantees: correctCount + wrongCount + blankCount + needsReviewCount + noKeyCount === totalItems
 * Never marks unverified yellow items as wrong.
 */
export function buildUnifiedOMRStatistics(params: {
  template: OMRTemplateConfig;
  examCode: string;
  breakdown: ReturnType<typeof computeOMRScoreBreakdown>;
  analysis?: OMRScanAnalysis | null;
  verificationMap: OMRVerificationMap;
  part1Answers: Record<number, OMROptionLetter | null>;
  part2Answers: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>>;
  part3ShortAnswers: Record<number, string>;
}): UnifiedOMRStatistics {
  const {
    template,
    examCode,
    breakdown,
    analysis,
    verificationMap,
    part1Answers,
    part2Answers,
    part3ShortAnswers,
  } = params;

  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;
  let needsReviewCount = 0;
  let noKeyCount = 0;
  let confirmedScore = 0;
  const pendingTargets: OMRSelectionTarget[] = [];

  // Part I
  for (const res of breakdown.part1Results) {
    const sem = mapGradeStatusToSemantic(res.status);
    if (sem === 'correct') {
      correctCount++;
      confirmedScore += res.earnedPoints;
    } else if (sem === 'wrong') {
      wrongCount++;
    } else if (sem === 'needs_review') {
      needsReviewCount++;
      pendingTargets.push({ section: 'part1', questionNumber: res.questionNumber });
    } else if (res.status === 'no_key') {
      noKeyCount++;
    } else {
      blankCount++;
    }
  }

  // Part II (each sub-item a, b, c, d tracked independently!)
  const subKeys: OMRSubKey[] = ['a', 'b', 'c', 'd'];
  for (const blk of breakdown.part2Results) {
    let blockHasPending = false;
    for (const sk of subKeys) {
      const sub = blk.items[sk];
      const sem = mapGradeStatusToSemantic(sub.status);
      if (sem === 'correct') {
        correctCount++;
      } else if (sem === 'wrong') {
        wrongCount++;
      } else if (sem === 'needs_review') {
        needsReviewCount++;
        blockHasPending = true;
        pendingTargets.push({ section: 'part2', questionNumber: blk.questionNumber, subKey: sk });
      } else if (sub.status === 'no_key') {
        noKeyCount++;
      } else {
        blankCount++;
      }
    }
    if (!blockHasPending) {
      confirmedScore += blk.earnedPoints;
    }
  }

  // Part III Short Answer
  for (const sr of breakdown.part3ShortResults) {
    const sem = mapGradeStatusToSemantic(sr.status);
    if (sem === 'correct') {
      correctCount++;
      confirmedScore += sr.earnedPoints;
    } else if (sem === 'wrong') {
      wrongCount++;
    } else if (sem === 'needs_review') {
      needsReviewCount++;
      pendingTargets.push({ section: 'part3_short', questionNumber: sr.questionNumber });
    } else if (sr.status === 'no_key') {
      noKeyCount++;
    } else {
      blankCount++;
    }
  }

  // Essay score is explicitly teacher-entered so always confirmed
  confirmedScore += breakdown.part3EssayScore;

  // Estimate potential score if pending yellow items with single software suggestions are accepted
  let potentialMaxScore = breakdown.totalScore;
  if (needsReviewCount > 0 && analysis) {
    const simP1 = { ...part1Answers };
    const simP2: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>> = {};
    for (const qKey of Object.keys(part2Answers)) {
      const q = Number(qKey);
      simP2[q] = { ...part2Answers[q] };
    }
    const simP3Short = { ...part3ShortAnswers };

    for (const res of breakdown.part1Results) {
      if (res.status === 'ambiguous') {
        const raw = analysis.part1Readings?.[res.questionNumber];
        const cand = raw?.candidates?.[0];
        if (cand) simP1[res.questionNumber] = cand;
      }
    }
    for (const blk of breakdown.part2Results) {
      for (const sk of subKeys) {
        if (blk.items[sk].status === 'ambiguous') {
          const cand = analysis.part2Readings?.[blk.questionNumber]?.[sk]?.candidates?.[0];
          if (cand && simP2[blk.questionNumber]) {
            simP2[blk.questionNumber][sk] = cand;
          }
        }
      }
    }
    const simBreakdown = computeOMRScoreBreakdown({
      template,
      examCode,
      part1Answers: simP1,
      part2Answers: simP2,
      part3ShortAnswers: simP3Short,
      part3ShortReadings: analysis.part3ShortReadings,
      part3EssayScore: breakdown.part3EssayScore,
    });
    potentialMaxScore = Math.max(breakdown.totalScore, simBreakdown.totalScore);
  }

  const vValues = Object.values(verificationMap);
  const verifiedByTeacherCount = vValues.length;
  const editedByTeacherCount = vValues.filter((v) => v.source === 'teacher_edited').length;

  const totalItems = correctCount + wrongCount + blankCount + needsReviewCount + noKeyCount;

  return {
    totalItems,
    correctCount,
    wrongCount,
    blankCount,
    needsReviewCount,
    noKeyCount,
    confirmedScore: Number(confirmedScore.toFixed(2)),
    provisionalScore: Number(breakdown.totalScore.toFixed(2)),
    potentialMaxScore: Number(potentialMaxScore.toFixed(2)),
    maxScore: breakdown.maxScore,
    hasPendingVerification: needsReviewCount > 0,
    verifiedByTeacherCount,
    editedByTeacherCount,
    pendingTargets,
  };
}

/**
 * Helper to enrich breakdown readings with preserved bubble measurements & diagnostics from raw scan analysis.
 */
export function getPart1RawReading(
  analysis: OMRScanAnalysis | null,
  res: OMRPart1QuestionResult
): OMRRowReading<OMROptionLetter> {
  return analysis?.part1Readings?.[res.questionNumber] || res.reading;
}

export function getPart2SubRawReading(
  analysis: OMRScanAnalysis | null,
  blk: OMRPart2QuestionResult,
  sk: OMRSubKey
): OMRRowReading<OMRTrueFalseValue> {
  return analysis?.part2Readings?.[blk.questionNumber]?.[sk] || blk.items[sk].reading;
}

export function getPart3ShortRawReading(
  analysis: OMRScanAnalysis | null,
  sr: OMRPart3ShortQuestionResult
): OMRPart3ShortReading {
  return analysis?.part3ShortReadings?.[sr.questionNumber] || sr.reading;
}
