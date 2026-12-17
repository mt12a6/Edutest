export type OMROptionLetter = 'A' | 'B' | 'C' | 'D';
export type OMRTrueFalseValue = 'Đ' | 'S';
export type OMRSubKey = 'a' | 'b' | 'c' | 'd';

export type OMRPart2ScoringMode = 'moet_2025' | 'equal';
export type OMRSheetFontFamily = 'Arial' | 'Times New Roman';
export type OMRSheetColorTheme = 'black' | 'black_red';

export type OMRShortAnswerDataType = 'integer' | 'negative' | 'decimal' | 'short_text' | 'pattern';
export type OMRShortAnswerScoringMode = 'exact_key' | 'acceptable_list' | 'numeric_tolerance' | 'manual';

export interface OMRShortAnswerKey {
  acceptableAnswers: string[];
  dataType?: OMRShortAnswerDataType;
  scoringMode?: OMRShortAnswerScoringMode;
  maxChars?: number;
  tolerance?: number;
  caseSensitive?: boolean;
  points?: number;
}

export type OMRTemplatePresetId =
  | 'mc_only'
  | 'mc_tf'
  | 'mc_short'
  | 'combined_3parts'
  | 'official_thpt_2026'
  | 'edutest_primary_thcs'
  | 'custom';

export interface OMRSheetLayoutConfig {
  paperSize?: 'A4' | 'A5';
  style?: 'minimal' | 'standard';
  density?: 'compact' | 'comfortable';
  part1Cols?: 2 | 4 | 5;
  shortBoxChars?: number;
  showEssaySection?: boolean;
  showScoreBox?: boolean;
  showSignature?: boolean;
  showBubbleGuide?: boolean;
  /** Minimum outer edge clearance (mm) from paper edge to fiducial outer border. Must be >= 4.5mm (default 5.5mm). */
  fiducialInsetMm?: number;
  /** Fiducial outer square size in mm (default 8.4mm = ~40px on canonical 1000x1414 A4 canvas). */
  fiducialSizeMm?: number;
  /** Standard black-only or Official 2026 two-color black & red theme */
  colorTheme?: OMRSheetColorTheme;
  /** Paper physical spec annotation rendered on official/printed templates */
  paperSpecNote?: string;
  /** Preview-only visual print safety margin overlay */
  showPrintSafeGuide?: boolean;
}

export interface OMRKeyVariant {
  code: string; // e.g. '101', '102', '103'
  part1Keys: Record<number, OMROptionLetter>; // 1..part1Count -> 'A'|'B'|'C'|'D'
  part2Keys: Record<number, Record<OMRSubKey, OMRTrueFalseValue>>; // 1..part2Count -> { a: 'Đ'|'S', ... }
  part3ShortKeys?: Record<number, OMRShortAnswerKey>; // 1..part3ShortCount -> short answer config
}

export interface OMRTemplateConfig {
  id: string;
  schemaVersion?: 1 | 2;
  templatePresetId?: OMRTemplatePresetId;
  isOfficialReference?: boolean;
  templateVersion?: string;
  coordinateVersion?: string;
  versionNote?: string;
  title: string;
  schoolName: string;
  subjectName: string;
  grade: string;
  durationMinutes?: number;
  examSessionLabel?: string;
  linkedExamId?: string;
  fontFamily?: OMRSheetFontFamily;
  sbdDigits: 4 | 6;
  examCodeDigits: 3;
  part1Count: number; // 0..60
  part1TotalScore: number; // e.g. 6.0 or 10.0
  part2Count: number; // 0..8
  part2TotalScore: number; // e.g. 4.0 or 0.0
  part2ScoringMode: OMRPart2ScoringMode;
  part3ShortCount?: number; // 0..8
  part3ShortTotalScore?: number; // e.g. 3.0 or 0.0
  includePart3Essay: boolean;
  part3MaxScore: number; // e.g. 0..10
  essayPromptNote?: string;
  sheetLayout?: OMRSheetLayoutConfig;
  examCodes: OMRKeyVariant[];
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type OMRCellReadState = 'selected' | 'blank' | 'multiple' | 'ambiguous';

export interface OMRBubbleMeasurement {
  label: string;
  cx: number;
  cy: number;
  r: number;
  fillScore: number; // 0 (pure paper) .. 1 (solid ink)
  coreDarkRatio: number; // fraction of core pixels darkened
}

export interface OMRRowReading<T extends string> {
  state: OMRCellReadState;
  value: T | null;
  candidates: T[]; // filled/marginal candidates when multiple or ambiguous
  confidence: number; // 0..1
  bubbles: OMRBubbleMeasurement[];
  reason?: string;
}

export type OMRQuestionGradeStatus =
  | 'correct'
  | 'wrong'
  | 'blank'
  | 'multiple'
  | 'ambiguous'
  | 'no_key';

export interface OMRPart1QuestionResult {
  questionNumber: number;
  reading: OMRRowReading<OMROptionLetter>;
  selectedOption: OMROptionLetter | null; // final teacher-confirmed or auto-detected value
  correctOption?: OMROptionLetter;
  status: OMRQuestionGradeStatus;
  earnedPoints: number;
  maxPoints: number;
}

export interface OMRPart2SubItemResult {
  subKey: OMRSubKey;
  reading: OMRRowReading<OMRTrueFalseValue>;
  selectedValue: OMRTrueFalseValue | null;
  correctValue?: OMRTrueFalseValue;
  status: OMRQuestionGradeStatus;
}

export interface OMRPart2QuestionResult {
  questionNumber: number;
  items: Record<OMRSubKey, OMRPart2SubItemResult>;
  matchedSubCount: number;
  earnedPoints: number;
  maxPoints: number;
  hasAmbiguousOrMultiple: boolean;
}

export interface OMRPart3ShortReading {
  questionNumber: number;
  columns: OMRRowReading<string>[]; // per character column ('-', '.', '0'..'9')
  recognizedText: string; // e.g. '-12.5' or '' if blank
  rawChars: string[];
  state: OMRCellReadState;
  confidence: number;
  needsManualReview: boolean;
  reason?: string;
}

export interface OMRPart3ShortQuestionResult {
  questionNumber: number;
  reading: OMRPart3ShortReading;
  enteredAnswer: string;
  acceptableAnswers: string[];
  dataType?: OMRShortAnswerDataType;
  scoringMode?: OMRShortAnswerScoringMode;
  status: 'correct' | 'wrong' | 'blank' | 'ambiguous' | 'multiple' | 'manual_pending' | 'no_key';
  earnedPoints: number;
  maxPoints: number;
}

export interface OMRImageQuality {
  meanBrightness: number; // 0..255
  contrastSpread: number; // stddev / range
  blurScore: number; // laplacian edge sharpness
  skewRatio: number; // perspective distortion indicator 0..1
  isTooDark: boolean;
  isTooBright: boolean;
  isBlurry: boolean;
  isSkewed: boolean;
  warnings: string[];
}

export interface OMRScanAnalysis {
  detected: boolean;
  sheetFormat?: 'bullseye_omr' | 'ai_sheet_16';
  orientation: '0' | '90' | '180' | '270';
  detectedSchemaVersion?: 1 | 2;
  detectedPart1Cols?: 2 | 4 | 5;
  imageWidth: number;
  imageHeight: number;
  quadCorners: Array<{ x: number; y: number }> | null; // TL, TR, BR, BL in source frame coords
  markerCentersFound: number;
  quality: OMRImageQuality;
  sbdDigits: OMRRowReading<string>[];
  sbdValue: string;
  sbdNeedsReview: boolean;
  examCodeDigits: OMRRowReading<string>[];
  examCodeValue: string;
  examCodeNeedsReview: boolean;
  part1Readings: Record<number, OMRRowReading<OMROptionLetter>>;
  part2Readings: Record<number, Record<OMRSubKey, OMRRowReading<OMRTrueFalseValue>>>;
  part3ShortReadings?: Record<number, OMRPart3ShortReading>;
  customGeometry?: unknown;
  warningCodes?: string[];
  cleanWarpedDataUrl?: string; // un-annotated canonical 1000x1414 rectified grayscale preview
  warpedPreviewDataUrl?: string; // canonical 1000x1414 rectified preview or compressed original
  annotatedOverlayDataUrl?: string;
  failureReason?: string;
  processingMs: number;
}

export interface OMRGradedRecord {
  id: string;
  templateId: string;
  templateTitle: string;
  examId?: string;
  studentName: string;
  sbd: string;
  className: string;
  examCode: string;
  part1Results: OMRPart1QuestionResult[];
  part2Results: OMRPart2QuestionResult[];
  part3ShortResults?: OMRPart3ShortQuestionResult[];
  part1Score: number;
  part1Max: number;
  part2Score: number;
  part2Max: number;
  part3ShortScore?: number;
  part3ShortMax?: number;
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
  hasImage: boolean;
  gradingMode?: 'omr_camera' | 'manual_sheet';
  gradedBy: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OMRSheetImageRecord {
  id: string;
  resultId: string;
  templateId: string;
  imageDataUrl: string;
  width: number;
  height: number;
  createdAt: string;
}

export type OMRBatchSourceType = 'folder' | 'images' | 'pdf' | 'google_drive';

export type OMRBatchItemStatus =
  | 'pending'
  | 'processing'
  | 'graded'
  | 'needs_review'
  | 'error'
  | 'saved';

export interface OMRBatchQueueItem {
  id: string;
  index: number;
  fileName: string;
  relativePath?: string;
  pageNumber: number;
  totalPages: number;
  sourceType: OMRBatchSourceType;
  mimeType?: string;
  fileSize?: number;
  driveFileId?: string;
  localFile?: File;
  status: OMRBatchItemStatus;
  errorMessage?: string;
  reviewReasons: string[];
  isBlankPage?: boolean;
  isNonOMRPage?: boolean;
  analysis?: OMRScanAnalysis;
  sbd: string;
  studentName: string;
  className: string;
  examCode: string;
  part1Edits: Record<number, OMROptionLetter | null>;
  part2Edits: Record<number, Record<OMRSubKey, OMRTrueFalseValue | null>>;
  part3ShortEdits?: Record<number, string>;
  part3Score: number;
  notes: string;
  gradedRecord?: OMRGradedRecord;
  previewImage?: { dataUrl: string; width: number; height: number } | null;
  duplicateOfRecordId?: string;
}

