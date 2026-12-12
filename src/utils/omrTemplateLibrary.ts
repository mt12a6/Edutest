import {
  OMRKeyVariant,
  OMROptionLetter,
  OMRShortAnswerKey,
  OMRSubKey,
  OMRTemplateConfig,
  OMRTemplatePresetId,
  OMRTrueFalseValue,
} from '../types/omr';
import { getCachedSchoolConfig } from '../services/schoolSettingsService';

export interface OMRTemplateLibraryPresetMeta {
  presetId: Exclude<OMRTemplatePresetId, 'custom'>;
  name: string;
  shortTag: string;
  description: string;
  summarySpecs: string;
  isOfficialReference: boolean;
  recommendedFor: string;
  accentColor: 'slate' | 'emerald' | 'indigo' | 'amber' | 'rose' | 'teal';
}

export const OMR_TEMPLATE_LIBRARY_PRESETS: OMRTemplateLibraryPresetMeta[] = [
  {
    presetId: 'official_thpt_2026',
    name: 'Phiếu tham khảo TN THPT năm 2026 (CV 1257/BGDĐT-QLCL)',
    shortTag: 'Chuẩn BGD 2026 · 2 màu Đen & Đỏ',
    description:
      'Mẫu tham khảo theo Phụ lục VI kèm Công văn 1257/BGDĐT-QLCL ngày 19/03/2026: 40 câu trắc nghiệm A/B/C/D, 8 câu Đúng/Sai (a,b,c,d), 6 câu Trả lời ngắn tô ký tự. Khổ 205–210 × 295–297 mm, định vị cách mép ≥ 4,5 mm.',
    summarySpecs: '40 TN + 8 Đ/S + 6 TL ngắn · SBD 6 số · Mã đề 3 số · A4 Đen & Đỏ',
    isOfficialReference: true,
    recommendedFor: 'Kỳ thi thử & kiểm tra theo chuẩn Tốt nghiệp THPT 2026',
    accentColor: 'rose',
  },
  {
    presetId: 'edutest_primary_thcs',
    name: 'Phiếu EduTest Tiểu học & THCS (Tùy chỉnh linh hoạt)',
    shortTag: 'Tiểu học & THCS · Tự luận',
    description:
      'Thiết kế gọn thoáng, cỡ chữ lớn phù hợp học sinh Tiểu học & THCS. Tự động điền tên trường mặc định, hỗ trợ Trắc nghiệm, Đúng/Sai, Trả lời ngắn và khu vực Tự luận.',
    summarySpecs: '16 TN + 2 Đ/S + 2 TL ngắn + Tự luận · SBD 4 số · Điểm định vị an toàn 6 mm',
    isOfficialReference: false,
    recommendedFor: 'Kiểm tra giữa kỳ / cuối kỳ khối Tiểu học & THCS',
    accentColor: 'teal',
  },
  {
    presetId: 'combined_3parts',
    name: 'Phiếu tổng hợp 3 dạng thức trắc nghiệm',
    shortTag: '3 phần chuẩn 2025–2026',
    description:
      'Cân đối cho đề kiểm tra định kỳ gồm đầy đủ cả 3 dạng thức mới: Trắc nghiệm 4 lựa chọn, Đúng/Sai và Trả lời ngắn (toán/lý/hóa).',
    summarySpecs: '24 TN + 4 Đ/S + 4 TL ngắn · SBD 4 số · A4',
    isOfficialReference: false,
    recommendedFor: 'Đề kiểm tra tổng hợp THPT & THCS chất lượng cao',
    accentColor: 'indigo',
  },
  {
    presetId: 'mc_only',
    name: 'Phiếu trắc nghiệm A / B / C / D',
    shortTag: 'Thuần Trắc nghiệm 40 câu',
    description:
      'Mẫu phiếu truyền thống chuyên dụng cho các bài kiểm tra 100% trắc nghiệm nhiều lựa chọn (tối đa 60 câu, mặc định 40 câu · 0,25đ/câu).',
    summarySpecs: '40 câu A/B/C/D · 0,25đ/câu · SBD 4 số · Dễ quét mọi camera',
    isOfficialReference: false,
    recommendedFor: 'Kiểm tra nhanh, thi trắc nghiệm Tiếng Anh, Tin học, KHXH',
    accentColor: 'emerald',
  },
  {
    presetId: 'mc_tf',
    name: 'Phiếu trắc nghiệm kết hợp Đúng / Sai',
    shortTag: 'A/B/C/D + Đúng/Sai',
    description:
      'Kết hợp Phần I (Trắc nghiệm 4 lựa chọn) và Phần II (Đúng/Sai 4 ý a, b, c, d theo thang điểm Bộ GD&ĐT).',
    summarySpecs: '20 TN + 4 Đ/S · SBD 4 số · Thang 10',
    isOfficialReference: false,
    recommendedFor: 'Kiểm tra 45 phút / 60 phút các môn Khoa học tự nhiên & Xã hội',
    accentColor: 'amber',
  },
  {
    presetId: 'mc_short',
    name: 'Phiếu trắc nghiệm kết hợp Trả lời ngắn',
    shortTag: 'A/B/C/D + Trả lời ngắn',
    description:
      'Kết hợp Phần I (Trắc nghiệm 4 lựa chọn) và Phần III (Trả lời ngắn tô ô ký tự -, ., 0–9 chống đoán mò).',
    summarySpecs: '16 TN + 6 TL ngắn · SBD 4 số · Chống khoanh bừa',
    isOfficialReference: false,
    recommendedFor: 'Toán, Vật lí, Hóa học, Sinh học',
    accentColor: 'slate',
  },
];

function buildSampleP1Keys(count: number): Record<number, OMROptionLetter> {
  const letters: OMROptionLetter[] = ['A', 'B', 'C', 'D'];
  const keys: Record<number, OMROptionLetter> = {};
  for (let i = 1; i <= count; i++) {
    keys[i] = letters[(i - 1) % 4];
  }
  return keys;
}

function buildSampleP2Keys(count: number): Record<number, Record<OMRSubKey, OMRTrueFalseValue>> {
  const patterns: Array<Record<OMRSubKey, OMRTrueFalseValue>> = [
    { a: 'Đ', b: 'S', c: 'Đ', d: 'S' },
    { a: 'S', b: 'Đ', c: 'Đ', d: 'S' },
    { a: 'Đ', b: 'Đ', c: 'S', d: 'S' },
    { a: 'S', b: 'S', c: 'Đ', d: 'Đ' },
  ];
  const keys: Record<number, Record<OMRSubKey, OMRTrueFalseValue>> = {};
  for (let i = 1; i <= count; i++) {
    keys[i] = { ...patterns[(i - 1) % patterns.length] };
  }
  return keys;
}

function buildSampleP3ShortKeys(count: number, maxChars = 4): Record<number, OMRShortAnswerKey> {
  const samples = ['12', '-2.5', '0.75', '125', '3.14', '-8'];
  const keys: Record<number, OMRShortAnswerKey> = {};
  for (let i = 1; i <= count; i++) {
    const val = samples[(i - 1) % samples.length];
    keys[i] = {
      acceptableAnswers: [val, val.replace('.', ',')],
      dataType: val.startsWith('-') ? 'negative' : val.includes('.') ? 'decimal' : 'integer',
      scoringMode: 'acceptable_list',
      maxChars,
    };
  }
  return keys;
}

function makeDefaultVariants(
  p1Count: number,
  p2Count: number,
  p3ShortCount: number,
  shortChars = 4
): OMRKeyVariant[] {
  const baseP1 = buildSampleP1Keys(p1Count);
  const baseP2 = buildSampleP2Keys(p2Count);
  const baseP3 = buildSampleP3ShortKeys(p3ShortCount, shortChars);
  const letters: OMROptionLetter[] = ['A', 'B', 'C', 'D'];

  return ['101', '102'].map((code, idx) => ({
    code,
    part1Keys:
      idx === 0
        ? { ...baseP1 }
        : Object.fromEntries(
            Object.entries(baseP1).map(([q, opt]) => [
              Number(q),
              letters[(letters.indexOf(opt) + 1) % 4],
            ])
          ),
    part2Keys: { ...baseP2 },
    part3ShortKeys: { ...baseP3 },
  }));
}

export function createTemplateFromLibraryPreset(
  presetId: Exclude<OMRTemplatePresetId, 'custom'>
): OMRTemplateConfig {
  const now = new Date().toISOString();
  const schoolCfg = getCachedSchoolConfig();
  const idSuffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

  switch (presetId) {
    case 'official_thpt_2026':
      return {
        id: `omr_tpl_2026_${idSuffix}`,
        schemaVersion: 2,
        templatePresetId: 'official_thpt_2026',
        isOfficialReference: true,
        templateVersion: 'v1.0',
        coordinateVersion: '2026-bgddt-cv1257',
        versionNote: 'Mẫu tham khảo Phụ lục VI kèm Công văn 1257/BGDĐT-QLCL ngày 19/03/2026',
        title: 'Phiếu TLTN Tốt nghiệp THPT 2026 (Tham khảo CV 1257)',
        schoolName: schoolCfg.schoolName.toUpperCase(),
        subjectName: 'Toán / Khoa học',
        grade: '12',
        fontFamily: 'Arial',
        sbdDigits: 6,
        examCodeDigits: 3,
        part1Count: 40,
        part1TotalScore: Number((40 * schoolCfg.defaultMultipleChoicePoints).toFixed(2)),
        part2Count: 8,
        part2TotalScore: 8,
        part2ScoringMode: 'moet_2025',
        part3ShortCount: 6,
        part3ShortTotalScore: 3,
        includePart3Essay: false,
        part3MaxScore: 0,
        sheetLayout: {
          paperSize: 'A4',
          style: 'standard',
          density: 'compact',
          part1Cols: 5,
          shortBoxChars: 4,
          showEssaySection: false,
          showScoreBox: true,
          showSignature: true,
          showBubbleGuide: true,
          fiducialInsetMm: 5.5,
          fiducialSizeMm: 8.4,
          colorTheme: 'black_red',
          paperSpecNote:
            'Quy cách tham khảo CV 1257/BGDĐT-QLCL: 205–210 × 295–297 mm · Giấy 100–120 g/m² · Trắng sáng 92–95% · Định vị cách mép ≥ 4,5 mm',
          showPrintSafeGuide: false,
        },
        examCodes: makeDefaultVariants(40, 8, 6, 4),
        createdAt: now,
        updatedAt: now,
      };

    case 'edutest_primary_thcs':
      return {
        id: `omr_tpl_thcs_${idSuffix}`,
        schemaVersion: 2,
        templatePresetId: 'edutest_primary_thcs',
        isOfficialReference: false,
        templateVersion: 'v1.0',
        coordinateVersion: 'edutest-v2-primary-thcs',
        versionNote: 'Mẫu EduTest tối ưu chữ lớn và ô tô thoáng cho Tiểu học & THCS',
        title: 'Kiểm tra định kỳ Tiểu học & THCS',
        schoolName: schoolCfg.schoolName.toUpperCase(),
        subjectName: 'Toán học',
        grade: '7',
        fontFamily: schoolCfg.defaultFontFamily,
        sbdDigits: 4,
        examCodeDigits: 3,
        part1Count: 16,
        part1TotalScore: 4,
        part2Count: 2,
        part2TotalScore: 2,
        part2ScoringMode: 'moet_2025',
        part3ShortCount: 2,
        part3ShortTotalScore: 1,
        includePart3Essay: true,
        part3MaxScore: 3,
        sheetLayout: {
          paperSize: 'A4',
          style: 'standard',
          density: 'comfortable',
          part1Cols: 4,
          shortBoxChars: 4,
          showEssaySection: true,
          showScoreBox: true,
          showSignature: false,
          showBubbleGuide: true,
          fiducialInsetMm: 6.0,
          fiducialSizeMm: 8.4,
          colorTheme: 'black',
          showPrintSafeGuide: false,
        },
        examCodes: makeDefaultVariants(16, 2, 2, 4),
        createdAt: now,
        updatedAt: now,
      };

    case 'combined_3parts':
      return {
        id: `omr_tpl_3p_${idSuffix}`,
        schemaVersion: 2,
        templatePresetId: 'combined_3parts',
        isOfficialReference: false,
        templateVersion: 'v1.0',
        coordinateVersion: 'edutest-v2-3parts',
        title: 'Phiếu tổng hợp 3 dạng thức trắc nghiệm',
        schoolName: schoolCfg.schoolName.toUpperCase(),
        subjectName: 'Toán học',
        grade: '12',
        fontFamily: schoolCfg.defaultFontFamily,
        sbdDigits: 4,
        examCodeDigits: 3,
        part1Count: 24,
        part1TotalScore: 6,
        part2Count: 4,
        part2TotalScore: 4,
        part2ScoringMode: 'moet_2025',
        part3ShortCount: 4,
        part3ShortTotalScore: 2,
        includePart3Essay: false,
        part3MaxScore: 0,
        sheetLayout: {
          paperSize: 'A4',
          style: 'minimal',
          density: 'compact',
          part1Cols: 4,
          shortBoxChars: 4,
          showEssaySection: false,
          showScoreBox: true,
          showSignature: false,
          showBubbleGuide: true,
          fiducialInsetMm: 5.5,
          fiducialSizeMm: 8.4,
          colorTheme: 'black',
        },
        examCodes: makeDefaultVariants(24, 4, 4, 4),
        createdAt: now,
        updatedAt: now,
      };

    case 'mc_only':
      return {
        id: `omr_tpl_mc_${idSuffix}`,
        schemaVersion: 2,
        templatePresetId: 'mc_only',
        isOfficialReference: false,
        templateVersion: 'v1.0',
        coordinateVersion: 'edutest-v2-mc',
        title: 'Phiếu trắc nghiệm A/B/C/D (40 câu)',
        schoolName: schoolCfg.schoolName.toUpperCase(),
        subjectName: 'Tiếng Anh',
        grade: '10',
        fontFamily: schoolCfg.defaultFontFamily,
        sbdDigits: 4,
        examCodeDigits: 3,
        part1Count: 40,
        part1TotalScore: Number((40 * schoolCfg.defaultMultipleChoicePoints).toFixed(2)),
        part2Count: 0,
        part2TotalScore: 0,
        part2ScoringMode: 'moet_2025',
        part3ShortCount: 0,
        part3ShortTotalScore: 0,
        includePart3Essay: false,
        part3MaxScore: 0,
        sheetLayout: {
          paperSize: 'A4',
          style: 'standard',
          density: 'comfortable',
          part1Cols: 5,
          shortBoxChars: 4,
          showEssaySection: false,
          showScoreBox: true,
          showSignature: true,
          showBubbleGuide: true,
          fiducialInsetMm: 5.5,
          fiducialSizeMm: 8.4,
          colorTheme: 'black',
        },
        examCodes: makeDefaultVariants(40, 0, 0, 4),
        createdAt: now,
        updatedAt: now,
      };

    case 'mc_tf':
      return {
        id: `omr_tpl_mctf_${idSuffix}`,
        schemaVersion: 2,
        templatePresetId: 'mc_tf',
        isOfficialReference: false,
        templateVersion: 'v1.0',
        coordinateVersion: 'edutest-v2-mctf',
        title: 'Phiếu Trắc nghiệm & Đúng/Sai',
        schoolName: schoolCfg.schoolName.toUpperCase(),
        subjectName: 'Khoa học tự nhiên',
        grade: '9',
        fontFamily: schoolCfg.defaultFontFamily,
        sbdDigits: 4,
        examCodeDigits: 3,
        part1Count: 20,
        part1TotalScore: 5,
        part2Count: 4,
        part2TotalScore: 5,
        part2ScoringMode: 'moet_2025',
        part3ShortCount: 0,
        part3ShortTotalScore: 0,
        includePart3Essay: false,
        part3MaxScore: 0,
        sheetLayout: {
          paperSize: 'A4',
          style: 'minimal',
          density: 'comfortable',
          part1Cols: 4,
          shortBoxChars: 4,
          showEssaySection: false,
          showScoreBox: true,
          showSignature: false,
          showBubbleGuide: true,
          fiducialInsetMm: 5.5,
          fiducialSizeMm: 8.4,
          colorTheme: 'black',
        },
        examCodes: makeDefaultVariants(20, 4, 0, 4),
        createdAt: now,
        updatedAt: now,
      };

    case 'mc_short':
    default:
      return {
        id: `omr_tpl_mcs_${idSuffix}`,
        schemaVersion: 2,
        templatePresetId: 'mc_short',
        isOfficialReference: false,
        templateVersion: 'v1.0',
        coordinateVersion: 'edutest-v2-mcshort',
        title: 'Phiếu Trắc nghiệm & Trả lời ngắn',
        schoolName: schoolCfg.schoolName.toUpperCase(),
        subjectName: 'Toán học',
        grade: '11',
        fontFamily: schoolCfg.defaultFontFamily,
        sbdDigits: 4,
        examCodeDigits: 3,
        part1Count: 16,
        part1TotalScore: 4,
        part2Count: 0,
        part2TotalScore: 0,
        part2ScoringMode: 'moet_2025',
        part3ShortCount: 6,
        part3ShortTotalScore: 6,
        includePart3Essay: false,
        part3MaxScore: 0,
        sheetLayout: {
          paperSize: 'A4',
          style: 'minimal',
          density: 'comfortable',
          part1Cols: 4,
          shortBoxChars: 4,
          showEssaySection: false,
          showScoreBox: true,
          showSignature: false,
          showBubbleGuide: true,
          fiducialInsetMm: 5.5,
          fiducialSizeMm: 8.4,
          colorTheme: 'black',
        },
        examCodes: makeDefaultVariants(16, 0, 6, 4),
        createdAt: now,
        updatedAt: now,
      };
  }
}

/**
 * Clones any template (especially Official Reference 2026) into an editable custom template,
 * explicitly clearing `isOfficialReference` so an edited layout can never be mislabeled as official.
 */
export function cloneTemplateAsCustom(
  source: OMRTemplateConfig,
  customTitle?: string
): OMRTemplateConfig {
  const now = new Date().toISOString();
  const idSuffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const baseTitle = source.title.replace(/\s*\(Tham khảo CV 1257\)/gi, '').trim();

  return {
    ...JSON.parse(JSON.stringify(source)),
    id: `omr_tpl_custom_${idSuffix}`,
    templatePresetId: 'custom',
    isOfficialReference: false,
    templateVersion: 'v1.0-custom',
    coordinateVersion: `edutest-custom-${idSuffix}`,
    versionNote: source.isOfficialReference
      ? `Nhân bản tùy chỉnh từ "${source.title}"`
      : `Nhân bản từ "${source.title}"`,
    title: customTitle || `${baseTitle} (Bản tùy chỉnh)`,
    linkedExamId: undefined,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Creates a new versioned copy of a template without overwriting historical templates/results.
 */
export function createNewTemplateVersion(
  source: OMRTemplateConfig,
  versionNote?: string
): OMRTemplateConfig {
  const now = new Date().toISOString();
  const idSuffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const currentMatch = (source.templateVersion || 'v1.0').match(/v(\d+)/i);
  const nextMajor = currentMatch ? parseInt(currentMatch[1], 10) + 1 : 2;
  const nextVer = `v${nextMajor}.0`;
  const cleanTitle = source.title.replace(/\s*\(v\d+\.\d+\)$/i, '').trim();

  return {
    ...JSON.parse(JSON.stringify(source)),
    id: `omr_tpl_v${nextMajor}_${idSuffix}`,
    isOfficialReference: false,
    templatePresetId: source.isOfficialReference ? 'custom' : source.templatePresetId || 'custom',
    templateVersion: nextVer,
    coordinateVersion: `coord-${nextVer}-${idSuffix}`,
    versionNote: versionNote || `Phiên bản ${nextVer} tạo từ ${source.templateVersion || 'v1.0'}`,
    title: `${cleanTitle} (${nextVer})`,
    createdAt: now,
    updatedAt: now,
  };
}
