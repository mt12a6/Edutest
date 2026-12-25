import {
  OMRKeyVariant,
  OMROptionLetter,
  OMRPart1QuestionResult,
  OMRPart2QuestionResult,
  OMRPart2ScoringMode,
  OMRPart3ShortQuestionResult,
  OMRPart3ShortReading,
  OMRShortAnswerKey,
  OMRSubKey,
  OMRTemplateConfig,
  OMRTrueFalseValue
} from '../types/omr';
import { Exam, Question } from '../types';
import { evaluateShortAnswer, isMultipleChoiceCorrect } from './grading';
import { resolveOrderedExamQuestionsByCode } from './regularAnswerSheetUtils';
import { getCachedSchoolConfig, getDefaultPointsForQuestionType } from '../services/schoolSettingsService';

export const SHORT_ANSWER_BUBBLE_CHARS = ['-', '.', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/**
 * Canonical A4 coordinate dimensions (aspect 1 : 1.414) shared identically
 * between the printable SVG OMR sheet and the Computer Vision perspective warpper.
 */
export const OMR_CANVAS_W = 1000;
export const OMR_CANVAS_H = 1414;
export const OMR_PX_PER_MM = OMR_CANVAS_W / 210; // ~4.7619 px/mm on A4 width
export const OMR_MIN_FIDUCIAL_EDGE_MM = 4.5;

export interface Point2D {
  x: number;
  y: number;
}

export interface BubbleSpec<T extends string = string> {
  label: T;
  cx: number;
  cy: number;
  r: number;
}

export interface DigitColumnSpec {
  colIndex: number;
  boxX: number;
  boxY: number;
  bubbles: BubbleSpec<string>[]; // '0'..'9'
}

export interface Part1RowSpec {
  questionNumber: number;
  colIndex: number;
  rowInCol: number;
  labelX: number;
  cy: number;
  bubbles: BubbleSpec<OMROptionLetter>[]; // A, B, C, D
}

export interface Part2QuestionBlockSpec {
  questionNumber: number;
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  rows: Array<{
    subKey: OMRSubKey;
    cy: number;
    bubbles: BubbleSpec<OMRTrueFalseValue>[]; // Đ, S
  }>;
}

export interface Part3ShortQuestionBlockSpec {
  questionNumber: number;
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  charBoxW: number;
  charBoxH: number;
  charBoxY: number;
  columns: Array<{
    charIndex: number;
    boxX: number;
    cx: number;
    bubbles: BubbleSpec<string>[]; // '-', '.', '0'..'9'
  }>;
}

export interface OMRSheetGeometry {
  width: number;
  height: number;
  fiducials: {
    tl: Point2D;
    tr: Point2D;
    br: Point2D;
    bl: Point2D;
    outerSize: number;
    innerWhiteSize: number;
    innerCoreSize: number;
  };
  orientationBar: {
    x: number;
    y: number;
    w: number;
    h: number;
    oppositeBlankRect: { x: number; y: number; w: number; h: number };
  };
  headerBox: { x: number; y: number; w: number; h: number };
  studentInfoBox: { x: number; y: number; w: number; h: number };
  scoreBox: { x: number; y: number; w: number; h: number };
  sbdSection: {
    boxX: number;
    boxY: number;
    boxW: number;
    boxH: number;
    columns: DigitColumnSpec[];
  };
  examCodeSection: {
    boxX: number;
    boxY: number;
    boxW: number;
    boxH: number;
    columns: DigitColumnSpec[];
  };
  part1Section: {
    boxX: number;
    boxY: number;
    boxW: number;
    boxH: number;
    columnBoxes: Array<{ x: number; y: number; w: number; h: number; startQ: number; endQ: number }>;
    rows: Part1RowSpec[];
  };
  part2Section: {
    visible: boolean;
    boxX: number;
    boxY: number;
    boxW: number;
    boxH: number;
    blocks: Part2QuestionBlockSpec[];
  };
  part3ShortSection: {
    visible: boolean;
    boxX: number;
    boxY: number;
    boxW: number;
    boxH: number;
    blocks: Part3ShortQuestionBlockSpec[];
  };
  part3Section: {
    visible: boolean;
    boxX: number;
    boxY: number;
    boxW: number;
    boxH: number;
    lineSpacing: number;
  };
  metaFlags: {
    schemaVersion: 1 | 2;
    showScoreBox: boolean;
    showSignature: boolean;
    showBubbleGuide: boolean;
    essaySectionLabel: 'PHẦN III' | 'PHẦN IV';
    paperSize: 'A4' | 'A5';
    style: 'minimal' | 'standard';
  };
}

export function generateOMRSheetGeometry(config: Pick<
  OMRTemplateConfig,
  'sbdDigits' | 'examCodeDigits' | 'part1Count' | 'part2Count' | 'includePart3Essay'
> & Partial<Pick<OMRTemplateConfig, 'schemaVersion' | 'part3ShortCount' | 'sheetLayout'>>): OMRSheetGeometry {
  const width = OMR_CANVAS_W;
  const height = OMR_CANVAS_H;

  const p1Count = Math.max(0, Math.min(60, Math.round(config.part1Count || 0)));
  const p2Count = Math.max(0, Math.min(8, Math.round(config.part2Count || 0)));
  const p3ShortCount = Math.max(0, Math.min(8, Math.round(config.part3ShortCount || 0)));
  const layout = config.sheetLayout || {};
  const useAdaptiveV2 = config.schemaVersion === 2 || p3ShortCount > 0;

  // 4 nested bullseye corner fiducials (black -> white -> black) with safe >= 4.5mm paper edge clearance
  const insetMm = Math.max(3.0, Math.min(15.0, layout.fiducialInsetMm ?? 5.5));
  const fidSizeMm = Math.max(6.5, Math.min(12.0, layout.fiducialSizeMm ?? 8.4));
  const outerSize = Math.round(fidSizeMm * OMR_PX_PER_MM);
  const innerWhiteSize = Math.round(outerSize * 0.6);
  const innerCoreSize = Math.round(outerSize * 0.25);
  const edgeOffsetPx = Math.ceil(insetMm * OMR_PX_PER_MM);
  const cxLeft = edgeOffsetPx + outerSize / 2;
  const cxRight = width - cxLeft;
  const cyTop = edgeOffsetPx + outerSize / 2;
  const cyBottom = height - cyTop;

  const fiducials = {
    tl: { x: cxLeft, y: cyTop },
    tr: { x: cxRight, y: cyTop },
    br: { x: cxRight, y: cyBottom },
    bl: { x: cxLeft, y: cyBottom },
    outerSize,
    innerWhiteSize,
    innerCoreSize,
  };

  // Asymmetric Top-Left Orientation Bar (and blank control area on bottom-right for 0 vs 180 test)
  const barX = Math.round(cxLeft + outerSize / 2 + 12);
  const barY = Math.round(cyTop - 7);
  const barW = 62;
  const barH = 14;
  const orientationBar = {
    x: barX,
    y: barY,
    w: barW,
    h: barH,
    oppositeBlankRect: {
      x: width - barX - barW,
      y: height - barY - barH,
      w: barW,
      h: barH,
    },
  };

  // Symmetric safe printable area keeping clear breathing room from corner fiducials
  const areaX = Math.max(70, Math.round(cxLeft + outerSize / 2 + 6));
  const areaW = width - areaX * 2;
  const rightEdge = areaX + areaW;

  // Top Header banner (content sits cleanly inside safe bounds)
  const style: 'minimal' | 'standard' = layout.style || (useAdaptiveV2 ? 'minimal' : 'standard');
  const paperSize: 'A4' | 'A5' = layout.paperSize || 'A4';
  const showScoreBox = useAdaptiveV2 ? Boolean(layout.showScoreBox ?? (style === 'standard')) : true;
  const showSignature = useAdaptiveV2 ? Boolean(layout.showSignature ?? (style === 'standard')) : true;
  const showBubbleGuide = useAdaptiveV2 ? Boolean(layout.showBubbleGuide ?? (style === 'standard')) : true;

  const topHeaderY = Math.max(useAdaptiveV2 ? 64 : 68, Math.round(cyTop + outerSize / 2 + 6));
  const headerBox = useAdaptiveV2
    ? { x: areaX, y: topHeaderY, w: areaW, h: 52 }
    : { x: areaX, y: topHeaderY, w: areaW, h: 64 };

  // Left Upper Area: Student Info & optional Teacher Score Summary
  const gridBoxY = topHeaderY + headerBox.h + (useAdaptiveV2 ? 8 : 10);
  const gridBoxH = useAdaptiveV2 ? 252 : 270;

  // Right Upper Area: SBD Grid (4 or 6 cols) + Mã đề Grid (3 cols)
  const digitDy = useAdaptiveV2 ? 20.5 : 22.5;
  const digitBubbleR = useAdaptiveV2 ? 7.6 : 7.8;

  const sbdColsCount = config.sbdDigits === 6 ? 6 : 4;
  const sbdColStep = config.sbdDigits === 6 ? 25 : 30;
  const sbdBoxW = config.sbdDigits === 6 ? 184 : 160;
  const examCodeBoxW = 126;

  // Align right edge at rightEdge
  const examCodeBoxX = rightEdge - examCodeBoxW;
  const sbdBoxX = examCodeBoxX - 12 - sbdBoxW;
  const studentInfoW = Math.max(360, sbdBoxX - 12 - areaX);

  const studentInfoBox = !useAdaptiveV2
    ? { x: areaX, y: gridBoxY, w: studentInfoW, h: 162 }
    : showScoreBox
    ? { x: areaX, y: gridBoxY, w: studentInfoW, h: 162 }
    : { x: areaX, y: gridBoxY, w: studentInfoW, h: gridBoxH };

  const scoreBox = !useAdaptiveV2
    ? { x: areaX, y: gridBoxY + 172, w: studentInfoW, h: 98 }
    : showScoreBox
    ? { x: areaX, y: gridBoxY + 170, w: studentInfoW, h: gridBoxH - 170 }
    : { x: areaX, y: gridBoxY + gridBoxH, w: studentInfoW, h: 0 };

  const firstDigitCenterY = gridBoxY + (useAdaptiveV2 ? 52 : 58); // leaves header + handwritten digit boxes cleanly on top

  const sbdColumns: DigitColumnSpec[] = [];
  const sbdStartX = sbdBoxX + (sbdBoxW - (sbdColsCount - 1) * sbdColStep) / 2;
  for (let c = 0; c < sbdColsCount; c++) {
    const cx = sbdStartX + c * sbdColStep;
    const bubbles: BubbleSpec<string>[] = [];
    for (let d = 0; d <= 9; d++) {
      bubbles.push({
        label: String(d),
        cx,
        cy: firstDigitCenterY + d * digitDy,
        r: digitBubbleR,
      });
    }
    sbdColumns.push({
      colIndex: c,
      boxX: cx - 10,
      boxY: gridBoxY + 24,
      bubbles,
    });
  }

  const examCodeColsCount = 3;
  const examCodeColStep = 31;
  const examCodeColumns: DigitColumnSpec[] = [];
  const examCodeStartX = examCodeBoxX + (examCodeBoxW - (examCodeColsCount - 1) * examCodeColStep) / 2;
  for (let c = 0; c < examCodeColsCount; c++) {
    const cx = examCodeStartX + c * examCodeColStep;
    const bubbles: BubbleSpec<string>[] = [];
    for (let d = 0; d <= 9; d++) {
      bubbles.push({
        label: String(d),
        cx,
        cy: firstDigitCenterY + d * digitDy,
        r: digitBubbleR,
      });
    }
    examCodeColumns.push({
      colIndex: c,
      boxX: cx - 11,
      boxY: gridBoxY + 24,
      bubbles,
    });
  }

  // ==================== ADAPTIVE BUDGET CHECK FOR V2 ====================
  const essayEnabled =
    layout.showEssaySection !== undefined ? layout.showEssaySection : Boolean(config.includePart3Essay);
  const shortRowCount = p3ShortCount > 0 ? Math.ceil(p3ShortCount / 4) : 0;
  const isTightStack =
    useAdaptiveV2 &&
    ((p1Count >= 28 && (p2Count > 0 || p3ShortCount > 0)) ||
      shortRowCount === 2 && (p1Count > 16 || p2Count > 4 || essayEnabled));

  // ==================== PART I: MULTIPLE CHOICE A, B, C, D ====================
  const part1StartY = gridBoxY + gridBoxH + (useAdaptiveV2 ? 12 : 12);
  let part1H = 0;
  const part1Rows: Part1RowSpec[] = [];
  const columnBoxes: Array<{ x: number; y: number; w: number; h: number; startQ: number; endQ: number }> = [];

  if (p1Count > 0) {
    const requestedCols = layout.part1Cols;
    const numCols =
      p1Count > 40 || requestedCols === 5
        ? 5
        : requestedCols === 2 && p1Count <= 30 && useAdaptiveV2
        ? 2
        : 4;
    const rowsPerCol =
      numCols === 5
        ? Math.max(8, Math.ceil(p1Count / 5))
        : numCols === 2
        ? Math.ceil(p1Count / 2)
        : p1Count >= 12
        ? Math.ceil(p1Count / 4)
        : p1Count <= 8
        ? 4
        : 3;
    const activeCols = Math.min(numCols, Math.ceil(p1Count / rowsPerCol));

    const colGap = numCols === 5 ? 10 : numCols === 2 ? 26 : 14;
    const colW = (areaW - colGap * (numCols - 1)) / numCols;
    const rowDy = isTightStack
      ? rowsPerCol >= 11
        ? 19.4
        : 20.8
      : rowsPerCol >= 12
      ? 23.2
      : rowsPerCol === 11
      ? 24.2
      : 25.2;
    const bubbleR = numCols === 5 ? 7.6 : isTightStack ? 7.8 : 8.4;
    const bubbleStep =
      numCols === 5
        ? Math.min(24.2, (colW - 58) / 3.2)
        : numCols === 2
        ? 44.0
        : Math.min(28.0, (colW - 62) / 3.2);
    const headerBarH = isTightStack ? 28 : 34;

    const maxRowsUsed = Math.min(rowsPerCol, p1Count);
    const colBoxH = headerBarH + (isTightStack ? 10 : 16) + maxRowsUsed * rowDy;
    part1H = (isTightStack ? 26 : 32) + colBoxH + (isTightStack ? 6 : 10);

    const letters: OMROptionLetter[] = ['A', 'B', 'C', 'D'];
    for (let c = 0; c < activeCols; c++) {
      const startQ = c * rowsPerCol + 1;
      const endQ = Math.min(p1Count, (c + 1) * rowsPerCol);
      if (startQ > p1Count) break;

      const boxX = areaX + c * (colW + colGap);
      const boxY = part1StartY + (isTightStack ? 24 : 30);
      columnBoxes.push({ x: boxX, y: boxY, w: colW, h: colBoxH, startQ, endQ });

      const labelX = boxX + (numCols === 2 ? 32 : numCols === 5 ? 15 : 17);
      const firstBubbleX = boxX + (numCols === 5 ? Math.min(50, colW * 0.305) : numCols === 2 ? 120 : 58);

      for (let q = startQ; q <= endQ; q++) {
        const rowInCol = q - startQ;
        const cy = boxY + headerBarH + (isTightStack ? 6 : 10) + rowInCol * rowDy;
        const bubbles: BubbleSpec<OMROptionLetter>[] = letters.map((letter, idx) => ({
          label: letter,
          cx: firstBubbleX + idx * bubbleStep,
          cy,
          r: bubbleR,
        }));
        part1Rows.push({
          questionNumber: q,
          colIndex: c,
          rowInCol,
          labelX,
          cy,
          bubbles,
        });
      }
    }
  }

  // ==================== PART II: TRUE / FALSE (Đ/S a,b,c,d) ====================
  const sectionGap = isTightStack ? 8 : 12;
  const part2StartY = p1Count > 0 ? part1StartY + part1H + sectionGap : part1StartY;
  let part2H = 0;
  const part2Blocks: Part2QuestionBlockSpec[] = [];

  if (p2Count > 0) {
    const blocksPerRow = 4;
    const blockRowsCount = Math.ceil(p2Count / blocksPerRow);
    const blockGapX = 16;
    const blockGapY = isTightStack ? 8 : 12;
    const blockW = (areaW - blockGapX * (blocksPerRow - 1)) / blocksPerRow;
    const blockH = isTightStack ? 120 : 140;
    const subDy = isTightStack ? 20.5 : 24;
    const tfR = isTightStack ? 7.6 : 8.2;

    part2H = (isTightStack ? 26 : 34) + blockRowsCount * blockH + (blockRowsCount - 1) * blockGapY + (isTightStack ? 6 : 10);

    const subKeys: OMRSubKey[] = ['a', 'b', 'c', 'd'];
    for (let idx = 0; idx < p2Count; idx++) {
      const rIdx = Math.floor(idx / blocksPerRow);
      const cIdx = idx % blocksPerRow;
      const bx = areaX + cIdx * (blockW + blockGapX);
      const by = part2StartY + (isTightStack ? 24 : 32) + rIdx * (blockH + blockGapY);

      const cxTrue = bx + blockW * 0.48;
      const cxFalse = bx + blockW * 0.78;

      const rows = subKeys.map((sk, sIdx) => {
        const cy = by + (isTightStack ? 36 : 44) + sIdx * subDy;
        return {
          subKey: sk,
          cy,
          bubbles: [
            { label: 'Đ' as OMRTrueFalseValue, cx: cxTrue, cy, r: tfR },
            { label: 'S' as OMRTrueFalseValue, cx: cxFalse, cy, r: tfR },
          ],
        };
      });

      part2Blocks.push({
        questionNumber: idx + 1,
        boxX: bx,
        boxY: by,
        boxW: blockW,
        boxH: blockH,
        rows,
      });
    }
  }

  // ==================== PART III (SHORT ANSWER): -, ., 0..9 MATRIX ====================
  const part3ShortStartY =
    p2Count > 0
      ? part2StartY + part2H + sectionGap
      : p1Count > 0
      ? part1StartY + part1H + sectionGap
      : part1StartY;
  let part3ShortH = 0;
  const part3ShortBlocks: Part3ShortQuestionBlockSpec[] = [];
  const maxBottomY = Math.min(1332, Math.round(cyBottom - outerSize / 2 - 12));

  if (p3ShortCount > 0) {
    const blocksPerRow = 4;
    const blockRowsCount = Math.ceil(p3ShortCount / blocksPerRow);
    const blockGapX = 16;
    const blockGapY = isTightStack ? 8 : 12;
    const blockW = (areaW - blockGapX * (blocksPerRow - 1)) / blocksPerRow;
    const shortChars = Math.max(4, Math.min(6, Math.round(layout.shortBoxChars || 4)));

    const maxBottomBound = essayEnabled ? Math.min(1236, maxBottomY - 90) : maxBottomY;
    const headerAllowance = 28;
    const availForBlocks = Math.max(190, maxBottomBound - part3ShortStartY - headerAllowance - (blockRowsCount - 1) * blockGapY);
    const targetBlockH = Math.min(blockRowsCount === 1 ? 260 : 235, Math.floor(availForBlocks / blockRowsCount));

    const charBoxH = targetBlockH >= 230 ? 22 : 19;
    const charBoxTopOffset = 22;
    const bubbleStartOffset = charBoxTopOffset + charBoxH + (targetBlockH >= 230 ? 15 : 13);
    const shortDy = Math.max(12.2, Math.min(16.2, (targetBlockH - bubbleStartOffset - 10) / 11));
    const shortBubbleR = shortDy >= 15 ? 6.0 : shortDy >= 13.5 ? 5.5 : 5.1;
    const blockH = Math.round(bubbleStartOffset + 11 * shortDy + 10);

    part3ShortH = 26 + blockRowsCount * blockH + (blockRowsCount - 1) * blockGapY + 8;

    const colStep = shortChars === 4 ? 36 : shortChars === 5 ? 30 : 25.5;
    const charBoxW = Math.min(25, colStep - 4);
    const colAreaLeftPad = 30;
    const colAreaW = blockW - colAreaLeftPad - 8;

    for (let idx = 0; idx < p3ShortCount; idx++) {
      const rIdx = Math.floor(idx / blocksPerRow);
      const cIdx = idx % blocksPerRow;
      const bx = areaX + cIdx * (blockW + blockGapX);
      const by = part3ShortStartY + 26 + rIdx * (blockH + blockGapY);

      const firstColCenterX = bx + colAreaLeftPad + (colAreaW - (shortChars - 1) * colStep) / 2;
      const columns: Part3ShortQuestionBlockSpec['columns'] = [];

      for (let c = 0; c < shortChars; c++) {
        const cx = firstColCenterX + c * colStep;
        const bubbles: BubbleSpec<string>[] = SHORT_ANSWER_BUBBLE_CHARS.map((ch, rowIdx) => ({
          label: ch,
          cx,
          cy: by + bubbleStartOffset + rowIdx * shortDy,
          r: shortBubbleR,
        }));
        columns.push({
          charIndex: c,
          boxX: cx - charBoxW / 2,
          cx,
          bubbles,
        });
      }

      part3ShortBlocks.push({
        questionNumber: idx + 1,
        boxX: bx,
        boxY: by,
        boxW: blockW,
        boxH: blockH,
        charBoxW,
        charBoxH,
        charBoxY: by + charBoxTopOffset,
        columns,
      });
    }
  }

  // ==================== ESSAY ZONE (PHẦN III hoặc PHẦN IV) ====================
  const part3StartY =
    p3ShortCount > 0
      ? part3ShortStartY + part3ShortH + sectionGap
      : p2Count > 0
      ? part2StartY + part2H + sectionGap
      : p1Count > 0
      ? part1StartY + part1H + sectionGap
      : part1StartY;
  const remainingH = Math.max(0, maxBottomY - part3StartY);
  const part3Visible = essayEnabled && remainingH >= 75;

  return {
    width,
    height,
    fiducials,
    orientationBar,
    headerBox,
    studentInfoBox,
    scoreBox,
    sbdSection: {
      boxX: sbdBoxX,
      boxY: gridBoxY,
      boxW: sbdBoxW,
      boxH: gridBoxH,
      columns: sbdColumns,
    },
    examCodeSection: {
      boxX: examCodeBoxX,
      boxY: gridBoxY,
      boxW: examCodeBoxW,
      boxH: gridBoxH,
      columns: examCodeColumns,
    },
    part1Section: {
      boxX: areaX,
      boxY: part1StartY,
      boxW: areaW,
      boxH: part1H,
      columnBoxes,
      rows: part1Rows,
    },
    part2Section: {
      visible: p2Count > 0,
      boxX: areaX,
      boxY: part2StartY,
      boxW: areaW,
      boxH: part2H,
      blocks: part2Blocks,
    },
    part3ShortSection: {
      visible: p3ShortCount > 0,
      boxX: areaX,
      boxY: part3ShortStartY,
      boxW: areaW,
      boxH: part3ShortH,
      blocks: part3ShortBlocks,
    },
    part3Section: {
      visible: part3Visible,
      boxX: areaX,
      boxY: part3StartY,
      boxW: areaW,
      boxH: part3Visible ? remainingH : 0,
      lineSpacing: remainingH >= 200 ? 32 : 28,
    },
    metaFlags: {
      schemaVersion: useAdaptiveV2 ? 2 : 1,
      showScoreBox,
      showSignature,
      showBubbleGuide,
      essaySectionLabel: p3ShortCount > 0 ? 'PHẦN IV' : 'PHẦN III',
      paperSize,
      style,
    },
  };
}

export interface OMRFiducialSafetyReport {
  edgeClearanceMm: number;
  minClearanceMm: number;
  isSafe: boolean;
  innerZoneGapMm: number;
  warnings: string[];
}

export function validateOMRFiducialSafety(
  geom: OMRSheetGeometry,
  template?: Partial<OMRTemplateConfig>
): OMRFiducialSafetyReport {
  const halfOuter = geom.fiducials.outerSize / 2;
  const leftEdgePx = geom.fiducials.tl.x - halfOuter;
  const topEdgePx = geom.fiducials.tl.y - halfOuter;
  const rightEdgePx = geom.width - (geom.fiducials.tr.x + halfOuter);
  const bottomEdgePx = geom.height - (geom.fiducials.bl.y + halfOuter);
  const minEdgePx = Math.min(leftEdgePx, topEdgePx, rightEdgePx, bottomEdgePx);

  const scaleFactor = template?.sheetLayout?.paperSize === 'A5' ? 148 / 210 : 1;
  const edgeClearanceMm = Number(((minEdgePx / OMR_PX_PER_MM) * scaleFactor).toFixed(2));
  const innerZoneGapPx = Math.min(
    geom.headerBox.y - (geom.fiducials.tl.y + halfOuter),
    geom.headerBox.x - (geom.fiducials.tl.x + halfOuter)
  );
  const innerZoneGapMm = Number(((innerZoneGapPx / OMR_PX_PER_MM) * scaleFactor).toFixed(2));

  const warnings: string[] = [];
  if (edgeClearanceMm < OMR_MIN_FIDUCIAL_EDGE_MM) {
    warnings.push(
      `Dấu định vị hiện cách mép giấy ${edgeClearanceMm} mm (< ${OMR_MIN_FIDUCIAL_EDGE_MM} mm tối thiểu theo quy chuẩn), có nguy cơ bị cắt khi in.`
    );
  }
  if (innerZoneGapMm < 1.0) {
    warnings.push(
      `Khoảng cách từ dấu định vị tới vùng nội dung chỉ còn ${innerZoneGapMm} mm. Nên giảm lùi mép hoặc thu gọn nội dung.`
    );
  }

  return {
    edgeClearanceMm,
    minClearanceMm: OMR_MIN_FIDUCIAL_EDGE_MM,
    isSafe: edgeClearanceMm >= OMR_MIN_FIDUCIAL_EDGE_MM && innerZoneGapMm >= 0.8,
    innerZoneGapMm,
    warnings,
  };
}

export function resolveCanonicalOptionLetter(
  rawValue?: string | null,
  options?: Record<string, string>
): OMROptionLetter | null {
  if (!rawValue) return null;
  const trimmed = String(rawValue).trim();
  if (!trimmed) return null;

  const upper = trimmed.toUpperCase();
  if (upper === 'A' || upper === 'B' || upper === 'C' || upper === 'D') {
    return upper;
  }

  // Handle formats like "A.", "B)", "(C)", "[D]", "Đáp án: B"
  const cleaned = upper.replace(/^(ĐÁP\s*ÁN|DAP\s*AN|CHỌN|CHON)\s*[:.\-–]?\s*/i, '').replace(/[^A-D]/g, '');
  if (cleaned.length === 1 && (cleaned === 'A' || cleaned === 'B' || cleaned === 'C' || cleaned === 'D')) {
    return cleaned;
  }

  // Handle cases where correctOption stores the option text itself
  if (options) {
    for (const key of ['A', 'B', 'C', 'D'] as const) {
      if (isMultipleChoiceCorrect(trimmed, key, options)) {
        return key;
      }
    }
  }

  return null;
}

/**
 * Matches an examCode string against template variants without silently falling back
 * to an unrelated code's answer key.
 */
export function findMatchingExamCodeVariant(
  examCodes: OMRKeyVariant[] | undefined,
  examCode: string | undefined | null
): OMRKeyVariant | null {
  if (!examCodes || examCodes.length === 0 || !examCode) return null;
  const cleanTarget = String(examCode).trim();
  if (!cleanTarget || cleanTarget === '__UNREADABLE__' || cleanTarget.includes('?')) return null;

  const exact = examCodes.find((v) => v.code.trim() === cleanTarget);
  if (exact) return exact;

  // Fallback for leading-zero mismatch (e.g. "0101" vs "101") only when unique
  const strippedTarget = cleanTarget.replace(/^0+(?=\d)/, '');
  const matches = examCodes.filter(
    (v) => v.code.trim().replace(/^0+(?=\d)/, '') === strippedTarget
  );
  return matches.length === 1 ? matches[0] : null;
}

/**
 * Generates deterministic shuffled answer key matching ShuffledExamExportModal's algorithm
 * so OMR grading stays synchronized with printed shuffled EduTest exams (codes 101, 102, 103, 104...).
 */
export function buildVariantKeyFromExam(
  exam: Exam,
  questions: Question[],
  code: string
): OMRKeyVariant {
  const { p1: sP1, p2: sP2, p3: sP3Short } = resolveOrderedExamQuestionsByCode(
    exam,
    questions,
    code
  );

  const part1Keys: Record<number, OMROptionLetter> = {};
  sP1.forEach((q, idx) => {
    const letter = resolveCanonicalOptionLetter(q.correctOption, q.options);
    if (letter) {
      part1Keys[idx + 1] = letter;
    }
  });

  const part2Keys: Record<number, Record<OMRSubKey, OMRTrueFalseValue>> = {};
  sP2.forEach((q, idx) => {
    const subs: Record<OMRSubKey, OMRTrueFalseValue> = { a: 'Đ', b: 'Đ', c: 'S', d: 'S' };
    (q.subQuestions || []).forEach((s) => {
      const k = s.key as OMRSubKey;
      if (k === 'a' || k === 'b' || k === 'c' || k === 'd') {
        subs[k] = s.correct ? 'Đ' : 'S';
      }
    });
    part2Keys[idx + 1] = subs;
  });

  const part3ShortKeys: Record<number, OMRShortAnswerKey> = {};
  sP3Short.forEach((q, idx) => {
    const acceptable = [...(q.acceptableAnswers || [])]
      .map((a) => String(a || '').trim())
      .filter(Boolean);
    if (acceptable.length === 0 && q.correctOption) acceptable.push(String(q.correctOption).trim());
    if (acceptable.length === 0 && q.sampleAnswer) acceptable.push(String(q.sampleAnswer).trim());
    part3ShortKeys[idx + 1] = {
      acceptableAnswers: acceptable,
      dataType: q.shortAnswerConfig?.dataType || 'decimal',
      scoringMode: q.shortAnswerConfig?.scoringMode || 'acceptable_list',
      maxChars: q.shortAnswerConfig?.maxChars || 4,
      tolerance: q.shortAnswerConfig?.tolerance,
      caseSensitive: q.shortAnswerConfig?.caseSensitive,
      points: q.points,
    };
  });

  return {
    code,
    part1Keys,
    part2Keys,
    part3ShortKeys,
  };
}

export function createDefaultOMRTemplate(
  linkedExam?: Exam | null,
  questions: Question[] = []
): OMRTemplateConfig {
  const now = new Date().toISOString();
  const schoolCfg = getCachedSchoolConfig();
  const defaultSchoolUpper = schoolCfg.schoolName.toUpperCase();

  if (linkedExam && questions.length > 0) {
    const p1Qs = questions.filter((q) => (q.type || 'multiple_choice') === 'multiple_choice');
    const p2Qs = questions.filter((q) => q.type === 'true_false');
    const p3ShortQs = questions.filter((q) => q.type === 'fill_blank');
    const p3Qs = questions.filter((q) => q.type === 'essay');

    const p1Points = p1Qs.reduce((acc, q) => acc + (q.points ?? getDefaultPointsForQuestionType('multiple_choice')), 0);
    const p2Points = p2Qs.reduce((acc, q) => acc + (q.points ?? getDefaultPointsForQuestionType('true_false')), 0);
    const p3ShortPoints = p3ShortQs.reduce((acc, q) => acc + (q.points ?? getDefaultPointsForQuestionType('fill_blank')), 0);
    const p3Points = p3Qs.reduce((acc, q) => acc + (q.points ?? getDefaultPointsForQuestionType('essay')), 0);

    const maxShortChars = p3ShortQs.reduce(
      (max, q) => Math.max(max, q.shortAnswerConfig?.maxChars || 4),
      4
    );

    const trimmedExamCode = (linkedExam.examCode || '').trim();
    const is3DigitExamCode = /^\d{3}$/.test(trimmedExamCode);
    const baseCodes = is3DigitExamCode
      ? [trimmedExamCode, '101', '102', '103', '104'].filter(
          (v, idx, arr) => arr.indexOf(v) === idx
        )
      : ['101', '102', '103', '104'];

    const examCodes = baseCodes.map((code) => buildVariantKeyFromExam(linkedExam, questions, code));

    return {
      id: `omr_tpl_${linkedExam.id}`,
      schemaVersion: 2,
      templatePresetId: 'edutest_primary_thcs',
      isOfficialReference: false,
      templateVersion: 'v1.0',
      coordinateVersion: 'edutest-v2',
      fontFamily: schoolCfg.defaultFontFamily,
      title: linkedExam.title,
      schoolName: defaultSchoolUpper,
      subjectName: linkedExam.subjectName || 'Môn học',
      grade: linkedExam.grade || '10',
      linkedExamId: linkedExam.id,
      sbdDigits: 4,
      examCodeDigits: 3,
      part1Count: Math.min(60, p1Qs.length),
      part1TotalScore: p1Qs.length > 0 ? Number(p1Points.toFixed(2)) : 0,
      part2Count: Math.min(8, p2Qs.length),
      part2TotalScore: p2Qs.length > 0 ? Number(p2Points.toFixed(2)) : 0,
      part2ScoringMode: 'equal',
      part3ShortCount: Math.min(8, p3ShortQs.length),
      part3ShortTotalScore: p3ShortQs.length > 0 ? Number(p3ShortPoints.toFixed(2)) : 0,
      includePart3Essay: p3Qs.length > 0,
      part3MaxScore: p3Qs.length > 0 ? Number(p3Points.toFixed(2)) : 0,
      sheetLayout: {
        paperSize: 'A4',
        style: 'minimal',
        density: 'compact',
        shortBoxChars: Math.max(4, Math.min(6, maxShortChars)),
        showEssaySection: p3Qs.length > 0,
        showScoreBox: false,
        showSignature: false,
        showBubbleGuide: false,
        fiducialInsetMm: 5.5,
      },
      examCodes,
      createdAt: now,
      updatedAt: now,
    };
  }

  // Fallback when linkedExam exists without preloaded questions
  if (linkedExam) {
    const count = Math.min(60, Math.max(0, linkedExam.questionCount || 20));
    const p1Fallback: Record<number, OMROptionLetter> = {};
    const code = linkedExam.examCode || '101';
    return {
      id: `omr_tpl_${linkedExam.id}`,
      schemaVersion: 2,
      templatePresetId: 'edutest_primary_thcs',
      isOfficialReference: false,
      templateVersion: 'v1.0',
      coordinateVersion: 'edutest-v2',
      fontFamily: schoolCfg.defaultFontFamily,
      title: linkedExam.title,
      schoolName: defaultSchoolUpper,
      subjectName: linkedExam.subjectName || 'Môn học',
      grade: linkedExam.grade || '10',
      linkedExamId: linkedExam.id,
      sbdDigits: 4,
      examCodeDigits: 3,
      part1Count: count,
      part1TotalScore: linkedExam.maxScore || 10,
      part2Count: 0,
      part2TotalScore: 0,
      part2ScoringMode: 'equal',
      part3ShortCount: 0,
      part3ShortTotalScore: 0,
      includePart3Essay: false,
      part3MaxScore: 0,
      sheetLayout: {
        paperSize: 'A4',
        style: 'minimal',
        density: 'compact',
        shortBoxChars: 4,
        showEssaySection: false,
        showScoreBox: false,
        showSignature: false,
        showBubbleGuide: false,
        fiducialInsetMm: 5.5,
      },
      examCodes: [{ code, part1Keys: p1Fallback, part2Keys: {}, part3ShortKeys: {} }],
      createdAt: now,
      updatedAt: now,
    };
  }

  // Default balanced 2025 VN exam sheet (12 MCQ + 4 T/F + 4 Short Answer, clean smart adaptive v2)
  const p1Default: Record<number, OMROptionLetter> = {};
  const letters: OMROptionLetter[] = ['A', 'B', 'C', 'D'];
  for (let i = 1; i <= 12; i++) {
    p1Default[i] = letters[(i - 1) % 4];
  }

  const p2Default: Record<number, Record<OMRSubKey, OMRTrueFalseValue>> = {
    1: { a: 'Đ', b: 'S', c: 'Đ', d: 'S' },
    2: { a: 'S', b: 'Đ', c: 'Đ', d: 'S' },
    3: { a: 'Đ', b: 'Đ', c: 'S', d: 'S' },
    4: { a: 'S', b: 'S', c: 'Đ', d: 'Đ' },
  };

  const p3ShortDefault: Record<number, OMRShortAnswerKey> = {
    1: { acceptableAnswers: ['12'], dataType: 'integer', scoringMode: 'acceptable_list', maxChars: 4 },
    2: { acceptableAnswers: ['-2.5', '-2,5'], dataType: 'negative', scoringMode: 'acceptable_list', maxChars: 4 },
    3: { acceptableAnswers: ['0.75', '0,75'], dataType: 'decimal', scoringMode: 'numeric_tolerance', tolerance: 0.01, maxChars: 4 },
    4: { acceptableAnswers: ['125'], dataType: 'integer', scoringMode: 'acceptable_list', maxChars: 4 },
  };

  return {
    id: `omr_tpl_${Date.now().toString(36)}`,
    schemaVersion: 2,
    templatePresetId: 'edutest_primary_thcs',
    isOfficialReference: false,
    templateVersion: 'v1.0',
    coordinateVersion: 'edutest-v2',
    fontFamily: schoolCfg.defaultFontFamily,
    title: 'Kiểm tra đánh giá định kỳ (OMR 2026)',
    schoolName: defaultSchoolUpper,
    subjectName: 'Toán học',
    grade: '9',
    sbdDigits: 4,
    examCodeDigits: 3,
    part1Count: 12,
    part1TotalScore: 3,
    part2Count: 4,
    part2TotalScore: 4,
    part2ScoringMode: 'equal',
    part3ShortCount: 4,
    part3ShortTotalScore: 3,
    includePart3Essay: false,
    part3MaxScore: 0,
    sheetLayout: {
      paperSize: 'A4',
      style: 'minimal',
      density: 'compact',
      shortBoxChars: 4,
      showEssaySection: false,
      showScoreBox: false,
      showSignature: false,
      showBubbleGuide: false,
      fiducialInsetMm: 5.5,
    },
    examCodes: [
      { code: '101', part1Keys: { ...p1Default }, part2Keys: { ...p2Default }, part3ShortKeys: { ...p3ShortDefault } },
      {
        code: '102',
        part1Keys: Object.fromEntries(
          Object.entries(p1Default).map(([k, v]) => [
            Number(k),
            letters[(letters.indexOf(v) + 1) % 4],
          ])
        ),
        part2Keys: {
          1: { a: 'S', b: 'Đ', c: 'S', d: 'Đ' },
          2: { a: 'Đ', b: 'S', c: 'Đ', d: 'S' },
          3: { a: 'S', b: 'S', c: 'Đ', d: 'Đ' },
          4: { a: 'Đ', b: 'Đ', c: 'S', d: 'S' },
        },
        part3ShortKeys: { ...p3ShortDefault },
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Ensures every examCode variant has entries for 1..part1Count, 1..part2Count, and 1..part3ShortCount
 * so UI Key Editor defaults and computeOMRScoreBreakdown stay synchronized.
 */
export function ensureVariantKeysCoverCounts(template: OMRTemplateConfig): OMRTemplateConfig {
  const shortCount = Math.max(0, template.part3ShortCount || 0);
  const nextCodes = template.examCodes.map((v) => {
    const p1 = { ...v.part1Keys };
    // Do NOT fabricate 'A' for missing Part I keys — leave them unset so grading reports no_key accurately
    const p2 = { ...v.part2Keys };
    for (let q = 1; q <= template.part2Count; q++) {
      if (!p2[q]) p2[q] = { a: 'Đ', b: 'Đ', c: 'S', d: 'S' };
    }
    const p3Short = { ...(v.part3ShortKeys || {}) };
    for (let q = 1; q <= shortCount; q++) {
      if (!p3Short[q]) {
        p3Short[q] = {
          acceptableAnswers: [],
          dataType: 'decimal',
          scoringMode: 'acceptable_list',
          maxChars: template.sheetLayout?.shortBoxChars || 4,
        };
      }
    }
    return { ...v, part1Keys: p1, part2Keys: p2, part3ShortKeys: p3Short };
  });
  return { ...template, examCodes: nextCodes };
}

/**
 * Pure grading calculator from confirmed Part I, Part II, Part III Short Answer, and Essay values.
 */
export function computeOMRScoreBreakdown(params: {
  template: OMRTemplateConfig;
  examCode: string;
  part1Answers: Record<number, OMROptionLetter | null>;
  part2Answers: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>>;
  part1States?: Record<number, { state: 'selected' | 'blank' | 'multiple' | 'ambiguous' }>;
  part2States?: Record<number, Record<OMRSubKey, { state: 'selected' | 'blank' | 'multiple' | 'ambiguous' }>>;
  part3ShortAnswers?: Record<number, string>;
  part3ShortReadings?: Record<number, OMRPart3ShortReading>;
  part3EssayScore: number;
}): {
  matchedVariant: OMRKeyVariant | null;
  part1Results: OMRPart1QuestionResult[];
  part2Results: OMRPart2QuestionResult[];
  part3ShortResults: OMRPart3ShortQuestionResult[];
  part1Score: number;
  part1Max: number;
  part2Score: number;
  part2Max: number;
  part3ShortScore: number;
  part3ShortMax: number;
  part3EssayScore: number;
  part3Max: number;
  totalScore: number;
  maxScore: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  multipleCount: number;
  ambiguousCount: number;
  needsReview: boolean;
} {
  const {
    template,
    examCode,
    part1Answers,
    part2Answers,
    part1States,
    part2States,
    part3ShortAnswers,
    part3ShortReadings,
  } = params;
  const matchedVariant = findMatchingExamCodeVariant(template.examCodes, examCode);

  const p1Max = template.part1Count > 0 ? template.part1TotalScore : 0;
  const p1PerQ = template.part1Count > 0 ? p1Max / template.part1Count : 0;

  let part1Score = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;
  let multipleCount = 0;
  let ambiguousCount = 0;
  let shortManualPending = 0;

  const part1Results: OMRPart1QuestionResult[] = [];
  for (let q = 1; q <= template.part1Count; q++) {
    const selected = resolveCanonicalOptionLetter(part1Answers[q]) ?? null;
    const rawState = part1States?.[q]?.state;
    const correctOption = resolveCanonicalOptionLetter(matchedVariant?.part1Keys?.[q]) ?? undefined;

    let status: OMRPart1QuestionResult['status'] = 'blank';
    let earned = 0;

    if (rawState === 'multiple' && selected === null) {
      status = 'multiple';
      multipleCount++;
    } else if (rawState === 'ambiguous') {
      status = 'ambiguous';
      ambiguousCount++;
    } else if (!selected) {
      status = 'blank';
      blankCount++;
    } else if (!correctOption) {
      status = 'no_key';
    } else if (selected === correctOption) {
      status = 'correct';
      earned = Number(p1PerQ.toFixed(4));
      part1Score += earned;
      correctCount++;
    } else {
      status = 'wrong';
      wrongCount++;
    }

    part1Results.push({
      questionNumber: q,
      reading: {
        state: rawState === 'ambiguous' ? 'ambiguous' : selected ? 'selected' : rawState || 'blank',
        value: selected,
        candidates: selected ? [selected] : [],
        confidence: rawState === 'ambiguous' ? 0.45 : selected ? 1 : 0,
        bubbles: [],
      },
      selectedOption: selected,
      correctOption,
      status,
      earnedPoints: Number(earned.toFixed(3)),
      maxPoints: Number(p1PerQ.toFixed(3)),
    });
  }

  const p2Max = template.part2Count > 0 ? template.part2TotalScore : 0;
  const p2PerQ = template.part2Count > 0 ? p2Max / template.part2Count : 0;
  let part2Score = 0;

  const subKeys: OMRSubKey[] = ['a', 'b', 'c', 'd'];
  const part2Results: OMRPart2QuestionResult[] = [];

  for (let q = 1; q <= template.part2Count; q++) {
    const qAns = part2Answers[q] || { a: null, b: null, c: null, d: null };
    const qKey = matchedVariant?.part2Keys?.[q];
    let matchedSubCount = 0;
    let hasAmbiguousOrMultiple = false;

    const items = {} as OMRPart2QuestionResult['items'];
    for (const sk of subKeys) {
      const selected = qAns[sk] ?? null;
      const rawState = part2States?.[q]?.[sk]?.state;
      const correctValue = qKey?.[sk];

      let status: OMRPart1QuestionResult['status'] = 'blank';
      if (rawState === 'multiple' && selected === null) {
        status = 'multiple';
        multipleCount++;
        hasAmbiguousOrMultiple = true;
      } else if (rawState === 'ambiguous') {
        status = 'ambiguous';
        ambiguousCount++;
        hasAmbiguousOrMultiple = true;
      } else if (!selected) {
        status = 'blank';
        blankCount++;
      } else if (!correctValue) {
        status = 'no_key';
      } else if (selected === correctValue) {
        status = 'correct';
        matchedSubCount++;
      } else {
        status = 'wrong';
      }

      items[sk] = {
        subKey: sk,
        reading: {
          state: rawState === 'ambiguous' ? 'ambiguous' : selected ? 'selected' : rawState || 'blank',
          value: selected,
          candidates: selected ? [selected] : [],
          confidence: rawState === 'ambiguous' ? 0.45 : selected ? 1 : 0,
          bubbles: [],
        },
        selectedValue: selected,
        correctValue,
        status,
      };
    }

    const ratio = getTrueFalseRatio(matchedSubCount, template.part2ScoringMode);
    const earnedQ = Number((p2PerQ * ratio).toFixed(4));
    part2Score += earnedQ;

    if (qKey) {
      if (matchedSubCount === 4) correctCount++;
      else if (matchedSubCount === 0 && Object.values(qAns).every((v) => !v)) {
        // untouched
      } else {
        wrongCount++;
      }
    }

    part2Results.push({
      questionNumber: q,
      items,
      matchedSubCount,
      earnedPoints: Number(earnedQ.toFixed(3)),
      maxPoints: Number(p2PerQ.toFixed(3)),
      hasAmbiguousOrMultiple,
    });
  }

  // ==================== PART III: SHORT ANSWER GRADING ====================
  const p3ShortCount = Math.max(0, Math.min(8, template.part3ShortCount || 0));
  const p3ShortMax = p3ShortCount > 0 ? Math.max(0, template.part3ShortTotalScore || 0) : 0;
  const p3ShortDefaultPerQ = p3ShortCount > 0 ? p3ShortMax / p3ShortCount : 0;
  let part3ShortScore = 0;
  const part3ShortResults: OMRPart3ShortQuestionResult[] = [];

  // Use explicit per-question points if all questions define them and sum matches p3ShortMax
  let useCustomShortPts = false;
  if (p3ShortCount > 0 && matchedVariant?.part3ShortKeys) {
    let customSum = 0;
    let allSet = true;
    for (let q = 1; q <= p3ShortCount; q++) {
      const pts = matchedVariant.part3ShortKeys[q]?.points;
      if (typeof pts === 'number' && pts > 0) customSum += pts;
      else allSet = false;
    }
    if (allSet && Math.abs(customSum - p3ShortMax) <= 0.05) {
      useCustomShortPts = true;
    }
  }

  for (let q = 1; q <= p3ShortCount; q++) {
    const rawReading = part3ShortReadings?.[q];
    const hasTeacherEdit = part3ShortAnswers && part3ShortAnswers[q] !== undefined;
    const entered = String(
      hasTeacherEdit ? part3ShortAnswers![q] : rawReading?.recognizedText ?? ''
    ).trim();
    const editChangedFromRecognition =
      hasTeacherEdit && entered !== String(rawReading?.recognizedText ?? '').trim();

    const key = matchedVariant?.part3ShortKeys?.[q];
    const maxQ = useCustomShortPts ? Number(key?.points || p3ShortDefaultPerQ) : p3ShortDefaultPerQ;
    const acceptable = (key?.acceptableAnswers || []).filter(Boolean);

    const readingObj: OMRPart3ShortReading = rawReading || {
      questionNumber: q,
      columns: [],
      recognizedText: entered,
      rawChars: entered ? entered.split('') : [],
      state: entered ? 'selected' : 'blank',
      confidence: entered ? 1 : 0,
      needsManualReview: false,
    };

    let status: OMRPart3ShortQuestionResult['status'] = 'blank';
    let earned = 0;

    if (!editChangedFromRecognition && rawReading?.state === 'multiple') {
      status = 'multiple';
      multipleCount++;
    } else if (!editChangedFromRecognition && rawReading?.state === 'ambiguous') {
      status = 'ambiguous';
      ambiguousCount++;
    } else if (!entered) {
      status = 'blank';
      blankCount++;
    } else if (!key || (acceptable.length === 0 && key.scoringMode !== 'manual')) {
      status = 'no_key';
    } else {
      const evalRes = evaluateShortAnswer(entered, {
        acceptableAnswers: acceptable,
        shortAnswerConfig: {
          dataType: key.dataType,
          scoringMode: key.scoringMode,
          maxChars: key.maxChars,
          tolerance: key.tolerance,
          caseSensitive: key.caseSensitive,
        },
      });
      if (evalRes.needsManualReview) {
        status = 'manual_pending';
        shortManualPending++;
      } else if (evalRes.isCorrect) {
        status = 'correct';
        earned = Number(maxQ.toFixed(4));
        part3ShortScore += earned;
        correctCount++;
      } else {
        status = 'wrong';
        wrongCount++;
      }
    }

    part3ShortResults.push({
      questionNumber: q,
      reading: readingObj,
      enteredAnswer: entered,
      acceptableAnswers: acceptable,
      dataType: key?.dataType,
      scoringMode: key?.scoringMode,
      status,
      earnedPoints: Number(earned.toFixed(3)),
      maxPoints: Number(maxQ.toFixed(3)),
    });
  }

  const p3Max = template.includePart3Essay ? Math.max(0, template.part3MaxScore || 0) : 0;
  const p3Score = template.includePart3Essay
    ? Math.max(0, Math.min(p3Max, Number(params.part3EssayScore || 0)))
    : 0;

  const finalP1 = Number(part1Score.toFixed(2));
  const finalP2 = Number(part2Score.toFixed(2));
  const finalP3Short = Number(part3ShortScore.toFixed(2));
  const finalP3 = Number(p3Score.toFixed(2));
  const totalScore = Number((finalP1 + finalP2 + finalP3Short + finalP3).toFixed(2));
  const maxScore = Number((p1Max + p2Max + p3ShortMax + p3Max).toFixed(2));

  return {
    matchedVariant,
    part1Results,
    part2Results,
    part3ShortResults,
    part1Score: finalP1,
    part1Max: Number(p1Max.toFixed(2)),
    part2Score: finalP2,
    part2Max: Number(p2Max.toFixed(2)),
    part3ShortScore: finalP3Short,
    part3ShortMax: Number(p3ShortMax.toFixed(2)),
    part3EssayScore: finalP3,
    part3Max: Number(p3Max.toFixed(2)),
    totalScore,
    maxScore,
    correctCount,
    wrongCount,
    blankCount,
    multipleCount,
    ambiguousCount,
    needsReview:
      ambiguousCount > 0 || multipleCount > 0 || shortManualPending > 0 || !matchedVariant,
  };
}

export function getTrueFalseRatio(
  matchedSubCount: number,
  mode: OMRPart2ScoringMode
): number {
  if (mode === 'moet_2025') {
    if (matchedSubCount >= 4) return 1.0;
    if (matchedSubCount === 3) return 0.5;
    if (matchedSubCount === 2) return 0.25;
    if (matchedSubCount === 1) return 0.1;
    return 0;
  }
  if (matchedSubCount >= 4) return 1.0;
  if (matchedSubCount === 3) return 0.75;
  if (matchedSubCount === 2) return 0.5;
  if (matchedSubCount === 1) return 0.25;
  return 0;
}

export interface Part1ColumnGroup {
  colIndex: number;
  startQ: number;
  endQ: number;
  questionNumbers: number[];
}

export interface Part1ColumnLayout {
  numCols: number;
  rowsPerCol: number;
  activeCols: number;
  columns: Part1ColumnGroup[];
}

/**
 * Single Source of Truth: tính chính xác cách chia cột & số câu mỗi cột của Phần I
 * khớp 100% với phiếu A4/A5 đã in (ví dụ: 12 câu, 4 cột -> C1–3 | C4–6 | C7–9 | C10–12).
 */
export function getPart1ColumnLayout(
  template: Pick<OMRTemplateConfig, 'part1Count' | 'sheetLayout' | 'coordinateVersion'>
): Part1ColumnLayout {
  const p1Count = Math.max(0, template.part1Count || 0);
  if (p1Count === 0) {
    return { numCols: 0, rowsPerCol: 0, activeCols: 0, columns: [] };
  }

  const layout = template.sheetLayout || {};
  const useAdaptiveV2 = Number(template.coordinateVersion ?? 2) >= 2;
  const requestedCols = layout.part1Cols;

  const numCols =
    p1Count > 40 || requestedCols === 5
      ? 5
      : requestedCols === 2 && p1Count <= 30 && useAdaptiveV2
      ? 2
      : 4;

  const rowsPerCol =
    numCols === 5
      ? Math.max(8, Math.ceil(p1Count / 5))
      : numCols === 2
      ? Math.ceil(p1Count / 2)
      : p1Count >= 12
      ? Math.ceil(p1Count / 4)
      : p1Count <= 8
      ? 4
      : 3;

  const activeCols = Math.min(numCols, Math.ceil(p1Count / rowsPerCol));
  const columns: Part1ColumnGroup[] = [];
  for (let c = 0; c < activeCols; c++) {
    const startQ = c * rowsPerCol + 1;
    const endQ = Math.min(p1Count, startQ + rowsPerCol - 1);
    const questionNumbers: number[] = [];
    for (let q = startQ; q <= endQ; q++) questionNumbers.push(q);
    columns.push({ colIndex: c, startQ, endQ, questionNumbers });
  }

  return { numCols, rowsPerCol, activeCols, columns };
}

/**
 * Tính nhanh tổng điểm Trắc nghiệm (Phần I + Phần II + Trả lời ngắn) tách riêng với Tự luận
 * để hiển thị ngay ở đầu phiếu chấm mà không cần đợi giáo viên nhập điểm tự luận.
 */
export function getObjectiveScoreSummary(
  breakdown: Pick<
    ReturnType<typeof computeOMRScoreBreakdown>,
    'part1Score' | 'part1Max' | 'part2Score' | 'part2Max' | 'part3ShortScore' | 'part3ShortMax' | 'part3EssayScore' | 'part3Max' | 'totalScore' | 'maxScore'
  >
) {
  const objectiveScore = Number(
    (breakdown.part1Score + breakdown.part2Score + breakdown.part3ShortScore).toFixed(2)
  );
  const objectiveMax = Number(
    (breakdown.part1Max + breakdown.part2Max + breakdown.part3ShortMax).toFixed(2)
  );
  return {
    objectiveScore,
    objectiveMax,
    essayScore: Number((breakdown.part3EssayScore || 0).toFixed(2)),
    essayMax: Number((breakdown.part3Max || 0).toFixed(2)),
    totalScore: Number((breakdown.totalScore || 0).toFixed(2)),
    maxScore: Number((breakdown.maxScore || 0).toFixed(2)),
  };
}

