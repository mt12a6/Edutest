import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { sanitizeForFirestore } from './db';
import {
  isFirestoreQuotaCooldownActive,
  isQuotaExceededError,
  markFirestoreQuotaExceeded,
} from '../lib/firestoreErrors';

export type FeaturedPostColorTheme =
  | 'indigo'
  | 'blue'
  | 'teal'
  | 'emerald'
  | 'amber'
  | 'rose';

export interface FeaturedStudyPost {
  id: string;
  title: string;
  gradeLabel: string;
  subjectLabel: string;
  description: string;
  fileName: string;
  driveFileId?: string;
  downloadUrl: string;
  viewUrl: string;
  colorTheme: FeaturedPostColorTheme;
  isNew: boolean;
  isVisible: boolean;
  order: number;
}

export interface FeaturedPostsConfig {
  sectionEnabled: boolean;
  sectionTitle: string;
  sectionSubtitle: string;
  folderUrl: string;
  posts: FeaturedStudyPost[];
  updatedAt: string;
}

export const CK1_TIN_DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/1Lmq9BC42Xy0nJKXKO5iiYMmItp4O5udu';

const STORAGE_KEY = 'edutest_featured_study_posts_v1';
const EVENT_NAME = 'edutest:featured_posts_updated';

export const COLOR_THEME_STYLES: Record<
  FeaturedPostColorTheme,
  {
    label: string;
    swatch: string;
    accentBarClass: string;
    gradeBadgeClass: string;
    buttonClass: string;
  }
> = {
  indigo: {
    label: 'Tím Indigo',
    swatch: 'bg-indigo-600',
    accentBarClass: 'bg-indigo-600 dark:bg-indigo-500',
    gradeBadgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/20 dark:text-indigo-200 dark:border-indigo-400/35',
    buttonClass: 'bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500',
  },
  blue: {
    label: 'Xanh Dương',
    swatch: 'bg-blue-600',
    accentBarClass: 'bg-blue-600 dark:bg-blue-500',
    gradeBadgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/20 dark:text-blue-200 dark:border-blue-400/35',
    buttonClass: 'bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500',
  },
  teal: {
    label: 'Xanh Ngọc',
    swatch: 'bg-teal-600',
    accentBarClass: 'bg-teal-600 dark:bg-teal-500',
    gradeBadgeClass: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-500/20 dark:text-teal-200 dark:border-teal-400/35',
    buttonClass: 'bg-teal-600 hover:bg-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500',
  },
  emerald: {
    label: 'Xanh Lá',
    swatch: 'bg-emerald-600',
    accentBarClass: 'bg-emerald-600 dark:bg-emerald-500',
    gradeBadgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-400/35',
    buttonClass: 'bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500',
  },
  amber: {
    label: 'Vàng Cam',
    swatch: 'bg-amber-500',
    accentBarClass: 'bg-amber-500 dark:bg-amber-400',
    gradeBadgeClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-400/35',
    buttonClass: 'bg-amber-500 hover:bg-amber-600 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-slate-950',
  },
  rose: {
    label: 'Hồng Đỏ',
    swatch: 'bg-rose-600',
    accentBarClass: 'bg-rose-600 dark:bg-rose-500',
    gradeBadgeClass: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-400/35',
    buttonClass: 'bg-rose-600 hover:bg-rose-700 dark:bg-rose-600 dark:hover:bg-rose-500',
  },
};

export const DEFAULT_FEATURED_POSTS: FeaturedStudyPost[] = [
  {
    id: 'de-cuong-ck1-tin-9',
    title: 'Đề cương CK1 Tin 9',
    gradeLabel: 'Khối 9',
    subjectLabel: 'Tin học',
    description: 'Tài liệu ôn tập kiểm tra Cuối kỳ 1 môn Tin học lớp 9.',
    fileName: 'De_Cuong_On_Tap_HK1_Tin_9_HS.docx',
    driveFileId: '1jQQFi2VIPmbXHmZ1PYfhBygugyVtEEKE',
    downloadUrl:
      'https://drive.google.com/uc?export=download&id=1jQQFi2VIPmbXHmZ1PYfhBygugyVtEEKE',
    viewUrl:
      'https://drive.google.com/file/d/1jQQFi2VIPmbXHmZ1PYfhBygugyVtEEKE/view?usp=drive_web',
    colorTheme: 'indigo',
    isNew: true,
    isVisible: true,
    order: 0,
  },
  {
    id: 'de-cuong-ck1-tin-8',
    title: 'Đề cương CK1 Tin 8',
    gradeLabel: 'Khối 8',
    subjectLabel: 'Tin học',
    description: 'Tài liệu ôn tập kiểm tra Cuối kỳ 1 môn Tin học lớp 8.',
    fileName: 'De_Cuong_On_Tap_HK1_Tin_8_HS.docx',
    driveFileId: '1qccGg62odQHOCYlAYCRDcPOzF2RINuva',
    downloadUrl:
      'https://drive.google.com/uc?export=download&id=1qccGg62odQHOCYlAYCRDcPOzF2RINuva',
    viewUrl:
      'https://drive.google.com/file/d/1qccGg62odQHOCYlAYCRDcPOzF2RINuva/view?usp=drive_web',
    colorTheme: 'blue',
    isNew: true,
    isVisible: true,
    order: 1,
  },
  {
    id: 'de-cuong-ck1-tin-7',
    title: 'Đề cương CK1 Tin 7',
    gradeLabel: 'Khối 7',
    subjectLabel: 'Tin học',
    description: 'Tài liệu ôn tập kiểm tra Cuối kỳ 1 môn Tin học lớp 7.',
    fileName: 'De_Cuong_On_Tap_HK1_Tin_7_HS.docx',
    driveFileId: '1PYwq-uqhDxQifxqxBc9LSsUaE_QJ1bEc',
    downloadUrl:
      'https://drive.google.com/uc?export=download&id=1PYwq-uqhDxQifxqxBc9LSsUaE_QJ1bEc',
    viewUrl:
      'https://drive.google.com/file/d/1PYwq-uqhDxQifxqxBc9LSsUaE_QJ1bEc/view?usp=drive_web',
    colorTheme: 'teal',
    isNew: true,
    isVisible: true,
    order: 2,
  },
  {
    id: 'de-cuong-ck1-tin-6',
    title: 'Đề cương CK1 Tin 6',
    gradeLabel: 'Khối 6',
    subjectLabel: 'Tin học',
    description: 'Tài liệu ôn tập kiểm tra Cuối kỳ 1 môn Tin học lớp 6.',
    fileName: 'De_Cuong_On_Tap_HK1_Tin_6_HS.docx',
    driveFileId: '10yTcks6bpIm-c1mhdZJIOwQeAx5tBMJU',
    downloadUrl:
      'https://drive.google.com/uc?export=download&id=10yTcks6bpIm-c1mhdZJIOwQeAx5tBMJU',
    viewUrl:
      'https://drive.google.com/file/d/10yTcks6bpIm-c1mhdZJIOwQeAx5tBMJU/view?usp=drive_web',
    colorTheme: 'emerald',
    isNew: true,
    isVisible: true,
    order: 3,
  },
];

export const DEFAULT_FEATURED_POSTS_CONFIG: FeaturedPostsConfig = {
  sectionEnabled: true,
  sectionTitle: 'TÀI LIỆU MỚI — ĐỀ CƯƠNG ÔN TẬP CK1 TIN HỌC',
  sectionSubtitle:
    'Bấm trực tiếp vào bài viết từng khối để tải ngay đề cương ôn tập Cuối kỳ 1 (.docx).',
  folderUrl: CK1_TIN_DRIVE_FOLDER_URL,
  posts: DEFAULT_FEATURED_POSTS,
  updatedAt: new Date().toISOString(),
};

/**
 * Extracts Google Drive file ID from common Drive share/download URLs.
 */
export function extractDriveFileId(input: string): string | null {
  const trimmed = (input || '').trim();
  if (!trimmed) return null;

  // /file/d/<ID>/...
  const fileMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]{15,})/);
  if (fileMatch) return fileMatch[1];

  // ?id=<ID> or &id=<ID>
  const idMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{15,})/);
  if (idMatch) return idMatch[1];

  // Direct Drive ID only
  if (/^[a-zA-Z0-9_-]{20,60}$/.test(trimmed)) return trimmed;

  return null;
}

export function buildDriveUrls(rawLink: string): {
  driveFileId?: string;
  downloadUrl: string;
  viewUrl: string;
} {
  const trimmed = (rawLink || '').trim();
  const driveId = extractDriveFileId(trimmed);
  if (driveId) {
    return {
      driveFileId: driveId,
      downloadUrl: `https://drive.google.com/uc?export=download&id=${driveId}`,
      viewUrl: `https://drive.google.com/file/d/${driveId}/view?usp=drive_web`,
    };
  }
  return {
    driveFileId: undefined,
    downloadUrl: trimmed,
    viewUrl: trimmed,
  };
}

function normalizeConfig(raw: any): FeaturedPostsConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_FEATURED_POSTS_CONFIG;
  const posts: FeaturedStudyPost[] = Array.isArray(raw.posts)
    ? raw.posts
        .filter((p: any) => p && typeof p.title === 'string')
        .map((p: any, idx: number) => {
          const colorTheme: FeaturedPostColorTheme =
            p.colorTheme && COLOR_THEME_STYLES[p.colorTheme as FeaturedPostColorTheme]
              ? (p.colorTheme as FeaturedPostColorTheme)
              : 'blue';
          return {
            id: p.id || `post_${Date.now()}_${idx}`,
            title: String(p.title || '').trim(),
            gradeLabel: String(p.gradeLabel || '').trim() || 'Chung',
            subjectLabel: String(p.subjectLabel || '').trim() || 'Tin học',
            description: String(p.description || '').trim(),
            fileName: String(p.fileName || '').trim() || 'Tai_lieu.docx',
            driveFileId: p.driveFileId || extractDriveFileId(p.viewUrl || p.downloadUrl || '') || undefined,
            downloadUrl: String(p.downloadUrl || p.viewUrl || '').trim(),
            viewUrl: String(p.viewUrl || p.downloadUrl || '').trim(),
            colorTheme,
            isNew: p.isNew !== false,
            isVisible: p.isVisible !== false,
            order: typeof p.order === 'number' ? p.order : idx,
          };
        })
        .sort((a: FeaturedStudyPost, b: FeaturedStudyPost) => a.order - b.order)
    : DEFAULT_FEATURED_POSTS;

  return {
    sectionEnabled: raw.sectionEnabled !== false,
    sectionTitle:
      typeof raw.sectionTitle === 'string' && raw.sectionTitle.trim()
        ? raw.sectionTitle.trim()
        : DEFAULT_FEATURED_POSTS_CONFIG.sectionTitle,
    sectionSubtitle:
      typeof raw.sectionSubtitle === 'string'
        ? raw.sectionSubtitle.trim()
        : DEFAULT_FEATURED_POSTS_CONFIG.sectionSubtitle,
    folderUrl:
      typeof raw.folderUrl === 'string'
        ? raw.folderUrl.trim()
        : DEFAULT_FEATURED_POSTS_CONFIG.folderUrl,
    posts,
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

export function getLocalFeaturedPostsConfig(): FeaturedPostsConfig {
  if (typeof window === 'undefined') return DEFAULT_FEATURED_POSTS_CONFIG;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_FEATURED_POSTS_CONFIG;
    return normalizeConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_FEATURED_POSTS_CONFIG;
  }
}

function saveLocalFeaturedPostsConfig(config: FeaturedPostsConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {}
}

let lastFeaturedFetchAt = 0;
const FEATURED_TTL_MS = 30 * 60 * 1000;

export async function getFeaturedPostsConfig(forceRefresh: boolean = false): Promise<FeaturedPostsConfig> {
  const local = getLocalFeaturedPostsConfig();
  const now = Date.now();
  if (!forceRefresh && lastFeaturedFetchAt > 0 && now - lastFeaturedFetchAt < FEATURED_TTL_MS) {
    return local;
  }
  try {
    if (isFirestoreQuotaCooldownActive()) return local;
    const snap = await getDoc(doc(db, 'siteSettings', 'featuredStudyPosts'));
    lastFeaturedFetchAt = Date.now();
    if (snap.exists()) {
      const normalized = normalizeConfig(snap.data());
      saveLocalFeaturedPostsConfig(normalized);
      return normalized;
    }
  } catch (err) {
    if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
    console.warn('getFeaturedPostsConfig firestore note:', err);
  }
  return local;
}

export async function saveFeaturedPostsConfig(
  nextConfig: FeaturedPostsConfig
): Promise<FeaturedPostsConfig> {
  const orderedPosts = [...nextConfig.posts].map((post, idx) => ({
    ...post,
    order: idx,
  }));

  const payload: FeaturedPostsConfig = {
    ...nextConfig,
    posts: orderedPosts,
    updatedAt: new Date().toISOString(),
  };

  saveLocalFeaturedPostsConfig(payload);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: payload }));
  }

  try {
    await setDoc(
      doc(db, 'siteSettings', 'featuredStudyPosts'),
      sanitizeForFirestore(payload),
      { merge: true }
    );
  } catch (err) {
    console.warn('saveFeaturedPostsConfig firestore note:', err);
  }

  return payload;
}

export function subscribeFeaturedPostsEvent(
  handler: (config: FeaturedPostsConfig) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (e: Event) => {
    const detail = (e as CustomEvent)?.detail;
    if (detail) handler(normalizeConfig(detail));
  };
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}
