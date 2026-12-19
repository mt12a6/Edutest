export type PlickersOnlineMode = 'self_paced' | 'sync';

export type PlickersOnlineStatus = 'waiting' | 'running' | 'paused' | 'ended';

export interface PlickersOnlineSettings {
  timerEnabled: boolean;
  timePerQuestionSec: number; // 10, 15, 20, 30, 45, 60 or custom
  autoLockOnTimeout: boolean;
  lockAfterSubmit: boolean;
  showResponseTime: boolean;
  showSubmitOrder: boolean;
  showSpeedRanking: boolean;
  showScoreStats: boolean;
  allowGuestJoin: boolean;
}

export const DEFAULT_PLICKERS_ONLINE_SETTINGS: PlickersOnlineSettings = {
  timerEnabled: true,
  timePerQuestionSec: 30,
  autoLockOnTimeout: true,
  lockAfterSubmit: true,
  showResponseTime: true,
  showSubmitOrder: true,
  showSpeedRanking: true,
  showScoreStats: true,
  allowGuestJoin: true,
};

/**
 * Public question snapshot stored in plickersOnlineRooms/{roomId}.
 * Deliberately excludes correctOptionIndex so students cannot peek before reveal.
 */
export interface PlickersOnlineQuestion {
  id: string;
  questionNumber: number;
  prompt: string;
  imageUrl?: string;
  options: [string, string, string, string];
  optionImages?: [string, string, string, string];
  points: number;
}

export interface PlickersOnlineQuestionStats {
  counts: [number, number, number, number];
  correctCount: number;
  wrongCount: number;
  totalSubmitted: number;
  revealedAt: number;
}

export interface PlickersOnlineRoom {
  roomCode: string;
  examId: string;
  examTitle: string;
  subjectName: string;
  classId: string;
  className: string;
  teacherId: string;
  teacherName: string;
  mode: PlickersOnlineMode;
  status: PlickersOnlineStatus;
  currentQuestionIndex: number;
  isQuestionLocked: boolean;
  isAnswerRevealed: boolean;
  questionStartedAt: number; // epoch ms
  totalPausedMs: number;
  pausedAt: number | null;
  settings: PlickersOnlineSettings;
  questions: PlickersOnlineQuestion[];
  revealedAnswers: Record<string, number>; // questionIndex -> 0..3
  questionStats: Record<string, PlickersOnlineQuestionStats>;
  createdAt: number;
  updatedAt: number;
  endedAt?: number;
}

export interface PlickersOnlineTeacherKey {
  answers: Record<string, number>; // questionIndex -> 0..3
  updatedAt: number;
}

export interface PlickersOnlineParticipant {
  studentId: string;
  studentCode?: string;
  displayName: string;
  className: string;
  joinedAt: number;
  lastActiveAt: number;
  isOnline: boolean;
  totalScore: number;
  correctCount: number;
  wrongCount: number;
  totalResponseTimeMs: number;
  answeredCount: number;
  fastestCount: number;
  currentQuestionIndex: number; // used for self-paced progress
  completedAt?: number;
}

export interface PlickersOnlineResponse {
  id: string; // `${questionIndex}_${studentId}`
  questionIndex: number;
  studentId: string;
  studentName: string;
  selectedOption: number; // 0=A, 1=B, 2=C, 3=D
  submittedAt: number;
  responseTimeMs: number;
  submitOrder?: number; // 1-based submission order
  isCorrect?: boolean;
  pointsEarned?: number;
  isFastestCorrect?: boolean;
}

export interface PlickersOnlineSummaryRow {
  rank: number;
  studentId: string;
  studentCode?: string;
  displayName: string;
  className: string;
  correctCount: number;
  wrongCount: number;
  answeredCount: number;
  totalScore: number;
  avgResponseTimeMs: number;
  fastestCount: number;
}

export interface StudentJoinDraft {
  roomCode: string;
  studentId: string;
  studentCode?: string;
  displayName: string;
  className: string;
}

export const OPTION_LETTERS: ['A', 'B', 'C', 'D'] = ['A', 'B', 'C', 'D'];
