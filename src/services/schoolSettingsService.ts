import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  isFirestoreQuotaCooldownActive,
  isQuotaExceededError,
  markFirestoreQuotaExceeded,
} from '../lib/firestoreErrors';

export type DefaultExamFontFamily = 'Arial' | 'Times New Roman';

export interface SchoolConfig {
  schoolName: string;
  departmentName: string;
  defaultMultipleChoicePoints: number;
  defaultTrueFalsePoints: number;
  defaultShortAnswerPoints: number;
  defaultEssayPoints: number;
  defaultFontFamily: DefaultExamFontFamily;
  updatedAt: string;
}

export const DEFAULT_SCHOOL_NAME = 'Trường Tiểu học và THCS Nguyễn Văn Trỗi';

export const DEFAULT_SCHOOL_CONFIG: SchoolConfig = {
  schoolName: DEFAULT_SCHOOL_NAME,
  departmentName: 'PHÒNG GIÁO DỤC VÀ ĐÀO TẠO',
  defaultMultipleChoicePoints: 0.25,
  defaultTrueFalsePoints: 1.0,
  defaultShortAnswerPoints: 0.5,
  defaultEssayPoints: 2.0,
  defaultFontFamily: 'Arial',
  updatedAt: new Date().toISOString(),
};

const LOCAL_STORAGE_KEY = 'edutest_school_config_v1';

let inMemoryConfig: SchoolConfig | null = null;

function normalizeConfig(raw?: Partial<SchoolConfig> | null): SchoolConfig {
  if (!raw) return { ...DEFAULT_SCHOOL_CONFIG };
  return {
    schoolName:
      typeof raw.schoolName === 'string' && raw.schoolName.trim().length > 0
        ? raw.schoolName.trim()
        : DEFAULT_SCHOOL_NAME,
    departmentName:
      typeof raw.departmentName === 'string' && raw.departmentName.trim().length > 0
        ? raw.departmentName.trim()
        : DEFAULT_SCHOOL_CONFIG.departmentName,
    defaultMultipleChoicePoints:
      typeof raw.defaultMultipleChoicePoints === 'number' && raw.defaultMultipleChoicePoints > 0
        ? raw.defaultMultipleChoicePoints
        : DEFAULT_SCHOOL_CONFIG.defaultMultipleChoicePoints,
    defaultTrueFalsePoints:
      typeof raw.defaultTrueFalsePoints === 'number' && raw.defaultTrueFalsePoints > 0
        ? raw.defaultTrueFalsePoints
        : DEFAULT_SCHOOL_CONFIG.defaultTrueFalsePoints,
    defaultShortAnswerPoints:
      typeof raw.defaultShortAnswerPoints === 'number' && raw.defaultShortAnswerPoints > 0
        ? raw.defaultShortAnswerPoints
        : DEFAULT_SCHOOL_CONFIG.defaultShortAnswerPoints,
    defaultEssayPoints:
      typeof raw.defaultEssayPoints === 'number' && raw.defaultEssayPoints > 0
        ? raw.defaultEssayPoints
        : DEFAULT_SCHOOL_CONFIG.defaultEssayPoints,
    defaultFontFamily:
      raw.defaultFontFamily === 'Times New Roman' ? 'Times New Roman' : 'Arial',
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

export function getCachedSchoolConfig(): SchoolConfig {
  if (inMemoryConfig) return inMemoryConfig;
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (saved) {
        inMemoryConfig = normalizeConfig(JSON.parse(saved));
        return inMemoryConfig;
      }
    } catch {
      // ignore storage errors
    }
  }
  inMemoryConfig = { ...DEFAULT_SCHOOL_CONFIG };
  return inMemoryConfig;
}

let lastRemoteFetchAt = 0;
const CONFIG_TTL_MS = 30 * 60 * 1000;

export async function loadSchoolConfig(forceRefresh: boolean = false): Promise<SchoolConfig> {
  const local = getCachedSchoolConfig();
  const now = Date.now();
  if (!forceRefresh && lastRemoteFetchAt > 0 && now - lastRemoteFetchAt < CONFIG_TTL_MS) {
    return local;
  }
  try {
    if (isFirestoreQuotaCooldownActive()) return local;
    const snap = await getDoc(doc(db, 'siteSettings', 'schoolConfig'));
    lastRemoteFetchAt = Date.now();
    if (snap.exists()) {
      const remote = normalizeConfig(snap.data() as Partial<SchoolConfig>);
      inMemoryConfig = remote;
      if (typeof window !== 'undefined') {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(remote));
      }
      return remote;
    }
  } catch (err) {
    if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
    // Graceful fallback to local/default config
  }
  return local;
}

export async function saveSchoolConfig(next: Partial<SchoolConfig>): Promise<SchoolConfig> {
  const current = getCachedSchoolConfig();
  const normalized = normalizeConfig({
    ...current,
    ...next,
    updatedAt: new Date().toISOString(),
  });
  inMemoryConfig = normalized;

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(normalized));
      window.dispatchEvent(new CustomEvent('edutest:school_settings_updated', { detail: normalized }));
    } catch {
      // ignore storage error
    }
  }

  try {
    await setDoc(doc(db, 'siteSettings', 'schoolConfig'), normalized, { merge: true });
  } catch (err) {
    console.warn('saveSchoolConfig Firestore sync warning (saved locally):', err);
  }

  return normalized;
}

export function getDefaultPointsForQuestionType(
  qType?: 'multiple_choice' | 'true_false' | 'fill_blank' | 'essay' | string
): number {
  const cfg = getCachedSchoolConfig();
  switch (qType) {
    case 'true_false':
      return cfg.defaultTrueFalsePoints;
    case 'fill_blank':
      return cfg.defaultShortAnswerPoints;
    case 'essay':
      return cfg.defaultEssayPoints;
    case 'multiple_choice':
    default:
      return cfg.defaultMultipleChoicePoints;
  }
}

