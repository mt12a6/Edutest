import * as XLSX from 'xlsx';
import { OMRGradedRecord, OMRTemplateConfig } from '../types/omr';

function sanitizeFileSlug(text: string): string {
  return (text || 'OMR_Ket_Qua')
    .replace(/[^a-zA-Z0-9à-ỹÀ-Ỹ\s-_]/g, '')
    .trim()
    .replace(/\s+/g, '_');
}

function buildClassSummaryRows(records: OMRGradedRecord[]) {
  const byClass = new Map<string, OMRGradedRecord[]>();
  for (const r of records) {
    const cls = (r.className || 'Chưa phân lớp').trim();
    if (!byClass.has(cls)) byClass.set(cls, []);
    byClass.get(cls)!.push(r);
  }

  return Array.from(byClass.entries())
    .sort(([a], [b]) => a.localeCompare(b, 'vi'))
    .map(([className, list], idx) => {
      const scores = list.map((x) => x.totalScore);
      const sum = scores.reduce((a, b) => a + b, 0);
      const avg = list.length > 0 ? Number((sum / list.length).toFixed(2)) : 0;
      const max = list.length > 0 ? Math.max(...scores) : 0;
      const min = list.length > 0 ? Math.min(...scores) : 0;

      const pct = (r: OMRGradedRecord) => (r.maxScore > 0 ? (r.totalScore / r.maxScore) * 10 : r.totalScore);
      const gioi = list.filter((r) => pct(r) >= 8.0).length;
      const kha = list.filter((r) => pct(r) >= 6.5 && pct(r) < 8.0).length;
      const tb = list.filter((r) => pct(r) >= 5.0 && pct(r) < 6.5).length;
      const yeu = list.filter((r) => pct(r) < 5.0).length;
      const needReview = list.filter((r) => r.needsReview).length;

      return {
        'STT': idx + 1,
        'Lớp': className,
        'Số bài đã chấm': list.length,
        'Điểm trung bình': avg,
        'Điểm cao nhất': max,
        'Điểm thấp nhất': min,
        'Giỏi (>= 80%)': gioi,
        'Khá (65% - <80%)': kha,
        'Trung bình (50% - <65%)': tb,
        'Chưa đạt (< 50%)': yeu,
        'Phiếu cần GV kiểm tra': needReview,
      };
    });
}

function buildClassRosterRows(records: OMRGradedRecord[]) {
  const sorted = [...records].sort((a, b) => {
    const c = (a.className || '').localeCompare(b.className || '', 'vi');
    if (c !== 0) return c;
    const s = (a.sbd || '').localeCompare(b.sbd || '', 'vi');
    if (s !== 0) return s;
    return (a.studentName || '').localeCompare(b.studentName || '', 'vi');
  });

  return sorted.map((r, idx) => ({
    'STT': idx + 1,
    'Số báo danh': r.sbd || '',
    'Họ và tên học sinh': r.studentName || '',
    'Lớp': r.className || '',
    'Mã đề': r.examCode || '',
    'Điểm Phần I (TN)': r.part1Score,
    'Điểm Phần II (Đ/S)': r.part2Score,
    'Điểm Trả lời ngắn': r.part3ShortScore || 0,
    'Điểm Tự luận': r.part3EssayScore,
    'Tổng điểm': r.totalScore,
    'Thang điểm': r.maxScore,
    'Số ý/câu đúng': r.correctCount,
    'Sai': r.wrongCount,
    'Bỏ trống': r.blankCount,
    'Tô nhiều': r.multipleCount,
    'Tô mờ / Cần KT': r.ambiguousCount,
    'Trạng thái': r.needsReview ? 'CẦN KIỂM TRA' : 'Đã xác nhận',
    'Giáo viên chấm': r.gradedBy || '',
    'Thời gian chấm': r.createdAt ? new Date(r.createdAt).toLocaleString('vi-VN') : '',
    'Ghi chú': r.notes || '',
  }));
}

function buildStudentDetailedQuestionRows(records: OMRGradedRecord[], template?: OMRTemplateConfig | null) {
  const maxP1 = Math.max(
    template?.part1Count || 0,
    ...records.map((r) => r.part1Results.length)
  );
  const maxP2 = Math.max(
    template?.part2Count || 0,
    ...records.map((r) => r.part2Results.length)
  );
  const maxP3Short = Math.max(
    template?.part3ShortCount || 0,
    ...records.map((r) => r.part3ShortResults?.length || 0)
  );

  return records.map((r, idx) => {
    const row: Record<string, any> = {
      'STT': idx + 1,
      'SBD': r.sbd || '',
      'Họ và tên': r.studentName || '',
      'Lớp': r.className || '',
      'Mã đề': r.examCode || '',
      'Tổng điểm': r.totalScore,
      'Phần I': r.part1Score,
      'Phần II': r.part2Score,
      'Trả lời ngắn': r.part3ShortScore || 0,
      'Tự luận': r.part3EssayScore,
      'Trạng thái': r.needsReview ? 'CẦN KIỂM TRA' : 'Hoàn thành',
    };

    for (let q = 1; q <= maxP1; q++) {
      const item = r.part1Results.find((x) => x.questionNumber === q);
      if (!item) {
        row[`P1_C${q}`] = '';
      } else if (item.status === 'correct') {
        row[`P1_C${q}`] = `${item.selectedOption} (Đúng)`;
      } else if (item.status === 'wrong') {
        row[`P1_C${q}`] = `${item.selectedOption} (Sai - ĐA:${item.correctOption || '?'})`;
      } else if (item.status === 'blank') {
        row[`P1_C${q}`] = 'Trống';
      } else if (item.status === 'multiple') {
        row[`P1_C${q}`] = `Tô nhiều (${item.reading.candidates.join(',')})`;
      } else if (item.status === 'ambiguous') {
        row[`P1_C${q}`] = 'CẦN KIỂM TRA';
      } else {
        row[`P1_C${q}`] = item.selectedOption || '';
      }
    }

    for (let q = 1; q <= maxP2; q++) {
      const block = r.part2Results.find((x) => x.questionNumber === q);
      if (!block) {
        row[`P2_C${q}`] = '';
      } else {
        const subStr = (['a', 'b', 'c', 'd'] as const)
          .map((sk) => {
            const it = block.items[sk];
            if (!it) return `${sk}:-`;
            const val = it.selectedValue || (it.status === 'ambiguous' ? '?' : it.status === 'multiple' ? '##' : '-');
            const mark = it.status === 'correct' ? '✓' : it.status === 'wrong' ? '✗' : '';
            return `${sk}:${val}${mark}`;
          })
          .join(' | ');
        row[`P2_C${q}`] = `${subStr} (${block.earnedPoints}đ)`;
      }
    }

    for (let q = 1; q <= maxP3Short; q++) {
      const sr = r.part3ShortResults?.find((x) => x.questionNumber === q);
      if (!sr) {
        row[`TLN_C${q}`] = '';
      } else if (sr.status === 'correct') {
        row[`TLN_C${q}`] = `${sr.enteredAnswer} (Đúng)`;
      } else if (sr.status === 'wrong') {
        row[`TLN_C${q}`] = `${sr.enteredAnswer} (Sai - ĐA:${sr.acceptableAnswers[0] || '?'})`;
      } else if (sr.status === 'blank') {
        row[`TLN_C${q}`] = 'Trống';
      } else if (sr.status === 'manual_pending') {
        row[`TLN_C${q}`] = `${sr.enteredAnswer} (Chấm tay)`;
      } else if (sr.status === 'ambiguous' || sr.status === 'multiple') {
        row[`TLN_C${q}`] = `${sr.enteredAnswer || '?'} (CẦN KIỂM TRA)`;
      } else {
        row[`TLN_C${q}`] = sr.enteredAnswer || '';
      }
    }

    return row;
  });
}

export function exportOMRMultiClassWorkbook(
  records: OMRGradedRecord[],
  template?: OMRTemplateConfig | null
) {
  if (records.length === 0) return;
  const wb = XLSX.utils.book_new();

  const summaryRows = buildClassSummaryRows(records);
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 16 },
    { wch: 20 },
    { wch: 18 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Tong_Hop_Nhieu_Lop');

  const rosterRows = buildClassRosterRows(records);
  const wsRoster = XLSX.utils.json_to_sheet(rosterRows);
  wsRoster['!cols'] = [
    { wch: 6 },
    { wch: 14 },
    { wch: 24 },
    { wch: 12 },
    { wch: 10 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 8 },
    { wch: 10 },
    { wch: 10 },
    { wch: 16 },
    { wch: 16 },
    { wch: 20 },
    { wch: 20 },
    { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(wb, wsRoster, 'Bang_Diem_Theo_Lop');

  const detailRows = buildStudentDetailedQuestionRows(records, template);
  const wsDetail = XLSX.utils.json_to_sheet(detailRows);
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Chi_Tiet_Tung_Hoc_Sinh');

  const baseName = sanitizeFileSlug(template?.title || 'OMR_Tong_Hop');
  XLSX.writeFile(wb, `OMR_Tong_Hop_${baseName}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportOMRSingleClassExcel(
  records: OMRGradedRecord[],
  className: string,
  template?: OMRTemplateConfig | null
) {
  const filtered = records.filter((r) => (r.className || 'Chưa phân lớp').trim() === className.trim());
  if (filtered.length === 0) return;

  const wb = XLSX.utils.book_new();
  const rosterRows = buildClassRosterRows(filtered);
  const wsRoster = XLSX.utils.json_to_sheet(rosterRows);
  XLSX.utils.book_append_sheet(wb, wsRoster, `Lop_${sanitizeFileSlug(className).slice(0, 22)}`);

  const detailRows = buildStudentDetailedQuestionRows(filtered, template);
  const wsDetail = XLSX.utils.json_to_sheet(detailRows);
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Chi_Tiet_Tung_Cau');

  const baseName = sanitizeFileSlug(template?.title || 'OMR');
  XLSX.writeFile(
    wb,
    `OMR_Lop_${sanitizeFileSlug(className)}_${baseName}_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export function exportOMRStudentDetailsExcel(
  records: OMRGradedRecord[],
  template?: OMRTemplateConfig | null
) {
  if (records.length === 0) return;
  const wb = XLSX.utils.book_new();
  const detailRows = buildStudentDetailedQuestionRows(records, template);
  const ws = XLSX.utils.json_to_sheet(detailRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Chi_Tiet_Hoc_Sinh');
  const baseName = sanitizeFileSlug(template?.title || 'OMR');
  XLSX.writeFile(wb, `OMR_Chi_Tiet_HS_${baseName}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
