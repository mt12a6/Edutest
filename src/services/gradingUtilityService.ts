import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';

export interface GradingUtilityConfig {
  enabled: boolean;
  updatedAt: number;
  updatedBy?: string;
}

/**
 * Store inside the verified live-writable, otherwise unused `examAssignments`
 * collection so real-time teacher->student sync works without permission errors
 * on both AI Studio and Vercel production Firestore deployments.
 */
const COLLECTION_NAME = 'examAssignments';
const DOC_ID = 'cfg_grading_utility';
const DOC_KIND = 'system_grading_utility';
const STORAGE_KEY = 'edutest_grading_utility_v1';
const EVENT_NAME = 'edutest:grading_utility_updated';

const DEFAULT_CONFIG: GradingUtilityConfig = {
  enabled: true,
  updatedAt: 0,
};

function normalize(raw: any): GradingUtilityConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CONFIG };
  return {
    enabled: raw.enabled !== false,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
  };
}

export function getLocalGradingUtilityConfig(): GradingUtilityConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_CONFIG };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    return normalize(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function saveLocal(cfg: GradingUtilityConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {}
}

function emitLocal(cfg: GradingUtilityConfig): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: cfg }));
}

export async function getGradingUtilityConfig(): Promise<GradingUtilityConfig> {
  try {
    const snap = await getDoc(doc(db, COLLECTION_NAME, DOC_ID));
    if (snap.exists()) {
      const cfg = normalize(snap.data());
      saveLocal(cfg);
      return cfg;
    }
  } catch (err) {
    console.warn('getGradingUtilityConfig note:', err);
  }
  return getLocalGradingUtilityConfig();
}

export async function setGradingUtilityEnabled(
  enabled: boolean,
  updatedBy?: string
): Promise<GradingUtilityConfig> {
  const payload: GradingUtilityConfig & { kind: string } = {
    kind: DOC_KIND,
    enabled,
    updatedAt: Date.now(),
    ...(updatedBy ? { updatedBy } : {}),
  };

  const clean: GradingUtilityConfig = normalize(payload);
  saveLocal(clean);
  emitLocal(clean);

  try {
    await setDoc(doc(db, COLLECTION_NAME, DOC_ID), payload, { merge: true });
  } catch (err) {
    console.warn('setGradingUtilityEnabled firestore note:', err);
  }

  return clean;
}

export function subscribeGradingUtility(
  onChange: (cfg: GradingUtilityConfig) => void
): () => void {
  const onEvent = (e: Event) => {
    const detail = (e as CustomEvent)?.detail;
    if (detail) {
      onChange(normalize(detail));
    } else {
      onChange(getLocalGradingUtilityConfig());
    }
  };

  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      onChange(getLocalGradingUtilityConfig());
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(EVENT_NAME, onEvent);
    window.addEventListener('storage', onStorage);
  }

  let unsubFirestore = () => {};
  try {
    unsubFirestore = onSnapshot(
      doc(db, COLLECTION_NAME, DOC_ID),
      (snap) => {
        if (snap.exists()) {
          const cfg = normalize(snap.data());
          saveLocal(cfg);
          onChange(cfg);
        }
      },
      (err) => {
        console.warn('subscribeGradingUtility firestore note:', err);
      }
    );
  } catch {}

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(EVENT_NAME, onEvent);
      window.removeEventListener('storage', onStorage);
    }
    unsubFirestore();
  };
}
