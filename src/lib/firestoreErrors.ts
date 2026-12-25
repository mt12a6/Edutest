import { auth } from './firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const current = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: current?.uid,
      email: current?.email,
      emailVerified: current?.emailVerified,
      isAnonymous: current?.isAnonymous,
      tenantId: current?.tenantId,
      providerInfo: current?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };

  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const QUOTA_COOLDOWN_KEY = 'edutest_firestore_quota_cooldown_until';
const QUOTA_COOLDOWN_MS = 5 * 60 * 1000; // Pause redundant retries for 5 minutes after quota exhaustion

export function isQuotaExceededError(error: unknown): boolean {
  if (!error) return false;
  const code = typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code.toLowerCase()
    : '';
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  return (
    code === 'resource-exhausted' ||
    lower.includes('quota limit exceeded') ||
    lower.includes('quota exceeded') ||
    lower.includes('free daily read units') ||
    lower.includes('free daily write units') ||
    lower.includes('resource_exhausted')
  );
}

export function markFirestoreQuotaExceeded(durationMs: number = QUOTA_COOLDOWN_MS): void {
  try {
    localStorage.setItem(QUOTA_COOLDOWN_KEY, String(Date.now() + durationMs));
  } catch {
    // ignore storage errors
  }
}

export function isFirestoreQuotaCooldownActive(): boolean {
  try {
    const raw = localStorage.getItem(QUOTA_COOLDOWN_KEY);
    if (!raw) return false;
    const until = Number(raw);
    if (!Number.isFinite(until)) return false;
    if (Date.now() >= until) {
      localStorage.removeItem(QUOTA_COOLDOWN_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

