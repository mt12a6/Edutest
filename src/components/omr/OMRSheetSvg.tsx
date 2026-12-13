import React, { useMemo } from 'react';
import { OMRTemplateConfig } from '../../types/omr';
import {
  generateOMRSheetGeometry,
  OMR_MIN_FIDUCIAL_EDGE_MM,
  OMR_PX_PER_MM,
  SHORT_ANSWER_BUBBLE_CHARS,
} from '../../utils/omrSheetSpec';
import { getCachedSchoolConfig } from '../../services/schoolSettingsService';

export interface OMRSheetPrefill {
  studentName?: string;
  className?: string;
  sbd?: string;
  examCode?: string;
  durationMinutes?: number;
  examSessionLabel?: string;
  preFillSbdBubbles?: boolean;
  preFillExamCodeBubbles?: boolean;
}

interface OMRSheetSvgProps {
  template: OMRTemplateConfig;
  prefill?: OMRSheetPrefill;
  className?: string;
  forPrint?: boolean;
}

export const OMRSheetSvg: React.FC<OMRSheetSvgProps> = ({
  template,
  prefill,
  className = '',
  forPrint = false,
}) => {
  const geom = useMemo(
    () =>
      generateOMRSheetGeometry({
        sbdDigits: template.sbdDigits,
        examCodeDigits: template.examCodeDigits,
        part1Count: template.part1Count,
        part2Count: template.part2Count,
        includePart3Essay: template.includePart3Essay,
        schemaVersion: template.schemaVersion,
        part3ShortCount: template.part3ShortCount,
        sheetLayout: template.sheetLayout,
      }),
    [
      template.sbdDigits,
      template.examCodeDigits,
      template.part1Count,
      template.part2Count,
      template.includePart3Essay,
      template.schemaVersion,
      template.part3ShortCount,
      template.sheetLayout,
    ]
  );

  const fontStack =
    template.fontFamily === 'Times New Roman'
      ? "'Times New Roman', Times, serif"
      : 'Arial, Helvetica, sans-serif';

  const renderBullseye = (cx: number, cy: number, key: string) => {
    const { outerSize, innerWhiteSize, innerCoreSize } = geom.fiducials;
    return (
      <g key={key}>
        <rect
          x={cx - outerSize / 2}
          y={cy - outerSize / 2}
          width={outerSize}
          height={outerSize}
          fill="#000000"
        />
        <rect
          x={cx - innerWhiteSize / 2}
          y={cy - innerWhiteSize / 2}
          width={innerWhiteSize}
          height={innerWhiteSize}
          fill="#ffffff"
        />
        <rect
          x={cx - innerCoreSize / 2}
          y={cy - innerCoreSize / 2}
          width={innerCoreSize}
          height={innerCoreSize}
          fill="#000000"
        />
      </g>
    );
  };

  const sbdChars = (prefill?.sbd || '').padStart(template.sbdDigits, '0').slice(-template.sbdDigits);
  const hasPrefillSbd = Boolean(prefill?.sbd && prefill.sbd.trim().length > 0);
  const codeChars = (prefill?.examCode || '').padStart(3, '0').slice(-3);
  const hasPrefillCode = Boolean(prefill?.examCode && prefill.examCode.trim().length > 0);

  const essayLines = useMemo(() => {
    if (!geom.part3Section.visible) return [];
    const lines: number[] = [];
    const startY = geom.part3Section.boxY + 52;
    const endY = geom.part3Section.boxY + geom.part3Section.boxH - 16;
    for (let y = startY; y <= endY; y += geom.part3Section.lineSpacing) {
      lines.push(y);
    }
    return lines;
  }, [geom.part3Section]);

  const paperSize = geom.metaFlags.paperSize;
  const isRedTheme = template.sheetLayout?.colorTheme === 'black_red';
  const showSafeGuide = Boolean(!forPrint && template.sheetLayout?.showPrintSafeGuide);
  const scaleFactor = paperSize === 'A5' ? 148 / 210 : 1;
  const minSafePx = (OMR_MIN_FIDUCIAL_EDGE_MM / scaleFactor) * OMR_PX_PER_MM;

  const palette = {
    border: isRedTheme ? '#b91c1c' : '#0f172a',
    softFill: isRedTheme ? '#fef2f2' : '#f8fafc',
    bandFill: isRedTheme ? '#b91c1c' : '#0f172a',
    subHeaderFill: isRedTheme ? '#fee2e2' : '#f1f5f9',
    infoHeaderFill: isRedTheme ? '#fee2e2' : '#e2e8f0',
    heading: isRedTheme ? '#991b1b' : '#0f172a',
    textDark: isRedTheme ? '#7f1d1d' : '#0f172a',
    textMuted: isRedTheme ? '#b91c1c' : '#475569',
    bubbleStroke: isRedTheme ? '#991b1b' : '#1e293b',
    bubbleInnerText: isRedTheme ? '#fca5a5' : '#7f8ea3',
    divider: isRedTheme ? '#fecaca' : '#cbd5e1',
  };

  const defaultSchoolUpper = getCachedSchoolConfig().schoolName.toUpperCase();
  const isCompactHeader = geom.headerBox.h <= 54;
  const headerLine1Y = geom.headerBox.y + (isCompactHeader ? 20 : 24);
  const headerLine2Y = geom.headerBox.y + (isCompactHeader ? 40 : 47);

  const summaryParts: string[] = [];
  if (template.part1Count > 0) summaryParts.push(`P.I: ${template.part1Count} câu`);
  if (template.part2Count > 0) summaryParts.push(`P.II: ${template.part2Count} câu Đ/S`);
  if ((template.part3ShortCount || 0) > 0) {
    summaryParts.push(`P.III: ${template.part3ShortCount} câu TL ngắn`);
  }
  if (geom.part3Section.visible) {
    summaryParts.push(
      `${geom.metaFlags.essaySectionLabel === 'PHẦN IV' ? 'P.IV' : 'P.III'}: Tự luận`
    );
  }
  const resolvedDuration = prefill?.durationMinutes ?? template.durationMinutes;
  const resolvedSessionLabel = prefill?.examSessionLabel || template.examSessionLabel;
  const examRecognizeTag = (template.linkedExamId || template.id || '')
    .replace(/^omr_tpl_/, '')
    .slice(-8)
    .toUpperCase();

  const scoreLabels =
    (template.part3ShortCount || 0) > 0 && geom.part3Section.visible
      ? ['ĐIỂM P.I', 'ĐIỂM P.II', 'TL NGẮN', 'TỰ LUẬN', 'TỔNG ĐIỂM']
      : (template.part3ShortCount || 0) > 0
      ? ['ĐIỂM P.I', 'ĐIỂM P.II', 'ĐIỂM TL NGẮN', 'TỔNG ĐIỂM']
      : ['ĐIỂM PHẦN I', 'ĐIỂM PHẦN II', 'ĐIỂM TỰ LUẬN', 'TỔNG ĐIỂM'];

  return (
    <svg
      viewBox={`0 0 ${geom.width} ${geom.height}`}
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={
        forPrint
          ? {
              width: paperSize === 'A5' ? '148mm' : '210mm',
              height: paperSize === 'A5' ? '210mm' : '297mm',
              display: 'block',
              background: '#ffffff',
            }
          : { width: '100%', height: 'auto', display: 'block', background: '#ffffff' }
      }
    >
      {/* Pure white canonical background */}
      <rect x={0} y={0} width={geom.width} height={geom.height} fill="#ffffff" />

      {/* 4 Nested Bullseye Fiducial Anchors */}
      {renderBullseye(geom.fiducials.tl.x, geom.fiducials.tl.y, 'fid-tl')}
      {renderBullseye(geom.fiducials.tr.x, geom.fiducials.tr.y, 'fid-tr')}
      {renderBullseye(geom.fiducials.br.x, geom.fiducials.br.y, 'fid-br')}
      {renderBullseye(geom.fiducials.bl.x, geom.fiducials.bl.y, 'fid-bl')}

      {/* Top-Left Orientation Anchor Bar (distinguishes 0° vs 180°) */}
      <rect
        x={geom.orientationBar.x}
        y={geom.orientationBar.y}
        width={geom.orientationBar.w}
        height={geom.orientationBar.h}
        rx={2}
        fill="#000000"
      />
      <text
        x={geom.orientationBar.x + geom.orientationBar.w + 10}
        y={geom.orientationBar.y + 11}
        fontSize={10}
        fontWeight={700}
        fill="#475569"
        fontFamily={fontStack}
      >
        PHIẾU OMR CHUẨN {paperSize} · GIỮ PHẲNG KHI QUÉT CAMERA · KHÔNG GẤP NẾP
      </text>

      {/* Non-print Safe Margin Guide Overlay (>= 4.5mm paper edge requirement) */}
      {showSafeGuide && (
        <g pointerEvents="none">
          <rect
            x={minSafePx}
            y={minSafePx}
            width={geom.width - minSafePx * 2}
            height={geom.height - minSafePx * 2}
            fill="none"
            stroke="#ef4444"
            strokeWidth={1.6}
            strokeDasharray="6 4"
          />
          <rect
            x={geom.headerBox.x}
            y={geom.headerBox.y - 6}
            width={geom.headerBox.w}
            height={geom.fiducials.br.y + geom.fiducials.outerSize / 2 - (geom.headerBox.y - 6)}
            fill="none"
            stroke="#10b981"
            strokeWidth={1.1}
            strokeDasharray="4 4"
          />
          <text
            x={geom.width - minSafePx - 6}
            y={minSafePx + 14}
            fontSize={10}
            fontWeight={700}
            fill="#dc2626"
            textAnchor="end"
            fontFamily={fontStack}
          >
            Giới hạn mép tối thiểu 4,5 mm (không in)
          </text>
        </g>
      )}

      {/* Top Header Banner */}
      <rect
        x={geom.headerBox.x}
        y={geom.headerBox.y}
        width={geom.headerBox.w}
        height={geom.headerBox.h}
        rx={6}
        fill={palette.softFill}
        stroke={palette.border}
        strokeWidth={1.6}
      />
      <text
        x={geom.headerBox.x + 16}
        y={headerLine1Y}
        fontSize={isCompactHeader ? 11.5 : 12.5}
        fontWeight={800}
        fill={palette.heading}
        fontFamily={fontStack}
      >
        {(template.schoolName || defaultSchoolUpper).toUpperCase()}
        {resolvedSessionLabel ? ` · ${resolvedSessionLabel.toUpperCase().slice(0, 28)}` : ''}
      </text>
      <text
        x={geom.headerBox.x + 16}
        y={headerLine2Y}
        fontSize={isCompactHeader ? 14 : 15.5}
        fontWeight={900}
        fill={palette.heading}
        fontFamily={fontStack}
      >
        PHIẾU TRẢ LỜI TRẮC NGHIỆM — {(template.title || 'KIỂM TRA').toUpperCase().slice(0, 36)}
      </text>
      <text
        x={geom.headerBox.x + geom.headerBox.w - 16}
        y={headerLine1Y}
        fontSize={11.5}
        fontWeight={700}
        fill={palette.textDark}
        textAnchor="end"
        fontFamily={fontStack}
      >
        Môn: {template.subjectName || '---'} · Khối {template.grade || '---'}
        {resolvedDuration ? ` · ${resolvedDuration} phút` : ''}
      </text>
      <text
        x={geom.headerBox.x + geom.headerBox.w - 16}
        y={headerLine2Y}
        fontSize={10.5}
        fontWeight={600}
        fill={palette.textMuted}
        textAnchor="end"
        fontFamily={fontStack}
      >
        {summaryParts.join(' · ')}
      </text>

      {/* Student Information Box */}
      <rect
        x={geom.studentInfoBox.x}
        y={geom.studentInfoBox.y}
        width={geom.studentInfoBox.w}
        height={geom.studentInfoBox.h}
        rx={6}
        fill="#ffffff"
        stroke={palette.border}
        strokeWidth={1.4}
      />
      <rect
        x={geom.studentInfoBox.x}
        y={geom.studentInfoBox.y}
        width={geom.studentInfoBox.w}
        height={26}
        rx={5}
        fill={palette.infoHeaderFill}
      />
      <text
        x={geom.studentInfoBox.x + 12}
        y={geom.studentInfoBox.y + 17.5}
        fontSize={11.5}
        fontWeight={800}
        fill={palette.heading}
        fontFamily={fontStack}
      >
        THÔNG TIN THÍ SINH
      </text>
      {examRecognizeTag && (
        <text
          x={geom.studentInfoBox.x + geom.studentInfoBox.w - 12}
          y={geom.studentInfoBox.y + 17.5}
          fontSize={10}
          fontWeight={700}
          fill={palette.textMuted}
          textAnchor="end"
          fontFamily={fontStack}
        >
          ID Đề: {examRecognizeTag}
          {hasPrefillCode ? ` · Mã ${codeChars}` : ''}
        </text>
      )}

      {(() => {
        const isTallMinimal = !geom.metaFlags.showScoreBox && geom.studentInfoBox.h >= 220;
        const nameY = geom.studentInfoBox.y + (isTallMinimal ? 58 : 52);
        const classY = geom.studentInfoBox.y + (isTallMinimal ? 96 : 82);
        const sigY = geom.studentInfoBox.y + (isTallMinimal ? 136 : 112);
        const guideDividerY =
          geom.studentInfoBox.y +
          (isTallMinimal
            ? geom.studentInfoBox.h - 46
            : geom.metaFlags.showSignature
            ? 126
            : 102);
        const guideY = guideDividerY + 18;

        return (
          <>
            <text
              x={geom.studentInfoBox.x + 14}
              y={nameY}
              fontSize={12.5}
              fontWeight={600}
              fill="#1e293b"
              fontFamily={fontStack}
            >
              Họ và tên:{' '}
              {prefill?.studentName ||
                '..............................................................................'}
            </text>
            <text
              x={geom.studentInfoBox.x + 14}
              y={classY}
              fontSize={12.5}
              fontWeight={600}
              fill="#1e293b"
              fontFamily={fontStack}
            >
              Lớp: {prefill?.className || '....................'}     Phòng thi: ..............     Ngày: ....../....../20....
            </text>

            {isTallMinimal && !geom.metaFlags.showSignature && (
              <>
                <text
                  x={geom.studentInfoBox.x + 14}
                  y={geom.studentInfoBox.y + 134}
                  fontSize={12}
                  fontWeight={600}
                  fill="#334155"
                  fontFamily={fontStack}
                >
                  Kỳ kiểm tra: {(resolvedSessionLabel || template.title || 'Đánh giá định kỳ').slice(0, 42)}
                </text>
                <text
                  x={geom.studentInfoBox.x + 14}
                  y={geom.studentInfoBox.y + 168}
                  fontSize={11.5}
                  fontWeight={600}
                  fill="#475569"
                  fontFamily={fontStack}
                >
                  Thời gian: {resolvedDuration ? `${resolvedDuration} phút` : '........ phút'}   ·   Ghi chú: ..................................................
                </text>
              </>
            )}

            {geom.metaFlags.showSignature && (
              <text
                x={geom.studentInfoBox.x + 14}
                y={sigY}
                fontSize={12}
                fontWeight={600}
                fill="#334155"
                fontFamily={fontStack}
              >
                Chữ ký thí sinh: .............................   Giám thị coi thi: .............................
              </text>
            )}

            {geom.metaFlags.showBubbleGuide ? (
              <>
                <line
                  x1={geom.studentInfoBox.x + 12}
                  y1={guideDividerY}
                  x2={geom.studentInfoBox.x + geom.studentInfoBox.w - 12}
                  y2={guideDividerY}
                  stroke="#cbd5e1"
                  strokeWidth={1}
                />
                <circle
                  cx={geom.studentInfoBox.x + 26}
                  cy={guideY}
                  r={7.5}
                  fill="#0f172a"
                />
                <text
                  x={geom.studentInfoBox.x + 40}
                  y={guideY + 4}
                  fontSize={10.5}
                  fontWeight={700}
                  fill="#0f172a"
                  fontFamily={fontStack}
                >
                  Tô kín đậm hết ô tròn (bút chì 2B hoặc bút mực đậm)
                </text>
                <circle
                  cx={geom.studentInfoBox.x + 332}
                  cy={guideY}
                  r={7.5}
                  fill="#ffffff"
                  stroke="#334155"
                  strokeWidth={1.4}
                />
                <path
                  d={`M ${geom.studentInfoBox.x + 327} ${guideY - 5} L ${
                    geom.studentInfoBox.x + 337
                  } ${guideY + 5} M ${geom.studentInfoBox.x + 337} ${guideY - 5} L ${
                    geom.studentInfoBox.x + 327
                  } ${guideY + 5}`}
                  stroke="#dc2626"
                  strokeWidth={1.6}
                />
                <text
                  x={geom.studentInfoBox.x + 345}
                  y={guideY + 4}
                  fontSize={10.5}
                  fontWeight={600}
                  fill="#475569"
                  fontFamily={fontStack}
                >
                  Không gạch chéo / tô mờ
                </text>
              </>
            ) : (
              <text
                x={geom.studentInfoBox.x + 14}
                y={geom.studentInfoBox.y + geom.studentInfoBox.h - 14}
                fontSize={10}
                fontWeight={600}
                fill="#64748b"
                fontFamily={fontStack}
              >
                Lưu ý: Tô kín đậm hết ô tròn (SBD, Mã đề, Đáp án). Không đánh dấu (X), không tẩy xóa rách giấy.
              </text>
            )}
          </>
        );
      })()}

      {/* Teacher Score Summary Box (optional in Adaptive v2) */}
      {geom.metaFlags.showScoreBox && geom.scoreBox.h > 0 && (
        <g>
          <rect
            x={geom.scoreBox.x}
            y={geom.scoreBox.y}
            width={geom.scoreBox.w}
            height={geom.scoreBox.h}
            rx={6}
            fill="#ffffff"
            stroke={palette.border}
            strokeWidth={1.4}
          />
          <line
            x1={geom.scoreBox.x}
            y1={geom.scoreBox.y + 26}
            x2={geom.scoreBox.x + geom.scoreBox.w}
            y2={geom.scoreBox.y + 26}
            stroke={palette.border}
            strokeWidth={1.1}
          />
          {Array.from({ length: scoreLabels.length - 1 }).map((_, idx) => {
            const k = idx + 1;
            const vx = geom.scoreBox.x + (geom.scoreBox.w / scoreLabels.length) * k;
            return (
              <line
                key={`sc-div-${k}`}
                x1={vx}
                y1={geom.scoreBox.y}
                x2={vx}
                y2={geom.scoreBox.y + geom.scoreBox.h}
                stroke={palette.divider}
                strokeWidth={1}
              />
            );
          })}
          {scoreLabels.map((lbl, idx) => (
            <text
              key={lbl}
              x={geom.scoreBox.x + (geom.scoreBox.w / scoreLabels.length) * (idx + 0.5)}
              y={geom.scoreBox.y + 17}
              fontSize={scoreLabels.length === 5 ? 9.2 : 10}
              fontWeight={800}
              fill={palette.heading}
              textAnchor="middle"
              fontFamily={fontStack}
            >
              {lbl}
            </text>
          ))}
          <text
            x={geom.scoreBox.x + 10}
            y={geom.scoreBox.y + geom.scoreBox.h - 10}
            fontSize={9}
            fill={palette.textMuted}
            fontFamily={fontStack}
          >
            (Phần dành cho Giám khảo / Máy chấm OMR ghi điểm)
          </text>
        </g>
      )}

      {/* SBD Grid */}
      <rect
        x={geom.sbdSection.boxX}
        y={geom.sbdSection.boxY}
        width={geom.sbdSection.boxW}
        height={geom.sbdSection.boxH}
        rx={6}
        fill="#ffffff"
        stroke={palette.border}
        strokeWidth={1.5}
      />
      <rect
        x={geom.sbdSection.boxX}
        y={geom.sbdSection.boxY}
        width={geom.sbdSection.boxW}
        height={22}
        rx={5}
        fill={palette.bandFill}
      />
      <text
        x={geom.sbdSection.boxX + geom.sbdSection.boxW / 2}
        y={geom.sbdSection.boxY + 15}
        fontSize={10.5}
        fontWeight={800}
        fill="#ffffff"
        textAnchor="middle"
        fontFamily={fontStack}
      >
        SỐ BÁO DANH
      </text>

      {geom.sbdSection.columns.map((col) => {
        const preChar = hasPrefillSbd ? sbdChars[col.colIndex] : '';
        return (
          <g key={`sbd-col-${col.colIndex}`}>
            {/* Written digit box at top */}
            <rect
              x={col.bubbles[0].cx - 10}
              y={geom.sbdSection.boxY + 26}
              width={20}
              height={18}
              fill={palette.softFill}
              stroke={palette.border}
              strokeWidth={1}
            />
            {preChar && (
              <text
                x={col.bubbles[0].cx}
                y={geom.sbdSection.boxY + 39}
                fontSize={12}
                fontWeight={800}
                fill="#0f172a"
                textAnchor="middle"
                fontFamily={fontStack}
              >
                {preChar}
              </text>
            )}
            {col.bubbles.map((b) => {
              const shouldFill = Boolean(prefill?.preFillSbdBubbles && preChar === b.label);
              return (
                <g key={`sbd-${col.colIndex}-${b.label}`}>
                  <circle
                    cx={b.cx}
                    cy={b.cy}
                    r={b.r}
                    fill={shouldFill ? '#0f172a' : '#ffffff'}
                    stroke={palette.bubbleStroke}
                    strokeWidth={1.35}
                  />
                  {!shouldFill && (
                    <text
                      x={b.cx}
                      y={b.cy + 3.3}
                      fontSize={9}
                      fontWeight={600}
                      fill={palette.bubbleInnerText}
                      textAnchor="middle"
                      fontFamily={fontStack}
                    >
                      {b.label}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}

      {/* Mã đề Grid */}
      <rect
        x={geom.examCodeSection.boxX}
        y={geom.examCodeSection.boxY}
        width={geom.examCodeSection.boxW}
        height={geom.examCodeSection.boxH}
        rx={6}
        fill="#ffffff"
        stroke={palette.border}
        strokeWidth={1.5}
      />
      <rect
        x={geom.examCodeSection.boxX}
        y={geom.examCodeSection.boxY}
        width={geom.examCodeSection.boxW}
        height={22}
        rx={5}
        fill={palette.bandFill}
      />
      <text
        x={geom.examCodeSection.boxX + geom.examCodeSection.boxW / 2}
        y={geom.examCodeSection.boxY + 15}
        fontSize={10.5}
        fontWeight={800}
        fill="#ffffff"
        textAnchor="middle"
        fontFamily={fontStack}
      >
        MÃ ĐỀ THI
      </text>

      {geom.examCodeSection.columns.map((col) => {
        const preChar = hasPrefillCode ? codeChars[col.colIndex] : '';
        return (
          <g key={`code-col-${col.colIndex}`}>
            <rect
              x={col.bubbles[0].cx - 10}
              y={geom.examCodeSection.boxY + 26}
              width={20}
              height={18}
              fill={palette.softFill}
              stroke={palette.border}
              strokeWidth={1}
            />
            {preChar && (
              <text
                x={col.bubbles[0].cx}
                y={geom.examCodeSection.boxY + 39}
                fontSize={12}
                fontWeight={800}
                fill="#0f172a"
                textAnchor="middle"
                fontFamily={fontStack}
              >
                {preChar}
              </text>
            )}
            {col.bubbles.map((b) => {
              const shouldFill = Boolean(prefill?.preFillExamCodeBubbles && preChar === b.label);
              return (
                <g key={`code-${col.colIndex}-${b.label}`}>
                  <circle
                    cx={b.cx}
                    cy={b.cy}
                    r={b.r}
                    fill={shouldFill ? '#0f172a' : '#ffffff'}
                    stroke={palette.bubbleStroke}
                    strokeWidth={1.35}
                  />
                  {!shouldFill && (
                    <text
                      x={b.cx}
                      y={b.cy + 3.3}
                      fontSize={9}
                      fontWeight={600}
                      fill={palette.bubbleInnerText}
                      textAnchor="middle"
                      fontFamily={fontStack}
                    >
                      {b.label}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}

      {/* ==================== PART I: MULTIPLE CHOICE ==================== */}
      {template.part1Count > 0 && (
        <g>
          <text
            x={geom.part1Section.boxX}
            y={geom.part1Section.boxY + 18}
            fontSize={13}
            fontWeight={900}
            fill={palette.heading}
            fontFamily={fontStack}
          >
            PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn (A, B, C, D)
          </text>

          {geom.part1Section.columnBoxes.map((box, idx) => {
            const firstRow = geom.part1Section.rows.find((r) => r.colIndex === idx);
            return (
              <g key={`p1-colbox-${idx}`}>
                <rect
                  x={box.x}
                  y={box.y}
                  width={box.w}
                  height={box.h}
                  rx={5}
                  fill="#ffffff"
                  stroke={palette.border}
                  strokeWidth={1.4}
                />
                <rect
                  x={box.x}
                  y={box.y}
                  width={box.w}
                  height={26}
                  rx={4}
                  fill={palette.subHeaderFill}
                  stroke={palette.border}
                  strokeWidth={1}
                />
                <text
                  x={box.x + 18}
                  y={box.y + 17}
                  fontSize={10.5}
                  fontWeight={800}
                  fill={palette.heading}
                  textAnchor="middle"
                  fontFamily={fontStack}
                >
                  Câu
                </text>
                {firstRow?.bubbles.map((b) => (
                  <text
                    key={`p1-hdr-${idx}-${b.label}`}
                    x={b.cx}
                    y={box.y + 17}
                    fontSize={11}
                    fontWeight={800}
                    fill={palette.heading}
                    textAnchor="middle"
                    fontFamily={fontStack}
                  >
                    {b.label}
                  </text>
                ))}
              </g>
            );
          })}

          {geom.part1Section.rows.map((row) => (
            <g key={`p1-row-${row.questionNumber}`}>
              <text
                x={row.labelX}
                y={row.cy + 4}
                fontSize={11.5}
                fontWeight={800}
                fill={palette.heading}
                textAnchor="middle"
                fontFamily={fontStack}
              >
                {row.questionNumber}
              </text>
              {row.bubbles.map((b) => (
                <g key={`p1-b-${row.questionNumber}-${b.label}`}>
                  <circle
                    cx={b.cx}
                    cy={b.cy}
                    r={b.r}
                    fill="#ffffff"
                    stroke={palette.bubbleStroke}
                    strokeWidth={1.45}
                  />
                  <text
                    x={b.cx}
                    y={b.cy + 3.4}
                    fontSize={9.5}
                    fontWeight={600}
                    fill={palette.bubbleInnerText}
                    textAnchor="middle"
                    fontFamily={fontStack}
                  >
                    {b.label}
                  </text>
                </g>
              ))}
            </g>
          ))}
        </g>
      )}

      {/* ==================== PART II: TRUE / FALSE ==================== */}
      {geom.part2Section.visible && (
        <g>
          <text
            x={geom.part2Section.boxX}
            y={geom.part2Section.boxY + 19}
            fontSize={13}
            fontWeight={900}
            fill={palette.heading}
            fontFamily={fontStack}
          >
            PHẦN II. Câu trắc nghiệm đúng sai (Mỗi ý a, b, c, d chọn Đ hoặc S)
          </text>

          {geom.part2Section.blocks.map((block) => (
            <g key={`p2-blk-${block.questionNumber}`}>
              <rect
                x={block.boxX}
                y={block.boxY}
                width={block.boxW}
                height={block.boxH}
                rx={5}
                fill="#ffffff"
                stroke={palette.border}
                strokeWidth={1.4}
              />
              <rect
                x={block.boxX}
                y={block.boxY}
                width={block.boxW}
                height={26}
                rx={4}
                fill={palette.subHeaderFill}
                stroke={palette.border}
                strokeWidth={1}
              />
              <text
                x={block.boxX + 14}
                y={block.boxY + 17}
                fontSize={11.5}
                fontWeight={900}
                fill={palette.heading}
                fontFamily={fontStack}
              >
                Câu {block.questionNumber}
              </text>
              <text
                x={block.boxX + block.boxW * 0.48}
                y={block.boxY + 17}
                fontSize={11}
                fontWeight={800}
                fill={palette.heading}
                textAnchor="middle"
                fontFamily={fontStack}
              >
                Đúng
              </text>
              <text
                x={block.boxX + block.boxW * 0.78}
                y={block.boxY + 17}
                fontSize={11}
                fontWeight={800}
                fill={palette.heading}
                textAnchor="middle"
                fontFamily={fontStack}
              >
                Sai
              </text>

              {block.rows.map((sr) => (
                <g key={`p2-r-${block.questionNumber}-${sr.subKey}`}>
                  <text
                    x={block.boxX + 26}
                    y={sr.cy + 4}
                    fontSize={11.5}
                    fontWeight={800}
                    fill={palette.textDark}
                    fontFamily={fontStack}
                  >
                    {sr.subKey})
                  </text>
                  {sr.bubbles.map((b) => (
                    <g key={`p2-b-${block.questionNumber}-${sr.subKey}-${b.label}`}>
                      <circle
                        cx={b.cx}
                        cy={b.cy}
                        r={b.r}
                        fill="#ffffff"
                        stroke={palette.bubbleStroke}
                        strokeWidth={1.45}
                      />
                      <text
                        x={b.cx}
                        y={b.cy + 3.4}
                        fontSize={9.5}
                        fontWeight={600}
                        fill={palette.bubbleInnerText}
                        textAnchor="middle"
                        fontFamily={fontStack}
                      >
                        {b.label}
                      </text>
                    </g>
                  ))}
                </g>
              ))}
            </g>
          ))}
        </g>
      )}

      {/* ==================== PART III: SHORT ANSWER MATRIX ==================== */}
      {geom.part3ShortSection.visible && (
        <g>
          <text
            x={geom.part3ShortSection.boxX}
            y={geom.part3ShortSection.boxY + 18}
            fontSize={12.5}
            fontWeight={900}
            fill={palette.heading}
            fontFamily={fontStack}
          >
            PHẦN III. Câu trắc nghiệm trả lời ngắn (Tô dấu &apos;-&apos;, &apos;.&apos;, hoặc chữ số 0–9 vào từng cột)
          </text>

          {geom.part3ShortSection.blocks.map((block) => {
            const firstCol = block.columns[0];
            return (
              <g key={`p3s-blk-${block.questionNumber}`}>
                <rect
                  x={block.boxX}
                  y={block.boxY}
                  width={block.boxW}
                  height={block.boxH}
                  rx={5}
                  fill="#ffffff"
                  stroke={palette.border}
                  strokeWidth={1.35}
                />
                <rect
                  x={block.boxX}
                  y={block.boxY}
                  width={block.boxW}
                  height={18}
                  rx={4}
                  fill={palette.subHeaderFill}
                  stroke={palette.border}
                  strokeWidth={0.95}
                />
                <text
                  x={block.boxX + block.boxW / 2}
                  y={block.boxY + 13}
                  fontSize={10.5}
                  fontWeight={900}
                  fill={palette.heading}
                  textAnchor="middle"
                  fontFamily={fontStack}
                >
                  Câu {block.questionNumber}
                </text>

                {/* Row gutter character labels */}
                {firstCol &&
                  SHORT_ANSWER_BUBBLE_CHARS.map((ch, rIdx) => {
                    const b = firstCol.bubbles[rIdx];
                    if (!b) return null;
                    return (
                      <text
                        key={`p3s-gl-${block.questionNumber}-${ch}`}
                        x={block.boxX + 14}
                        y={b.cy + 3}
                        fontSize={8.5}
                        fontWeight={700}
                        fill={palette.textMuted}
                        textAnchor="middle"
                        fontFamily={fontStack}
                      >
                        {ch === '.' ? ',' : ch}
                      </text>
                    );
                  })}

                {block.columns.map((col) => (
                  <g key={`p3s-c-${block.questionNumber}-${col.charIndex}`}>
                    <rect
                      x={col.boxX}
                      y={block.charBoxY}
                      width={block.charBoxW}
                      height={block.charBoxH}
                      fill={palette.softFill}
                      stroke={palette.border}
                      strokeWidth={0.95}
                    />
                    {col.bubbles.map((b) => (
                      <g key={`p3s-b-${block.questionNumber}-${col.charIndex}-${b.label}`}>
                        <circle
                          cx={b.cx}
                          cy={b.cy}
                          r={b.r}
                          fill="#ffffff"
                          stroke={palette.bubbleStroke}
                          strokeWidth={1.15}
                        />
                        <text
                          x={b.cx}
                          y={b.cy + 2.7}
                          fontSize={b.r >= 5.5 ? 7.6 : 6.9}
                          fontWeight={600}
                          fill={palette.bubbleInnerText}
                          textAnchor="middle"
                          fontFamily={fontStack}
                        >
                          {b.label}
                        </text>
                      </g>
                    ))}
                  </g>
                ))}
              </g>
            );
          })}
        </g>
      )}

      {/* ==================== ESSAY ZONE (PHẦN III hoặc PHẦN IV) ==================== */}
      {geom.part3Section.visible && (
        <g>
          <rect
            x={geom.part3Section.boxX}
            y={geom.part3Section.boxY}
            width={geom.part3Section.boxW}
            height={geom.part3Section.boxH}
            rx={6}
            fill="#ffffff"
            stroke={palette.border}
            strokeWidth={1.4}
          />
          <rect
            x={geom.part3Section.boxX}
            y={geom.part3Section.boxY}
            width={geom.part3Section.boxW}
            height={26}
            rx={5}
            fill={palette.subHeaderFill}
            stroke={palette.border}
            strokeWidth={1}
          />
          <text
            x={geom.part3Section.boxX + 12}
            y={geom.part3Section.boxY + 17.5}
            fontSize={11.5}
            fontWeight={900}
            fill={palette.heading}
            fontFamily={fontStack}
          >
            {geom.metaFlags.essaySectionLabel}. TỰ LUẬN (Thí sinh làm bài trực tiếp vào phần giấy dưới đây)
          </text>
          {essayLines.map((ly, idx) => (
            <line
              key={`essay-ln-${idx}`}
              x1={geom.part3Section.boxX + 14}
              y1={ly}
              x2={geom.part3Section.boxX + geom.part3Section.boxW - 14}
              y2={ly}
              stroke={palette.divider}
              strokeWidth={1}
              strokeDasharray="3 3"
            />
          ))}
        </g>
      )}

      {/* Subtle Bottom Spec Note inside safe printable zone between bottom corner fiducials */}
      {(template.sheetLayout?.paperSpecNote || template.isOfficialReference) && (
        <text
          x={geom.width / 2}
          y={geom.fiducials.bl.y + 4}
          fontSize={9}
          fontWeight={600}
          fill={palette.textMuted}
          textAnchor="middle"
          fontFamily={fontStack}
        >
          {template.sheetLayout?.paperSpecNote ||
            'Mẫu tham khảo theo quy cách Phụ lục VI — Công văn 1257/BGDĐT-QLCL (205–210 × 295–297mm)'}
        </text>
      )}
    </svg>
  );
};
