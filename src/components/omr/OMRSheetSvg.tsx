import React, { useMemo } from 'react';
import { OMRTemplateConfig } from '../../types/omr';
import { generateOMRSheetGeometry } from '../../utils/omrSheetSpec';

export interface OMRSheetPrefill {
  studentName?: string;
  className?: string;
  sbd?: string;
  examCode?: string;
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
      }),
    [
      template.sbdDigits,
      template.examCodeDigits,
      template.part1Count,
      template.part2Count,
      template.includePart3Essay,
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

  return (
    <svg
      viewBox={`0 0 ${geom.width} ${geom.height}`}
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={
        forPrint
          ? { width: '210mm', height: '297mm', display: 'block', background: '#ffffff' }
          : { width: '100%', height: 'auto', display: 'block', background: '#ffffff' }
      }
    >
      {/* Pure white A4 background */}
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
        PHIẾU OMR CHUẨN A4 · GIỮ PHẲNG KHI QUÉT CAMERA · KHÔNG GẤP NẾP
      </text>

      {/* Top Header Banner */}
      <rect
        x={geom.headerBox.x}
        y={geom.headerBox.y}
        width={geom.headerBox.w}
        height={geom.headerBox.h}
        rx={6}
        fill="#f8fafc"
        stroke="#0f172a"
        strokeWidth={1.6}
      />
      <text
        x={geom.headerBox.x + 16}
        y={geom.headerBox.y + 24}
        fontSize={13}
        fontWeight={800}
        fill="#0f172a"
        fontFamily={fontStack}
      >
        {(template.schoolName || 'TRƯỜNG HỌC').toUpperCase()}
      </text>
      <text
        x={geom.headerBox.x + 16}
        y={geom.headerBox.y + 47}
        fontSize={16}
        fontWeight={900}
        fill="#0f172a"
        fontFamily={fontStack}
      >
        PHIẾU TRẢ LỜI TRẮC NGHIỆM — {(template.title || 'KIỂM TRA').toUpperCase()}
      </text>
      <text
        x={geom.headerBox.x + geom.headerBox.w - 16}
        y={geom.headerBox.y + 24}
        fontSize={12}
        fontWeight={700}
        fill="#334155"
        textAnchor="end"
        fontFamily={fontStack}
      >
        Môn: {template.subjectName || '---'} · Khối {template.grade || '---'}
      </text>
      <text
        x={geom.headerBox.x + geom.headerBox.w - 16}
        y={geom.headerBox.y + 47}
        fontSize={11}
        fontWeight={600}
        fill="#475569"
        textAnchor="end"
        fontFamily={fontStack}
      >
        P.I: {template.part1Count} câu · P.II: {template.part2Count} câu Đ/S
        {template.includePart3Essay ? ' · P.III: Tự luận' : ''}
      </text>

      {/* Student Information Box */}
      <rect
        x={geom.studentInfoBox.x}
        y={geom.studentInfoBox.y}
        width={geom.studentInfoBox.w}
        height={geom.studentInfoBox.h}
        rx={6}
        fill="#ffffff"
        stroke="#0f172a"
        strokeWidth={1.4}
      />
      <rect
        x={geom.studentInfoBox.x}
        y={geom.studentInfoBox.y}
        width={geom.studentInfoBox.w}
        height={26}
        rx={5}
        fill="#e2e8f0"
      />
      <text
        x={geom.studentInfoBox.x + 12}
        y={geom.studentInfoBox.y + 17.5}
        fontSize={11.5}
        fontWeight={800}
        fill="#0f172a"
        fontFamily={fontStack}
      >
        THÔNG TIN THÍ SINH
      </text>

      <text
        x={geom.studentInfoBox.x + 14}
        y={geom.studentInfoBox.y + 52}
        fontSize={12.5}
        fontWeight={600}
        fill="#1e293b"
        fontFamily={fontStack}
      >
        Họ và tên: {prefill?.studentName || '..............................................................................'}
      </text>
      <text
        x={geom.studentInfoBox.x + 14}
        y={geom.studentInfoBox.y + 82}
        fontSize={12.5}
        fontWeight={600}
        fill="#1e293b"
        fontFamily={fontStack}
      >
        Lớp: {prefill?.className || '....................'}     Phòng thi: ..............     Ngày: ....../....../20....
      </text>
      <text
        x={geom.studentInfoBox.x + 14}
        y={geom.studentInfoBox.y + 112}
        fontSize={12}
        fontWeight={600}
        fill="#334155"
        fontFamily={fontStack}
      >
        Chữ ký thí sinh: .............................   Giám thị coi thi: .............................
      </text>

      {/* Bubble filling rule guide */}
      <line
        x1={geom.studentInfoBox.x + 12}
        y1={geom.studentInfoBox.y + 126}
        x2={geom.studentInfoBox.x + geom.studentInfoBox.w - 12}
        y2={geom.studentInfoBox.y + 126}
        stroke="#cbd5e1"
        strokeWidth={1}
      />
      <circle cx={geom.studentInfoBox.x + 26} cy={geom.studentInfoBox.y + 144} r={7.5} fill="#0f172a" />
      <text
        x={geom.studentInfoBox.x + 40}
        y={geom.studentInfoBox.y + 148}
        fontSize={10.5}
        fontWeight={700}
        fill="#0f172a"
        fontFamily={fontStack}
      >
        Tô kín đậm hết ô tròn (bút chì 2B hoặc bút mực đậm)
      </text>
      <circle
        cx={geom.studentInfoBox.x + 332}
        cy={geom.studentInfoBox.y + 144}
        r={7.5}
        fill="#ffffff"
        stroke="#334155"
        strokeWidth={1.4}
      />
      <path
        d={`M ${geom.studentInfoBox.x + 327} ${geom.studentInfoBox.y + 139} L ${geom.studentInfoBox.x + 337} ${geom.studentInfoBox.y + 149} M ${geom.studentInfoBox.x + 337} ${geom.studentInfoBox.y + 139} L ${geom.studentInfoBox.x + 327} ${geom.studentInfoBox.y + 149}`}
        stroke="#dc2626"
        strokeWidth={1.6}
      />
      <text
        x={geom.studentInfoBox.x + 345}
        y={geom.studentInfoBox.y + 148}
        fontSize={10.5}
        fontWeight={600}
        fill="#475569"
        fontFamily={fontStack}
      >
        Không gạch chéo / tô mờ
      </text>

      {/* Teacher Score Summary Box */}
      <rect
        x={geom.scoreBox.x}
        y={geom.scoreBox.y}
        width={geom.scoreBox.w}
        height={geom.scoreBox.h}
        rx={6}
        fill="#ffffff"
        stroke="#0f172a"
        strokeWidth={1.4}
      />
      <line
        x1={geom.scoreBox.x}
        y1={geom.scoreBox.y + 26}
        x2={geom.scoreBox.x + geom.scoreBox.w}
        y2={geom.scoreBox.y + 26}
        stroke="#0f172a"
        strokeWidth={1.1}
      />
      {/* 4 vertical sub-columns for score recording */}
      {[1, 2, 3].map((k) => {
        const vx = geom.scoreBox.x + (geom.scoreBox.w / 4) * k;
        return (
          <line
            key={`sc-div-${k}`}
            x1={vx}
            y1={geom.scoreBox.y}
            x2={vx}
            y2={geom.scoreBox.y + geom.scoreBox.h}
            stroke="#94a3b8"
            strokeWidth={1}
          />
        );
      })}
      {['ĐIỂM PHẦN I', 'ĐIỂM PHẦN II', 'ĐIỂM TỰ LUẬN', 'TỔNG ĐIỂM'].map((lbl, idx) => (
        <text
          key={lbl}
          x={geom.scoreBox.x + (geom.scoreBox.w / 4) * (idx + 0.5)}
          y={geom.scoreBox.y + 17}
          fontSize={10}
          fontWeight={800}
          fill="#0f172a"
          textAnchor="middle"
          fontFamily={fontStack}
        >
          {lbl}
        </text>
      ))}
      <text
        x={geom.scoreBox.x + 10}
        y={geom.scoreBox.y + 88}
        fontSize={9}
        fill="#64748b"
        fontFamily={fontStack}
      >
        (Phần dành cho Giám khảo / Máy chấm OMR ghi điểm)
      </text>

      {/* SBD Grid */}
      <rect
        x={geom.sbdSection.boxX}
        y={geom.sbdSection.boxY}
        width={geom.sbdSection.boxW}
        height={geom.sbdSection.boxH}
        rx={6}
        fill="#ffffff"
        stroke="#0f172a"
        strokeWidth={1.5}
      />
      <rect
        x={geom.sbdSection.boxX}
        y={geom.sbdSection.boxY}
        width={geom.sbdSection.boxW}
        height={22}
        rx={5}
        fill="#0f172a"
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
              fill="#f8fafc"
              stroke="#475569"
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
                    stroke="#1e293b"
                    strokeWidth={1.35}
                  />
                  {!shouldFill && (
                    <text
                      x={b.cx}
                      y={b.cy + 3.3}
                      fontSize={9}
                      fontWeight={600}
                      fill="#7f8ea3"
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
        stroke="#0f172a"
        strokeWidth={1.5}
      />
      <rect
        x={geom.examCodeSection.boxX}
        y={geom.examCodeSection.boxY}
        width={geom.examCodeSection.boxW}
        height={22}
        rx={5}
        fill="#0f172a"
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
              fill="#f8fafc"
              stroke="#475569"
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
                    stroke="#1e293b"
                    strokeWidth={1.35}
                  />
                  {!shouldFill && (
                    <text
                      x={b.cx}
                      y={b.cy + 3.3}
                      fontSize={9}
                      fontWeight={600}
                      fill="#7f8ea3"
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
            fill="#0f172a"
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
                  stroke="#0f172a"
                  strokeWidth={1.4}
                />
                <rect
                  x={box.x}
                  y={box.y}
                  width={box.w}
                  height={26}
                  rx={4}
                  fill="#f1f5f9"
                  stroke="#0f172a"
                  strokeWidth={1}
                />
                <text
                  x={box.x + 18}
                  y={box.y + 17}
                  fontSize={10.5}
                  fontWeight={800}
                  fill="#0f172a"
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
                    fill="#0f172a"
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
                fill="#0f172a"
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
                    stroke="#1e293b"
                    strokeWidth={1.45}
                  />
                  <text
                    x={b.cx}
                    y={b.cy + 3.4}
                    fontSize={9.5}
                    fontWeight={600}
                    fill="#7f8ea3"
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
            fill="#0f172a"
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
                stroke="#0f172a"
                strokeWidth={1.4}
              />
              <rect
                x={block.boxX}
                y={block.boxY}
                width={block.boxW}
                height={26}
                rx={4}
                fill="#f1f5f9"
                stroke="#0f172a"
                strokeWidth={1}
              />
              <text
                x={block.boxX + 14}
                y={block.boxY + 17}
                fontSize={11.5}
                fontWeight={900}
                fill="#0f172a"
                fontFamily={fontStack}
              >
                Câu {block.questionNumber}
              </text>
              <text
                x={block.boxX + block.boxW * 0.48}
                y={block.boxY + 17}
                fontSize={11}
                fontWeight={800}
                fill="#0f172a"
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
                fill="#0f172a"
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
                    fill="#1e293b"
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
                        stroke="#1e293b"
                        strokeWidth={1.45}
                      />
                      <text
                        x={b.cx}
                        y={b.cy + 3.4}
                        fontSize={9.5}
                        fontWeight={600}
                        fill="#7f8ea3"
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

      {/* ==================== PART III: ESSAY ZONE ==================== */}
      {geom.part3Section.visible && (
        <g>
          <rect
            x={geom.part3Section.boxX}
            y={geom.part3Section.boxY}
            width={geom.part3Section.boxW}
            height={geom.part3Section.boxH}
            rx={6}
            fill="#ffffff"
            stroke="#0f172a"
            strokeWidth={1.4}
          />
          <rect
            x={geom.part3Section.boxX}
            y={geom.part3Section.boxY}
            width={geom.part3Section.boxW}
            height={26}
            rx={5}
            fill="#f1f5f9"
            stroke="#0f172a"
            strokeWidth={1}
          />
          <text
            x={geom.part3Section.boxX + 12}
            y={geom.part3Section.boxY + 17.5}
            fontSize={11.5}
            fontWeight={900}
            fill="#0f172a"
            fontFamily={fontStack}
          >
            PHẦN III. TỰ LUẬN (Thí sinh làm bài trực tiếp vào phần giấy dưới đây)
          </text>
          {essayLines.map((ly, idx) => (
            <line
              key={`essay-ln-${idx}`}
              x1={geom.part3Section.boxX + 14}
              y1={ly}
              x2={geom.part3Section.boxX + geom.part3Section.boxW - 14}
              y2={ly}
              stroke="#cbd5e1"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
          ))}
        </g>
      )}
    </svg>
  );
};
