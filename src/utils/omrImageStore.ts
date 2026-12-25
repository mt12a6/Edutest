import { OMRSheetImageRecord } from '../types/omr';

const DB_NAME = 'edutest_omr_images_db';
const DB_VERSION = 1;
const STORE_NAME = 'sheet_images';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openOMRImageDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        console.warn('OMR IndexedDB open warning:', req.error);
        resolve(null);
      };
    } catch (err) {
      console.warn('OMR IndexedDB unavailable:', err);
      resolve(null);
    }
  });

  return dbPromise;
}

export async function putOMRSheetImageLocal(record: OMRSheetImageRecord): Promise<boolean> {
  const db = await openOMRImageDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function getOMRSheetImageLocal(resultId: string): Promise<OMRSheetImageRecord | null> {
  const db = await openOMRImageDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(resultId);
      req.onsuccess = () => resolve((req.result as OMRSheetImageRecord) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteOMRSheetImageLocal(resultId: string): Promise<void> {
  const db = await openOMRImageDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(resultId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
