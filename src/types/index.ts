export type UserRole = 'admin' | 'teacher' | 'student';
export type UserStatus = 'active' | 'disabled';

export interface UserProfile {
  id: string;
  email: string;
  username?: string;
  password?: string; // Stored for school bulk imported accounts
  displayName: string;
  photoURL?: string;
  role: UserRole;
  status: UserStatus;
  classIds?: string[];
  className?: string;
  sbd?: string; // Số báo danh 4 chữ số duy nhất toàn trường (ví dụ: 6101..9327)
  grade?: string; // Khối lớp: "6", "7", "8", "9"
  stt?: number; // Số thứ tự trong lớp
  studentCode?: string; // Mã học sinh định danh
  plickersLabel?: string; // Nhãn chuẩn Plickers: "SBD - Họ và tên (Lớp)"
  currentSessionId?: string; // Token of currently active session to enforce 1 active login
  createdAt: string;
  updatedAt?: string;
}

export interface SchoolClass {
  id: string;
  name: string; // e.g. "10A1", "12 Chuyên Toán"
  grade: string; // e.g. "10", "11", "12"
  schoolYear: string; // e.g. "2024 - 2025"
  teacherIds?: string[];
  description?: string;
  studentCount: number;
  isHidden?: boolean;
  createdAt: string;
}

export interface Subject {
  id: string;
  name: string; // e.g. "Toán học", "Vật lí", "Tiếng Anh"
  code: string; // e.g. "MATH", "PHYS", "ENG"
  description?: string;
  slug?: string; // Slug định danh đường dẫn (e.g. "toan-hoc", "vat-ly")
  previousSlugs?: string[]; // Lịch sử các slug cũ khi đổi tên để tự động redirect
}

export interface Exam {
  id: string;
  title: string;
  subjectId: string;
  subjectName: string;
  grade: string;
  slug?: string; // Slug định danh đường dẫn (e.g. "toan-giua-ky", "vat-ly-cuoi-ky")
  previousSlugs?: string[]; // Lịch sử các slug cũ khi đổi tên để tự động redirect
  durationMinutes: number;
  passScore: number;
  maxScore: number;
  questionCount: number;
  classIds: string[]; // classes assigned
  startTime?: string;
  endTime?: string;
  openTime?: string; // Thời gian mở đề thi (học sinh không thể vào trước giờ này)
  closeTime?: string; // Thời gian kết thúc nhận bài thi (sau giờ này không thể nộp bài hoặc vào thi)
  secretToken?: string; // Token bí mật cho đường link riêng của giáo viên
  examCode?: string; // Mã đề thi mà học sinh phải nhập để xác thực vào làm bài
  googleFormId?: string; // ID Google Form dự phòng
  googleFormUrl?: string; // Đường link Google Form dự phòng
  googleFormStatus?: 'success' | 'failed' | 'pending' | 'none' | 'created'; // Trạng thái tạo Google Form dự phòng
  googleFormError?: string; // Chi tiết lỗi nếu tạo Google Form thất bại
  isPublished: boolean;
  isHidden?: boolean; // Tạm ẩn đề thi / kỳ thi
  isTrial?: boolean; // Đề thi thử tự do cho người dùng chưa đăng nhập
  trialCode?: string; // Mã đề thi thử (e.g. "TOAN6-01", "THITHU-01")
  isPinned?: boolean; // Ghim đề thi lên đầu để học sinh thấy ngay bài thi cần làm
  isSecure?: boolean; // Đề thi bảo mật (chỉ hiện khi đăng nhập tài khoản hợp lệ)
  enableTabWarning?: boolean; // Cảnh báo khi học sinh rời màn hình / chuyển tab (có thể bật/tắt)
  warnOnTabSwitch?: boolean; // Alias / tương thích
  focusMode?: ExamFocusModeConfig; // Chế độ thi tập trung (tùy chọn theo từng đề, mặc định tắt cho đề cũ)
  allowRetake?: boolean; // Cho phép làm lại bài thi nhiều lần
  maxAttempts?: number; // Số lần làm bài tối đa (0 = không giới hạn, 1, 2, 3...)
  showScoreAfterExam?: boolean; // Cho học sinh xem điểm ngay sau khi nộp bài
  shuffleQuestions?: boolean; // Trộn thứ tự câu hỏi khi thi (theo từng phần)
  shuffleOptions?: boolean; // Trộn thứ tự các phương án lựa chọn A, B, C, D
  showAnswersAfterExam: boolean; // reveal explanations and correct answers after student submits
  allowReview: boolean;

  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt?: string;
}

export type FocusModeActionPolicy = 'warn_only' | 'log_violation' | 'pause_for_teacher';

export interface ExamFocusModeConfig {
  enabled: boolean;
  requireFullscreen: boolean;
  monitorTabSwitch: boolean;
  warnOnFullscreenExit: boolean;
  logExitCountAndTimes: boolean;
  actionPolicy: FocusModeActionPolicy;
  maxWarningsBeforePause?: number;
}

export interface FocusModeEvent {
  type: 'fullscreen_exit' | 'tab_switch' | 'window_blur' | 'paused' | 'resumed_by_teacher';
  timestamp: string;
  detail: string;
}

export type QuestionType = 'multiple_choice' | 'true_false' | 'fill_blank' | 'essay';

export type ShortAnswerDataType = 'integer' | 'negative' | 'decimal' | 'short_text' | 'pattern';
export type ShortAnswerScoringMode = 'exact_key' | 'acceptable_list' | 'numeric_tolerance' | 'manual';

export interface ShortAnswerConfig {
  maxChars?: number; // 1..8 character boxes (default 4 on OMR/paper)
  dataType?: ShortAnswerDataType;
  scoringMode?: ShortAnswerScoringMode;
  tolerance?: number; // e.g., 0.01 for numeric_tolerance
  caseSensitive?: boolean;
  unitNote?: string;
}

export interface TrueFalseItem {
  key: 'a' | 'b' | 'c' | 'd';
  text: string;
  correct: boolean; // true = Đúng, false = Sai
  points?: number; // Điểm số riêng cho mỗi ý (mặc định 0.25 hoặc theo biểu điểm)
}

export interface Question {
  id: string;
  examId: string;
  questionNumber: number;
  section?: 1 | 2 | 3 | 4; // 1: Trắc nghiệm 4 lựa chọn, 2: Đúng/Sai, 3: Trả lời ngắn, 4: Tự luận
  type: QuestionType; // 'multiple_choice' | 'true_false' | 'fill_blank' | 'essay'
  prompt: string;
  imageUrl?: string; // Formula diagram or question illustration image
  // Multiple Choice fields
  options?: {
    A: string;
    B: string;
    C: string;
    D: string;
  };
  optionImages?: {
    A?: string;
    B?: string;
    C?: string;
    D?: string;
  };
  correctOption?: 'A' | 'B' | 'C' | 'D';
  // True / False fields (Format thi THPT mới gồm 4 ý a, b, c, d)
  subQuestions?: TrueFalseItem[];
  // Fill-in-the-blank / Short Answer fields (Trả lời ngắn)
  acceptableAnswers?: string[]; // e.g. ["3.5", "7/2", "3,5"]
  shortAnswerConfig?: ShortAnswerConfig;
  // Essay fields (Tự luận)
  sampleAnswer?: string;
  rubric?: string;
  explanation?: string;
  points: number;
  sectionTitle?: string;
}

export interface ExamAssignment {
  id: string;
  examId: string;
  studentId: string;
  studentEmail: string;
  studentName: string;
  classId: string;
  status: 'assigned' | 'in_progress' | 'submitted' | 'missed';
  score?: number;
  startedAt?: string;
  submittedAt?: string;
}

export interface ExamAttempt {
  id: string;
  examId: string;
  examTitle?: string;
  subjectName?: string;
  studentId: string;
  studentEmail: string;
  studentName: string;
  studentSbd?: string;
  studentCode?: string;
  classId?: string;
  className?: string;
  startedAt: string;
  deadline: string; // ISO date string calculated from startedAt + duration
  durationMinutes: number;
  status: 'in_progress' | 'submitted' | 'timed_out';
  submittedAt?: string;
  totalQuestions: number;
  answeredCount: number;
  score?: number;
  maxScore?: number;
  answers: Record<string, any>;
  flaggedQuestions: Record<string, boolean>; // questionId -> boolean
  lastSavedAt: string;
  tabViolations?: number; // count of tab switch violations detected
  tabViolationLogs?: string[]; // timestamps of tab switches
  focusExitCount?: number; // số lần rời màn hình / mất tập trung (tùy chọn)
  focusEvents?: FocusModeEvent[]; // lịch sử sự kiện kèm mốc thời gian
  focusPaused?: boolean; // tạm dừng bài làm chờ giáo viên mở lại
  focusPausedReason?: string;
  focusResumedByTeacherAt?: string;
  focusResumedByTeacherName?: string;
  currentQuestionIndex?: number;
  sectionBreakdown?: {
    mc: { answered: number; total: number; current?: number };
    trueFalse?: { answered: number; total: number };
    fillBlank: { answered: number; total: number; current?: number };
    essay: { answered: number; total: number; current?: number; wordCount?: number };
  };
}

export interface ExamResult {
  id: string;
  attemptId: string;
  examId: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentSbd?: string;
  studentCode?: string;
  classId?: string;
  className?: string;
  score: number;
  maxScore: number;
  correctCount: number;
  wrongCount: number;
  unattemptedCount: number;
  percentage: number;
  submittedAt: string;
  feedback?: string;
  tabViolations?: number; // Anti-cheat count
  focusExitCount?: number;
  focusEvents?: FocusModeEvent[];
  answers?: Record<string, any>; // Student submitted answers map
  flaggedQuestions?: Record<string, boolean>;
  // Essay grading fields
  status?: 'completed' | 'pending_essay_grading';
  hasEssay?: boolean;
  objectiveScore?: number;
  hasEssayGraded?: boolean;
  essayScore?: number;
  essayFeedback?: string;
  isAiGraded?: boolean;
  graderId?: string; // ID tài khoản giáo viên chấm bài
  essayGradedBy?: string; // Họ tên giáo viên chấm bài
  essayGradedAt?: string; // Thời điểm chấm
  lastUpdatedById?: string; // ID giáo viên cập nhật điểm gần nhất
  lastUpdatedBy?: string; // Họ tên giáo viên cập nhật gần nhất
  lastUpdatedAt?: string; // Thời điểm cập nhật gần nhất
  graderHistory?: Array<{
    graderId: string;
    graderName: string;
    score: number;
    timestamp: string;
    action?: string;
  }>;
  source?: 'system' | 'google_forms' | 'omr';
  essayGrades?: Record<string, {
    score: number;
    feedback: string;
    questionNumber?: number;
    maxPoints?: number;
    gradedBy?: string;
    gradedAt?: string;
  }>;
  // 4 Exam Sections Breakdown scores (Phần I, II, III, IV)
  partScores?: {
    part1?: { earned: number; max: number; count: number; correctCount?: number };
    part2?: { earned: number; max: number; count: number; correctCount?: number };
    part3?: { earned: number; max: number; count: number; correctCount?: number };
    part4?: { earned: number; max: number; count: number; correctCount?: number };
  };
}

export interface SystemLog {
  id: string;
  action: string;
  actorId: string;
  actorEmail: string;
  targetId?: string;
  targetType?: string;
  details?: string;
  timestamp: string;
}

export interface ParsedDocxQuestion {
  questionNumber: number;
  section?: 1 | 2 | 3 | 4;
  sectionTitle?: string;
  type: QuestionType;
  prompt: string;
  imageUrl?: string;
  options?: {
    A: string;
    B: string;
    C: string;
    D: string;
  };
  optionImages?: {
    A?: string;
    B?: string;
    C?: string;
    D?: string;
  };
  correctOption?: 'A' | 'B' | 'C' | 'D';
  subQuestions?: TrueFalseItem[];
  acceptableAnswers?: string[];
  shortAnswerConfig?: ShortAnswerConfig;
  sampleAnswer?: string;
  explanation?: string;
  points: number;
  isAmbiguous?: boolean;
  warnings?: string[];
}

export interface ImportedUserRecord {
  username: string;
  email: string;
  password: string;
  displayName: string;
  role: UserRole;
  classId?: string;
  isValid: boolean;
  error?: string;
}

export type ExamDisplayMode = 'list' | 'table' | 'grid';

export interface HomepageSettings {
  id?: string;
  pinnedEnabled: boolean;
  maxPinnedExams: number; // 3, 4, 6, 8, 10 or custom
  maxPinnedSubjects: number; // 1, 2, 3 or custom
  pinnedSubjectIds: string[]; // subject IDs or names selected for pinning
  pinnedExamIds: string[]; // specific exam IDs explicitly chosen
  pinnedOrder: string[]; // explicit ordering of pinned exam IDs
  publishedOnly: boolean; // only show published exams
  hideExpired: boolean; // hide expired exams
  excludePinnedFromList: boolean; // automatically exclude pinned exams from catalog below
  pinnedLayoutMode?: 'two_columns' | 'catalog'; // two columns by subject (styled like Featured Study Posts) or match catalog displayMode
  pinnedSubjectLimits?: Record<string, number>; // optional per-subject max exam count, e.g. { "Toán": 2, "Tin học": 2 }
  pinnedStartTime?: string; // optional start time for pinning
  pinnedEndTime?: string; // optional end time for pinning
  visibilityMode?: 'all' | 'students_and_teachers' | 'teachers_only';
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_HOMEPAGE_SETTINGS: HomepageSettings = {
  pinnedEnabled: true,
  maxPinnedExams: 4,
  maxPinnedSubjects: 2,
  pinnedSubjectIds: [],
  pinnedExamIds: [],
  pinnedOrder: [],
  publishedOnly: true,
  hideExpired: true,
  excludePinnedFromList: true,
  pinnedLayoutMode: 'two_columns',
  pinnedSubjectLimits: {},
  visibilityMode: 'all',
  updatedAt: new Date().toISOString()
};

// ==================== PLICKERS CLASSROOM RESPONSE ENTITIES ====================

export interface PlickersCard {
  cardId: number; // 1 to 100
  classId?: string;
  studentId?: string;
  studentName?: string;
  studentCode?: string;
  assignedAt?: string;
}

export interface PlickersStudent {
  id: string;
  studentCode: string; // e.g. 6101 or NVT6A01
  sbd?: string; // Số báo danh 4 chữ số chuẩn
  grade?: string; // Khối lớp
  stt?: number; // Số thứ tự trong lớp
  plickersLabel?: string; // Nhãn chuẩn: "SBD - Họ và tên (Lớp)"
  displayName: string;
  classId: string;
  className?: string;
  cardId: number; // Linked QR card ID (1..100)
  status: 'active' | 'disabled';
  seatLabel?: string; // Optional classroom seat label (e.g., A1, B3)
  seatRow?: number; // Optional 1-based row from front board
  seatCol?: number; // Optional 1-based column
  qrToken?: string; // Optional non-biometric QR badge token
  createdAt?: string;
  updatedAt?: string;
}

export interface PlickersSession {
  id: string;
  examId: string;
  examTitle: string;
  classId: string;
  className: string;
  teacherId: string;
  teacherName?: string;
  currentQuestionIndex: number;
  revealAnswer: boolean;
  status: 'active' | 'completed';
  startedAt: string;
  endedAt?: string;
  totalQuestions: number;
  totalStudents: number;
}

export interface PlickersResponse {
  id: string; // composite key: `${sessionId}_${questionId}_${cardId}`
  sessionId: string;
  examId: string;
  questionId: string;
  questionNumber: number;
  cardId: number;
  studentId: string;
  studentName: string;
  studentCode: string;
  answer: 'A' | 'B' | 'C' | 'D';
  correctAnswer?: 'A' | 'B' | 'C' | 'D';
  isCorrect: boolean;
  confidence?: number;
  rotationDeg?: number;
  timestamp: string;
}


