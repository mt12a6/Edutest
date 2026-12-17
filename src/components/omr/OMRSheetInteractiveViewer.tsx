import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  X,
  ScanLine,
  Image as ImageIcon,
  Layers,
} from 'lucide-react';
import {
  OMRScanAnalysis,
  OMRSubKey,
} from '../../types/omr';
import {
  computeOMRScoreBreakdown,
  OMR_CANVAS_H,
  OMR_CANVAS_W,
  OMRSheetGeometry,
} from '../../utils/omrSheetSpec';
import { computeHomography } from '../../utils/omrVisionEngine';
import {
  classifySpecialRecognitionCase,
  getPart1RawReading,
  getPart2SubRawReading,
  getPart3ShortRawReading,
  getVerificationKeyPart1,
  getVerificationKeyPart2,
  mapGradeStatusToSemantic,
  OMR_COLOR_TOKENS,
  OMRSelectionTarget,
  OMRVerificationMap,
  serializeOMRTarget,
} from '../../utils/omrGradingUIUtils';

export type OMRZoomLevel = 100 | 150 | 200 | 260;

interface OMRSheetInteractiveViewerProps {
  analysis: OMRScanAnalysis | null;
  geometry: OMRSheetGeometry;
  capturedImage: { dataUrl: string; width: number; height: number } | null;
  breakdown: ReturnType<typeof computeOMRScoreBreakdown>;
  verificationMap: OMRVerificationMap;
  selectedTarget: OMRSelectionTarget | null;
  onSelectTarget: (target: OMRSelectionTarget) => void;
  previewMode: 'overlay' | 'warped' | 'original';
  onChangePreviewMode: (mode: 'overlay' | 'warped' | 'original') => void;
  showRecognitionRegions: boolean;
  onToggleRecognitionRegions: () => void;
  onResetScan?: () => void;
  zoomLevel: OMRZoomLevel;
  onChangeZoom: (z: OMRZoomLevel) => void;
  scrollTriggerSeq?: number;
}

const ZOOM_STEPS: OMRZoomLevel[] = [100, 150, 200, 260];

const ZOOM_WIDTH_CLASS: Record<OMRZoomLevel, string> = {
  100: 'w-full',
  150: 'w-[150%]',
  200: 'w-[200%]',
  260: 'w-[260%]',
};

export const OMRSheetInteractiveViewer: React.FC<OMRSheetInteractiveViewerProps> = ({
  analysis,
  geometry,
  capturedImage,
  breakdown,
  verificationMap,
  selectedTarget,
  onSelectTarget,
  previewMode,
  onChangePreviewMode,
  showRecognitionRegions,
  onToggleRecognitionRegions,
  onResetScan,
  zoomLevel,
  onChangeZoom,
  scrollTriggerSeq = 0,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const innerCanvasWrapRef = useRef<HTMLDivElement | null>(null);
  const [fullScreenOriginalOpen, setFullScreenOriginalOpen] = useState(false);

  // Use clean rectified preview if available for non-original view; fall back to warped or captured image
  const hasRectifiedImage = Boolean(analysis?.cleanWarpedDataUrl || analysis?.warpedPreviewDataUrl);
  const showingOriginalImage = previewMode === 'original' || !hasRectifiedImage;

  const activeImageSrc = useMemo(() => {
    if (showingOriginalImage) {
      return capturedImage?.dataUrl || '';
    }
    // Prefer un-annotated clean rectified image so our dynamic SVG overlay accurately reflects key + edits
    return (
      analysis?.cleanWarpedDataUrl ||
      analysis?.warpedPreviewDataUrl ||
      capturedImage?.dataUrl ||
      ''
    );
  }, [showingOriginalImage, analysis, capturedImage]);

  const viewDims = useMemo(() => {
    if (!showingOriginalImage && hasRectifiedImage) {
      return { w: OMR_CANVAS_W, h: OMR_CANVAS_H };
    }
    return {
      w: analysis?.imageWidth || capturedImage?.width || OMR_CANVAS_W,
      h: analysis?.imageHeight || capturedImage?.height || OMR_CANVAS_H,
    };
  }, [showingOriginalImage, hasRectifiedImage, analysis, capturedImage]);

  // Coordinate projector: identity on canonical rectified view, perspective Homography on original photo
  const projector = useMemo(() => {
    if (!showingOriginalImage && hasRectifiedImage) {
      return {
        canProject: true,
        scaleR: 1,
        project: (u: number, v: number) => ({ x: u, y: v }),
      };
    }

    if (analysis?.detected && analysis.quadCorners && analysis.quadCorners.length === 4) {
      const canonicalSrc = [
        geometry.fiducials.tl,
        geometry.fiducials.tr,
        geometry.fiducials.br,
        geometry.fiducials.bl,
      ];
      const H = computeHomography(canonicalSrc, analysis.quadCorners);
      if (H) {
        const dx = analysis.quadCorners[1].x - analysis.quadCorners[0].x;
        const dy = analysis.quadCorners[1].y - analysis.quadCorners[0].y;
        const topEdge = Math.hypot(dx, dy);
        const canonSpan = Math.max(1, geometry.fiducials.tr.x - geometry.fiducials.tl.x);
        const scaleR = topEdge / canonSpan;
        return {
          canProject: true,
          scaleR,
          project: (u: number, v: number) => {
            const d = H[6] * u + H[7] * v + H[8];
            if (Math.abs(d) < 1e-6) return { x: u, y: v };
            return {
              x: (H[0] * u + H[1] * v + H[2]) / d,
              y: (H[3] * u + H[4] * v + H[5]) / d,
            };
          },
        };
      }
    }

    return {
      canProject: false,
      scaleR: 1,
      project: (u: number, v: number) => ({ x: u, y: v }),
    };
  }, [showingOriginalImage, hasRectifiedImage, analysis, geometry]);

  // Locate canonical coordinates for selectedTarget so clicking on the right panel zooms & scrolls left sheet
  const getTargetCanonicalCenter = (target: OMRSelectionTarget | null): { x: number; y: number } | null => {
    if (!target) return null;
    if (target.section === 'part1') {
      const row = geometry.part1Section.rows.find((r) => r.questionNumber === target.questionNumber);
      if (!row || row.bubbles.length === 0) return null;
      const midX = (row.labelX + row.bubbles[row.bubbles.length - 1].cx) / 2;
      return { x: midX, y: row.cy };
    }
    if (target.section === 'part2') {
      const blk = geometry.part2Section.blocks.find((b) => b.questionNumber === target.questionNumber);
      if (!blk) return null;
      if (target.subKey) {
        const sr = blk.rows.find((r) => r.subKey === target.subKey);
        if (sr && sr.bubbles.length > 0) {
          return { x: blk.boxX + blk.boxW / 2, y: sr.cy };
        }
      }
      return { x: blk.boxX + blk.boxW / 2, y: blk.boxY + blk.boxH / 2 };
    }
    const blk = geometry.part3ShortSection.blocks.find((b) => b.questionNumber === target.questionNumber);
    if (!blk) return null;
    return { x: blk.boxX + blk.boxW / 2, y: blk.boxY + blk.boxH / 2 };
  };

  useEffect(() => {
    if (!selectedTarget || !projector.canProject) return;
    const canon = getTargetCanonicalCenter(selectedTarget);
    if (!canon) return;
    const pt = projector.project(canon.x, canon.y);

    const frameId = requestAnimationFrame(() => {
      const scroller = scrollContainerRef.current;
      const wrap = innerCanvasWrapRef.current;
      if (!scroller || !wrap) return;
      const targetLeft = (pt.x / viewDims.w) * wrap.clientWidth - scroller.clientWidth / 2;
      const targetTop = (pt.y / viewDims.h) * wrap.clientHeight - scroller.clientHeight / 2;
      scroller.scrollTo({
        left: Math.max(0, targetLeft),
        top: Math.max(0, targetTop),
        behavior: 'smooth',
      });
    });

    return () => cancelAnimationFrame(frameId);
  }, [selectedTarget, scrollTriggerSeq, zoomLevel, projector, viewDims.w, viewDims.h]);

  // Build quick lookup maps for Part I, Part II, Part III Short results
  const p1ResultMap = useMemo(() => {
    const m = new Map<number, (typeof breakdown.part1Results)[number]>();
    breakdown.part1Results.forEach((r) => m.set(r.questionNumber, r));
    return m;
  }, [breakdown.part1Results]);

  const p2ResultMap = useMemo(() => {
    const m = new Map<number, (typeof breakdown.part2Results)[number]>();
    breakdown.part2Results.forEach((r) => m.set(r.questionNumber, r));
    return m;
  }, [breakdown.part2Results]);

  const p3ShortResultMap = useMemo(() => {
    const m = new Map<number, (typeof breakdown.part3ShortResults)[number]>();
    breakdown.part3ShortResults.forEach((r) => m.set(r.questionNumber, r));
    return m;
  }, [breakdown.part3ShortResults]);

  // Selected Question Mini Inspector Info Banner inside Left Sheet Header
  const selectedCallout = useMemo(() => {
    if (!selectedTarget) return null;
    if (selectedTarget.section === 'part1') {
      const res = p1ResultMap.get(selectedTarget.questionNumber);
      if (!res) return null;
      const raw = getPart1RawReading(analysis, res);
      const vEntry = verificationMap[getVerificationKeyPart1(res.questionNumber)];
      const diag = classifySpecialRecognitionCase({
        reading: raw,
        gradeStatus: res.status,
        quality: analysis?.quality,
        verificationEntry: vEntry,
      });
      return {
        title: `Phần I · Câu ${res.questionNumber}`,
        studentAns: res.selectedOption || (raw.candidates.length > 0 ? `Nghi ngờ: ${raw.candidates.join('/')}` : 'Trống'),
        correctAns: res.correctOption || 'Chưa có ĐA',
        semantic: diag.semantic,
        statusLabel: diag.caseLabel,
        confidence: diag.confidencePercent,
        verifiedSource: vEntry?.source,
      };
    }
    if (selectedTarget.section === 'part2') {
      const blk = p2ResultMap.get(selectedTarget.questionNumber);
      if (!blk) return null;
      const sk: OMRSubKey = selectedTarget.subKey || 'a';
      const sub = blk.items[sk];
      const raw = getPart2SubRawReading(analysis, blk, sk);
      const vEntry = verificationMap[getVerificationKeyPart2(blk.questionNumber, sk)];
      const diag = classifySpecialRecognitionCase({
        reading: raw,
        gradeStatus: sub.status,
        quality: analysis?.quality,
        verificationEntry: vEntry,
      });
      return {
        title: `Phần II · Câu ${blk.questionNumber} ý ${sk}`,
        studentAns: sub.selectedValue || (raw.candidates.length > 0 ? `Nghi ngờ: ${raw.candidates.join('/')}` : 'Trống'),
        correctAns: sub.correctValue || 'Chưa có ĐA',
        semantic: diag.semantic,
        statusLabel: diag.caseLabel,
        confidence: diag.confidencePercent,
        verifiedSource: vEntry?.source,
      };
    }
    const sr = p3ShortResultMap.get(selectedTarget.questionNumber);
    if (!sr) return null;
    const raw = getPart3ShortRawReading(analysis, sr);
    const sem = mapGradeStatusToSemantic(sr.status);
    return {
      title: `Phần III · Câu ${sr.questionNumber}`,
      studentAns: sr.enteredAnswer || 'Trống',
      correctAns: sr.acceptableAnswers[0] || 'Chấm tay',
      semantic: sem,
      statusLabel: OMR_COLOR_TOKENS[sem].label,
      confidence: Math.round((raw.confidence || 0) * 100),
      verifiedSource: undefined,
    };
  }, [selectedTarget, p1ResultMap, p2ResultMap, p3ShortResultMap, analysis, verificationMap]);

  const handleStepZoom = (dir: -1 | 1) => {
    const idx = ZOOM_STEPS.indexOf(zoomLevel);
    const nextIdx = Math.max(0, Math.min(ZOOM_STEPS.length - 1, idx + dir));
    onChangeZoom(ZOOM_STEPS[nextIdx]);
  };

  const selectedSerialized = serializeOMRTarget(selectedTarget);

  return (
    <div className="space-y-2.5">
      {/* Unified Control Bar (Preserving Rescan, Recognition Regions, Hide Warped / Original, Zoom) */}
      <div className="bg-slate-900 text-white rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-2 border border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5">
          {onResetScan && (
            <button
              type="button"
              onClick={onResetScan}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs border border-slate-700 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
              <span>Quét lại</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleRecognitionRegions}
            className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 border transition-colors ${
              showRecognitionRegions
                ? 'bg-emerald-600 border-emerald-500 text-white'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
            }`}
            title="Bật/tắt khung & màu nhận diện trên ảnh phiếu"
          >
            {showRecognitionRegions ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>Vùng nhận diện</span>
          </button>

          {hasRectifiedImage && (
            <button
              type="button"
              onClick={() =>
                onChangePreviewMode(showingOriginalImage ? 'overlay' : 'original')
              }
              className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 border transition-colors ${
                showingOriginalImage
                  ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                  : 'bg-blue-600 border-blue-500 text-white'
              }`}
              title="Bật hoặc ẩn ảnh đã căn phẳng chuẩn A4"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{showingOriginalImage ? 'Hiện ảnh phẳng' : 'Ẩn ảnh phẳng'}</span>
            </button>
          )}

          {capturedImage?.dataUrl && (
            <button
              type="button"
              onClick={() => onChangePreviewMode('original')}
              className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 border transition-colors ${
                previewMode === 'original'
                  ? 'bg-white text-slate-900 border-white'
                  : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Xem ảnh gốc</span>
            </button>
          )}
        </div>

        {/* Zoom Controls + Fullscreen Original */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={zoomLevel <= ZOOM_STEPS[0]}
            onClick={() => handleStepZoom(-1)}
            className="min-h-[34px] min-w-[34px] p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white cursor-pointer flex items-center justify-center"
            title="Thu nhỏ"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeZoom(100)}
            className="min-h-[34px] px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold tabular-nums cursor-pointer"
            title="Đặt lại mức thu phóng 100%"
          >
            {zoomLevel}%
          </button>
          <button
            type="button"
            disabled={zoomLevel >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
            onClick={() => handleStepZoom(1)}
            className="min-h-[34px] min-w-[34px] p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white cursor-pointer flex items-center justify-center"
            title="Phóng to"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          {capturedImage?.dataUrl && (
            <button
              type="button"
              onClick={() => setFullScreenOriginalOpen(true)}
              className="min-h-[34px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer ml-0.5"
              title="Mở ảnh gốc kích thước lớn để đối chiếu"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Ảnh lớn</span>
            </button>
          )}
        </div>
      </div>

      {/* Selected Question Quick Focus Bar on Left Sheet */}
      {selectedCallout && (
        <div
          className={`px-3 py-2 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
            OMR_COLOR_TOKENS[selectedCallout.semantic].cardClass
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <ScanLine className="w-3.5 h-3.5 shrink-0" />
            <span className="font-extrabold">{selectedCallout.title}</span>
            <span aria-hidden="true">·</span>
            <span>
              HS tô: <strong className="font-mono">{selectedCallout.studentAns}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-blue-700 font-bold">
              ĐA chuẩn: <strong className="font-mono">{selectedCallout.correctAns}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-semibold">
            <span>{selectedCallout.statusLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Tin cậy {selectedCallout.confidence}%</span>
          </div>
        </div>
      )}

      {/* Scrollable + Zoomable Sheet Viewport with Pixel-Aligned Interactive 5-Color SVG Overlay */}
      <div
        ref={scrollContainerRef}
        className="relative rounded-2xl overflow-auto bg-slate-950 border border-slate-800 max-h-[620px] min-h-[340px] w-full shadow-lg"
      >
        {activeImageSrc ? (
          <div ref={innerCanvasWrapRef} className={`relative mx-auto ${ZOOM_WIDTH_CLASS[zoomLevel]}`}>
            <img
              src={activeImageSrc}
              alt="Ảnh phiếu trả lời trắc nghiệm OMR"
              className="block w-full h-auto select-none"
              draggable={false}
            />

            {/* Synchronized Non-Obscuring Interactive SVG Overlay */}
            {showRecognitionRegions && projector.canProject && (
              <svg
                viewBox={`0 0 ${viewDims.w} ${viewDims.h}`}
                preserveAspectRatio="none"
                className="absolute inset-0 w-full h-full"
              >
                {/* SBD & Exam Code lightweight border rings */}
                {geometry.sbdSection.columns.map((col, idx) => {
                  const r = analysis?.sbdDigits?.[idx];
                  if (!r) return null;
                  if (r.state === 'selected' && r.value) {
                    const b = col.bubbles.find((bb) => bb.label === r.value);
                    if (!b) return null;
                    const p = projector.project(b.cx, b.cy);
                    return (
                      <circle
                        key={`sbd-${idx}`}
                        cx={p.x}
                        cy={p.y}
                        r={Math.max(4, (b.r + 1.5) * projector.scaleR)}
                        fill="none"
                        stroke="#2563eb"
                        strokeWidth={Math.max(1.6, 2.2 * projector.scaleR)}
                      />
                    );
                  }
                  if (r.state === 'multiple' || r.state === 'ambiguous') {
                    return r.candidates.map((c) => {
                      const b = col.bubbles.find((bb) => bb.label === c);
                      if (!b) return null;
                      const p = projector.project(b.cx, b.cy);
                      return (
                        <circle
                          key={`sbd-warn-${idx}-${c}`}
                          cx={p.x}
                          cy={p.y}
                          r={Math.max(4, (b.r + 2) * projector.scaleR)}
                          fill="none"
                          stroke="#eab308"
                          strokeWidth={Math.max(1.8, 2.4 * projector.scaleR)}
                        />
                      );
                    });
                  }
                  return null;
                })}

                {geometry.examCodeSection.columns.map((col, idx) => {
                  const r = analysis?.examCodeDigits?.[idx];
                  if (!r) return null;
                  if (r.state === 'selected' && r.value) {
                    const b = col.bubbles.find((bb) => bb.label === r.value);
                    if (!b) return null;
                    const p = projector.project(b.cx, b.cy);
                    return (
                      <circle
                        key={`code-${idx}`}
                        cx={p.x}
                        cy={p.y}
                        r={Math.max(4, (b.r + 1.5) * projector.scaleR)}
                        fill="none"
                        stroke="#2563eb"
                        strokeWidth={Math.max(1.6, 2.2 * projector.scaleR)}
                      />
                    );
                  }
                  if (r.state === 'multiple' || r.state === 'ambiguous') {
                    return r.candidates.map((c) => {
                      const b = col.bubbles.find((bb) => bb.label === c);
                      if (!b) return null;
                      const p = projector.project(b.cx, b.cy);
                      return (
                        <circle
                          key={`code-warn-${idx}-${c}`}
                          cx={p.x}
                          cy={p.y}
                          r={Math.max(4, (b.r + 2) * projector.scaleR)}
                          fill="none"
                          stroke="#eab308"
                          strokeWidth={Math.max(1.8, 2.4 * projector.scaleR)}
                        />
                      );
                    });
                  }
                  return null;
                })}

                {/* PART I: Multiple Choice Rows (Crisp hollow rings — NEVER fills whole row!) */}
                {geometry.part1Section.rows.map((row) => {
                  const res = p1ResultMap.get(row.questionNumber);
                  if (!res) return null;
                  const raw = getPart1RawReading(analysis, res);
                  const semantic = mapGradeStatusToSemantic(res.status);
                  const isFocused = selectedSerialized === `p1:${row.questionNumber}`;
                  const vEntry = verificationMap[getVerificationKeyPart1(row.questionNumber)];

                  const firstB = row.bubbles[0];
                  const lastB = row.bubbles[row.bubbles.length - 1];
                  if (!firstB || !lastB) return null;

                  const isVerticalCol =
                    Math.abs(lastB.cy - firstB.cy) > Math.abs(lastB.cx - firstB.cx);
                  const minX = isVerticalCol
                    ? Math.min(...row.bubbles.map((b) => b.cx - b.r)) - 4
                    : row.labelX - 18;
                  const maxX =
                    Math.max(...row.bubbles.map((b) => b.cx + b.r)) + (isVerticalCol ? 4 : 7);
                  const minY = Math.min(...row.bubbles.map((b) => b.cy - b.r)) - 4;
                  const maxY = Math.max(...row.bubbles.map((b) => b.cy + b.r)) + 4;
                  const hitTL = projector.project(minX, minY);
                  const hitBR = projector.project(maxX, maxY);
                  const labelPt = isVerticalCol
                    ? projector.project(firstB.cx, firstB.cy - firstB.r - 5)
                    : projector.project(row.labelX - 10, row.cy);

                  const correctKeyOpt = res.correctOption;
                  const studentSelected = res.selectedOption;

                  return (
                    <g
                      key={`svg-p1-${row.questionNumber}`}
                      onClick={() =>
                        onSelectTarget({ section: 'part1', questionNumber: row.questionNumber })
                      }
                      className="cursor-pointer"
                    >
                      {/* Focused selection outline (stroke only, never obscures original pixels) */}
                      {isFocused && (
                        <rect
                          x={Math.min(hitTL.x, hitBR.x)}
                          y={Math.min(hitTL.y, hitBR.y)}
                          width={Math.abs(hitBR.x - hitTL.x)}
                          height={Math.abs(hitBR.y - hitTL.y)}
                          rx={4 * projector.scaleR}
                          fill="none"
                          stroke="#2563eb"
                          strokeWidth={Math.max(2, 2.5 * projector.scaleR)}
                          strokeDasharray={`${4 * projector.scaleR} ${2.5 * projector.scaleR}`}
                        />
                      )}

                      {/* Status micro-dot at question label margin */}
                      <circle
                        cx={labelPt.x}
                        cy={labelPt.y}
                        r={Math.max(2.6, 3.2 * projector.scaleR)}
                        fill={OMR_COLOR_TOKENS[semantic].badgeBgHex}
                      />

                      {/* Teacher verified small white-ring halo around margin dot */}
                      {vEntry && (
                        <circle
                          cx={labelPt.x}
                          cy={labelPt.y}
                          r={Math.max(4.2, 5 * projector.scaleR)}
                          fill="none"
                          stroke="#0f172a"
                          strokeWidth={Math.max(1, 1.3 * projector.scaleR)}
                        />
                      )}

                      {/* Bubble Rings strictly respecting 5-Color Convention */}
                      {row.bubbles.map((b) => {
                        const pt = projector.project(b.cx, b.cy);
                        const rad = Math.max(4.5, (b.r + 2) * projector.scaleR);
                        const isStudentChoice = studentSelected === b.label;
                        const isCorrectKey = correctKeyOpt === b.label;
                        const isCandidate =
                          semantic === 'needs_review' && raw.candidates.includes(b.label);
                        const isIndeterminateNeedsReview =
                          semantic === 'needs_review' && raw.candidates.length === 0;

                        return (
                          <React.Fragment key={`svg-p1-${row.questionNumber}-${b.label}`}>
                            {/* 1. Standard Answer Key Marker (BLUE) shown whenever wrong, blank, or needs_review */}
                            {isCorrectKey && semantic !== 'correct' && (
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r={rad + 2.5 * projector.scaleR}
                                fill="none"
                                stroke={OMR_COLOR_TOKENS.correct_key.strokeHex}
                                strokeWidth={Math.max(2, 2.5 * projector.scaleR)}
                                strokeDasharray={
                                  semantic === 'needs_review'
                                    ? `${3.5 * projector.scaleR} ${2 * projector.scaleR}`
                                    : undefined
                                }
                              />
                            )}

                            {/* 2. Student Selected Correct Answer (GREEN) */}
                            {isStudentChoice && semantic === 'correct' && (
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r={rad}
                                fill="none"
                                stroke={OMR_COLOR_TOKENS.correct.strokeHex}
                                strokeWidth={Math.max(2.4, 3 * projector.scaleR)}
                              />
                            )}

                            {/* 3. Student Selected Wrong Answer (RED) */}
                            {isStudentChoice && semantic === 'wrong' && (
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r={rad}
                                fill="none"
                                stroke={OMR_COLOR_TOKENS.wrong.strokeHex}
                                strokeWidth={Math.max(2.4, 3 * projector.scaleR)}
                              />
                            )}

                            {/* 4. Needs Review / Candidate / Indeterminate (YELLOW) */}
                            {(isCandidate || isIndeterminateNeedsReview) && (
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r={rad}
                                fill="none"
                                stroke={OMR_COLOR_TOKENS.needs_review.strokeHex}
                                strokeWidth={Math.max(2.2, 2.8 * projector.scaleR)}
                                strokeDasharray={
                                  isIndeterminateNeedsReview
                                    ? `${2.5 * projector.scaleR} ${2 * projector.scaleR}`
                                    : undefined
                                }
                              />
                            )}
                          </React.Fragment>
                        );
                      })}

                      {/* Transparent clickable row target */}
                      <rect
                        x={Math.min(hitTL.x, hitBR.x)}
                        y={Math.min(hitTL.y, hitBR.y)}
                        width={Math.abs(hitBR.x - hitTL.x)}
                        height={Math.abs(hitBR.y - hitTL.y)}
                        fill="transparent"
                      />
                    </g>
                  );
                })}

                {/* PART II: True/False Independent Sub-items (a, b, c, d) — Never paint entire block red */}
                {geometry.part2Section.blocks.map((blk) => {
                  const qRes = p2ResultMap.get(blk.questionNumber);
                  if (!qRes) return null;

                  return blk.rows.map((subRow) => {
                    const subRes = qRes.items[subRow.subKey];
                    const raw = getPart2SubRawReading(analysis, qRes, subRow.subKey);
                    const semantic = mapGradeStatusToSemantic(subRes.status);
                    const isFocused =
                      selectedSerialized === `p2:${blk.questionNumber}:${subRow.subKey}` ||
                      selectedSerialized === `p2:${blk.questionNumber}`;
                    const vEntry =
                      verificationMap[getVerificationKeyPart2(blk.questionNumber, subRow.subKey)];

                    const firstB = subRow.bubbles[0];
                    const lastB = subRow.bubbles[subRow.bubbles.length - 1];
                    if (!firstB || !lastB) return null;

                    const hitTL = projector.project(firstB.cx - firstB.r - 18, subRow.cy - firstB.r - 3.5);
                    const hitBR = projector.project(lastB.cx + lastB.r + 6, subRow.cy + firstB.r + 3.5);
                    const dotPt = projector.project(firstB.cx - firstB.r - 10, subRow.cy);

                    return (
                      <g
                        key={`svg-p2-${blk.questionNumber}-${subRow.subKey}`}
                        onClick={() =>
                          onSelectTarget({
                            section: 'part2',
                            questionNumber: blk.questionNumber,
                            subKey: subRow.subKey,
                          })
                        }
                        className="cursor-pointer"
                      >
                        {isFocused && (
                          <rect
                            x={Math.min(hitTL.x, hitBR.x)}
                            y={Math.min(hitTL.y, hitBR.y)}
                            width={Math.abs(hitBR.x - hitTL.x)}
                            height={Math.abs(hitBR.y - hitTL.y)}
                            rx={3.5 * projector.scaleR}
                            fill="none"
                            stroke="#2563eb"
                            strokeWidth={Math.max(1.8, 2.2 * projector.scaleR)}
                            strokeDasharray={`${3.5 * projector.scaleR} ${2 * projector.scaleR}`}
                          />
                        )}

                        <circle
                          cx={dotPt.x}
                          cy={dotPt.y}
                          r={Math.max(2.4, 3 * projector.scaleR)}
                          fill={OMR_COLOR_TOKENS[semantic].badgeBgHex}
                        />
                        {vEntry && (
                          <circle
                            cx={dotPt.x}
                            cy={dotPt.y}
                            r={Math.max(4, 4.6 * projector.scaleR)}
                            fill="none"
                            stroke="#0f172a"
                            strokeWidth={Math.max(1, 1.2 * projector.scaleR)}
                          />
                        )}

                        {subRow.bubbles.map((b) => {
                          const pt = projector.project(b.cx, b.cy);
                          const rad = Math.max(4, (b.r + 1.8) * projector.scaleR);
                          const isStudentChoice = subRes.selectedValue === b.label;
                          const isCorrectKey = subRes.correctValue === b.label;
                          const isCandidate =
                            semantic === 'needs_review' && raw.candidates.includes(b.label);
                          const isIndeterminate =
                            semantic === 'needs_review' && raw.candidates.length === 0;

                          return (
                            <React.Fragment key={`svg-p2-${blk.questionNumber}-${subRow.subKey}-${b.label}`}>
                              {isCorrectKey && semantic !== 'correct' && (
                                <circle
                                  cx={pt.x}
                                  cy={pt.y}
                                  r={rad + 2.2 * projector.scaleR}
                                  fill="none"
                                  stroke={OMR_COLOR_TOKENS.correct_key.strokeHex}
                                  strokeWidth={Math.max(1.8, 2.3 * projector.scaleR)}
                                  strokeDasharray={
                                    semantic === 'needs_review'
                                      ? `${3 * projector.scaleR} ${2 * projector.scaleR}`
                                      : undefined
                                  }
                                />
                              )}

                              {isStudentChoice && semantic === 'correct' && (
                                <circle
                                  cx={pt.x}
                                  cy={pt.y}
                                  r={rad}
                                  fill="none"
                                  stroke={OMR_COLOR_TOKENS.correct.strokeHex}
                                  strokeWidth={Math.max(2.2, 2.8 * projector.scaleR)}
                                />
                              )}

                              {isStudentChoice && semantic === 'wrong' && (
                                <circle
                                  cx={pt.x}
                                  cy={pt.y}
                                  r={rad}
                                  fill="none"
                                  stroke={OMR_COLOR_TOKENS.wrong.strokeHex}
                                  strokeWidth={Math.max(2.2, 2.8 * projector.scaleR)}
                                />
                              )}

                              {(isCandidate || isIndeterminate) && (
                                <circle
                                  cx={pt.x}
                                  cy={pt.y}
                                  r={rad}
                                  fill="none"
                                  stroke={OMR_COLOR_TOKENS.needs_review.strokeHex}
                                  strokeWidth={Math.max(2, 2.6 * projector.scaleR)}
                                  strokeDasharray={
                                    isIndeterminate
                                      ? `${2.5 * projector.scaleR} ${2 * projector.scaleR}`
                                      : undefined
                                  }
                                />
                              )}
                            </React.Fragment>
                          );
                        })}

                        <rect
                          x={Math.min(hitTL.x, hitBR.x)}
                          y={Math.min(hitTL.y, hitBR.y)}
                          width={Math.abs(hitBR.x - hitTL.x)}
                          height={Math.abs(hitBR.y - hitTL.y)}
                          fill="transparent"
                        />
                      </g>
                    );
                  });
                })}

                {/* PART III SHORT ANSWER: Numeric/Symbol Grid Blocks */}
                {geometry.part3ShortSection.blocks.map((blk) => {
                  const sr = p3ShortResultMap.get(blk.questionNumber);
                  if (!sr) return null;
                  const raw = getPart3ShortRawReading(analysis, sr);
                  const semantic = mapGradeStatusToSemantic(sr.status);
                  const isFocused = selectedSerialized === `p3s:${blk.questionNumber}`;
                  const tl = projector.project(blk.boxX, blk.boxY);
                  const br = projector.project(blk.boxX + blk.boxW, blk.boxY + blk.boxH);

                  return (
                    <g
                      key={`svg-p3s-${blk.questionNumber}`}
                      onClick={() =>
                        onSelectTarget({
                          section: 'part3_short',
                          questionNumber: blk.questionNumber,
                        })
                      }
                      className="cursor-pointer"
                    >
                      <rect
                        x={Math.min(tl.x, br.x)}
                        y={Math.min(tl.y, br.y)}
                        width={Math.abs(br.x - tl.x)}
                        height={Math.abs(br.y - tl.y)}
                        rx={4 * projector.scaleR}
                        fill="none"
                        stroke={isFocused ? '#2563eb' : OMR_COLOR_TOKENS[semantic].strokeHex}
                        strokeWidth={
                          isFocused
                            ? Math.max(2.4, 3 * projector.scaleR)
                            : Math.max(1.4, 1.8 * projector.scaleR)
                        }
                        strokeDasharray={
                          isFocused ? `${4 * projector.scaleR} ${2.5 * projector.scaleR}` : undefined
                        }
                      />

                      {blk.columns.map((col, cIdx) => {
                        const colReading = raw.columns?.[cIdx];
                        if (!colReading) return null;
                        if (colReading.state === 'selected' && colReading.value) {
                          const b = col.bubbles.find((bb) => bb.label === colReading.value);
                          if (!b) return null;
                          const pt = projector.project(b.cx, b.cy);
                          return (
                            <circle
                              key={`svg-p3s-${blk.questionNumber}-${cIdx}`}
                              cx={pt.x}
                              cy={pt.y}
                              r={Math.max(3.5, (b.r + 1.5) * projector.scaleR)}
                              fill="none"
                              stroke={OMR_COLOR_TOKENS[semantic].strokeHex}
                              strokeWidth={Math.max(1.8, 2.2 * projector.scaleR)}
                            />
                          );
                        }
                        if (colReading.state === 'multiple' || colReading.state === 'ambiguous') {
                          return colReading.candidates.map((cand) => {
                            const b = col.bubbles.find((bb) => bb.label === cand);
                            if (!b) return null;
                            const pt = projector.project(b.cx, b.cy);
                            return (
                              <circle
                                key={`svg-p3s-${blk.questionNumber}-${cIdx}-${cand}`}
                                cx={pt.x}
                                cy={pt.y}
                                r={Math.max(3.5, (b.r + 1.5) * projector.scaleR)}
                                fill="none"
                                stroke={OMR_COLOR_TOKENS.needs_review.strokeHex}
                                strokeWidth={Math.max(1.8, 2.2 * projector.scaleR)}
                              />
                            );
                          });
                        }
                        return null;
                      })}

                      <rect
                        x={Math.min(tl.x, br.x)}
                        y={Math.min(tl.y, br.y)}
                        width={Math.abs(br.x - tl.x)}
                        height={Math.abs(br.y - tl.y)}
                        fill="transparent"
                      />
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-center h-[360px] text-slate-400 text-xs">
            Không có hình ảnh phiếu thi để hiển thị.
          </div>
        )}
      </div>

      {/* Interactive Hint */}
      {activeImageSrc && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 px-1">
          <span>
            Nhấn trực tiếp vào từng câu trên ảnh phiếu để đồng bộ &amp; kiểm tra đáp án ở bảng bên phải.
          </span>
          {analysis && (
            <span className="tabular-nums">
              {analysis.processingMs} ms · Góc:{' '}
              {analysis.quadCorners ? 4 : Math.min(4, analysis.markerCentersFound)}/4
            </span>
          )}
        </div>
      )}

      {/* Full-Resolution Original Image Lightbox Modal */}
      {fullScreenOriginalOpen && capturedImage?.dataUrl && (
        <div className="fixed inset-0 z-[70] bg-slate-950/90 backdrop-blur-xs flex flex-col">
          <div className="px-4 py-3 bg-slate-900 text-white border-b border-slate-800 flex items-center justify-between gap-3">
            <div className="text-xs font-bold flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-sky-400" />
              <span>Ảnh gốc phiếu thi kích thước đầy đủ (Không che phủ)</span>
            </div>
            <button
              type="button"
              onClick={() => setFullScreenOriginalOpen(false)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>Đóng</span>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 overflow-auto p-4 flex items-start justify-center">
            <img
              src={capturedImage.dataUrl}
              alt="Ảnh gốc phiếu OMR đầy đủ"
              className="max-w-full h-auto rounded-lg shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};
