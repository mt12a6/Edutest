import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  setDoc,
  where
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { isFirestoreQuotaCooldownActive, isQuotaExceededError, markFirestoreQuotaExceeded } from '../lib/firestoreErrors';
import { Exam, ExamResult, Question } from '../types';
import { OMRGradedRecord, OMRSheetImageRecord, OMRTemplateConfig } from '../types/omr';
import { deleteOMRSheetImageLocal, getOMRSheetImageLocal, putOMRSheetImageLocal } from '../utils/omrImageStore';
import { resolveOrderedExamQuestionsByCode } from '../utils/regularAnswerSheetUtils';
import { sanitizeForFirestore, saveLocalResult } from './db';

const LS_TEMPLATES_KEY = 'edutest_omr_templates_v1';
const LS_RESULTS_KEY = 'edutest_omr_results_v1';
const LS_IMAGES_KEY = 'edutest_omr_images_v1';
const OMR_CACHE_TTL_MS = 5 * 60 * 1000;

let inMemoryTemplatesCache: { data: OMRTemplateConfig[]; expiresAt: number } | null = null;
const inMemoryResultsCache = new Map<string, { data: OMRGradedRecord[]; expiresAt: number }>();

function invalidateOMRCaches() {
  inMemoryTemplatesCache = null;
  inMemoryResultsCache.clear();
}

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeLocalJson<T>(key: string, val: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (err) {
    console.warn('OMR localStorage write note:', err);
  }
}

// ==================== OMR TEMPLATES ====================

function pickNewerByTime<T extends { updatedAt?: string; createdAt?: string }>(a: T, b: T): T {
  const ta = new Date(a.updatedAt || a.createdAt || 0).getTime() || 0;
  const tb = new Date(b.updatedAt || b.createdAt || 0).getTime() || 0;
  return tb >= ta ? b : a;
}

export async function getOMRTemplates(forceRefresh: boolean = false): Promise<OMRTemplateConfig[]> {
  const now = Date.now();
  if (!forceRefresh && inMemoryTemplatesCache && inMemoryTemplatesCache.expiresAt > now) {
    return inMemoryTemplatesCache.data;
  }

  const local = readLocalJson<OMRTemplateConfig[]>(LS_TEMPLATES_KEY, []);
  if (isFirestoreQuotaCooldownActive()) {
    inMemoryTemplatesCache = { data: local, expiresAt: now + 60 * 1000 };
    return local;
  }

  try {
    const snap = await getDocs(collection(db, 'omrTemplates'));
    const remote = snap.docs.map((d) => ({ ...d.data(), id: d.id } as OMRTemplateConfig));
    const map = new Map<string, OMRTemplateConfig>();
    local.forEach((t) => map.set(t.id, t));
    remote.forEach((t) => {
      const existing = map.get(t.id);
      map.set(t.id, existing ? pickNewerByTime(existing, t) : t);
    });
    const combined = Array.from(map.values()).sort(
      (a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
    );
    writeLocalJson(LS_TEMPLATES_KEY, combined);
    inMemoryTemplatesCache = { data: combined, expiresAt: Date.now() + OMR_CACHE_TTL_MS };
    return combined;
  } catch (err) {
    if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
    console.warn('getOMRTemplates Firestore fallback to local:', err);
    inMemoryTemplatesCache = { data: local, expiresAt: Date.now() + 60 * 1000 };
    return local;
  }
}

export async function saveOMRTemplate(template: OMRTemplateConfig): Promise<OMRTemplateConfig> {
  const updated: OMRTemplateConfig = {
    ...template,
    updatedAt: new Date().toISOString(),
  };

  const local = readLocalJson<OMRTemplateConfig[]>(LS_TEMPLATES_KEY, []);
  const nextLocal = [updated, ...local.filter((t) => t.id !== updated.id)];
  writeLocalJson(LS_TEMPLATES_KEY, nextLocal);
  inMemoryTemplatesCache = null;

  if (!isFirestoreQuotaCooldownActive()) {
    try {
      await setDoc(doc(db, 'omrTemplates', updated.id), sanitizeForFirestore(updated), { merge: true });
    } catch (err) {
      if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
      console.warn('saveOMRTemplate Firestore note (saved locally):', err);
    }
  }

  return updated;
}

export async function deleteOMRTemplate(templateId: string): Promise<void> {
  const local = readLocalJson<OMRTemplateConfig[]>(LS_TEMPLATES_KEY, []);
  writeLocalJson(
    LS_TEMPLATES_KEY,
    local.filter((t) => t.id !== templateId)
  );
  inMemoryTemplatesCache = null;
  if (!isFirestoreQuotaCooldownActive()) {
    try {
      await deleteDoc(doc(db, 'omrTemplates', templateId));
    } catch (err) {
      if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
      console.warn('deleteOMRTemplate Firestore note:', err);
    }
  }
}

// ==================== OMR RESULTS & ARCHIVAL IMAGES ====================

export async function getOMRResults(templateId?: string, forceRefresh: boolean = false): Promise<OMRGradedRecord[]> {
  const cacheKey = templateId || '__all__';
  const now = Date.now();
  const cached = inMemoryResultsCache.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAt > now) {
    return cached.data;
  }

  const localAll = readLocalJson<OMRGradedRecord[]>(LS_RESULTS_KEY, []);
  const localFiltered = templateId ? localAll.filter((r) => r.templateId === templateId) : localAll;
  if (isFirestoreQuotaCooldownActive()) {
    inMemoryResultsCache.set(cacheKey, { data: localFiltered, expiresAt: now + 60 * 1000 });
    return localFiltered;
  }

  try {
    const colRef = collection(db, 'omrResults');
    const q = templateId
      ? query(colRef, where('templateId', '==', templateId))
      : query(colRef, orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    const remote = snap.docs.map((d) => ({ ...d.data(), id: d.id } as OMRGradedRecord));

    const map = new Map<string, OMRGradedRecord>();
    localFiltered.forEach((r) => map.set(r.id, r));
    remote.forEach((r) => {
      const existing = map.get(r.id);
      map.set(r.id, existing ? pickNewerByTime(existing, r) : r);
    });

    const combined = Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    // Keep full local cache synced
    const allMap = new Map<string, OMRGradedRecord>();
    localAll.forEach((r) => allMap.set(r.id, r));
    combined.forEach((r) => {
      const existing = allMap.get(r.id);
      allMap.set(r.id, existing ? pickNewerByTime(existing, r) : r);
    });
    writeLocalJson(
      LS_RESULTS_KEY,
      Array.from(allMap.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
    );

    inMemoryResultsCache.set(cacheKey, { data: combined, expiresAt: Date.now() + OMR_CACHE_TTL_MS });
    return combined;
  } catch (err) {
    if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
    console.warn('getOMRResults Firestore fallback to local:', err);
    inMemoryResultsCache.set(cacheKey, { data: localFiltered, expiresAt: Date.now() + 60 * 1000 });
    return localFiltered;
  }
}

/**
 * Bidirectional sync helper for phone <-> desktop workflow:
 * pushes any locally cached templates/results that are missing or newer, then pulls fresh cloud state.
 */
export async function syncAllOMRDataFromCloud(templateId?: string): Promise<{
  templates: OMRTemplateConfig[];
  results: OMRGradedRecord[];
  synced: boolean;
  syncedAt: string;
}> {
  const syncedAt = new Date().toISOString();
  if (isFirestoreQuotaCooldownActive()) {
    const localTemplates = readLocalJson<OMRTemplateConfig[]>(LS_TEMPLATES_KEY, []);
    const localAll = readLocalJson<OMRGradedRecord[]>(LS_RESULTS_KEY, []);
    const results = templateId ? localAll.filter((r) => r.templateId === templateId) : localAll;
    return { templates: localTemplates, results, synced: false, syncedAt };
  }
  try {
    // 1. Fetch remote templates and push any newer local templates
    const localTemplates = readLocalJson<OMRTemplateConfig[]>(LS_TEMPLATES_KEY, []);
    const tplSnap = await getDocs(collection(db, 'omrTemplates'));
    const remoteTplMap = new Map<string, OMRTemplateConfig>();
    tplSnap.docs.forEach((d) => {
      remoteTplMap.set(d.id, { ...d.data(), id: d.id } as OMRTemplateConfig);
    });

    const mergedTplMap = new Map<string, OMRTemplateConfig>(remoteTplMap);
    for (const lt of localTemplates) {
      const rt = remoteTplMap.get(lt.id);
      const ltTime = new Date(lt.updatedAt || lt.createdAt || 0).getTime() || 0;
      const rtTime = rt ? new Date(rt.updatedAt || rt.createdAt || 0).getTime() || 0 : -1;
      if (!rt || ltTime > rtTime) {
        mergedTplMap.set(lt.id, lt);
        await setDoc(doc(db, 'omrTemplates', lt.id), sanitizeForFirestore(lt), { merge: true });
      }
    }
    const templates = Array.from(mergedTplMap.values()).sort(
      (a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
    );
    writeLocalJson(LS_TEMPLATES_KEY, templates);

    // 2. Fetch remote results and push any newer local results
    const localResults = readLocalJson<OMRGradedRecord[]>(LS_RESULTS_KEY, []);
    const colRef = collection(db, 'omrResults');
    const q = templateId
      ? query(colRef, where('templateId', '==', templateId))
      : query(colRef, orderBy('createdAt', 'desc'));
    const resSnap = await getDocs(q);
    const remoteResMap = new Map<string, OMRGradedRecord>();
    resSnap.docs.forEach((d) => {
      remoteResMap.set(d.id, { ...d.data(), id: d.id } as OMRGradedRecord);
    });

    const scopedLocal = templateId
      ? localResults.filter((r) => r.templateId === templateId)
      : localResults;
    const mergedResMap = new Map<string, OMRGradedRecord>(remoteResMap);
    for (const lr of scopedLocal) {
      const rr = remoteResMap.get(lr.id);
      const lrTime = new Date(lr.updatedAt || lr.createdAt || 0).getTime() || 0;
      const rrTime = rr ? new Date(rr.updatedAt || rr.createdAt || 0).getTime() || 0 : -1;
      if (!rr || lrTime > rrTime) {
        mergedResMap.set(lr.id, lr);
        await setDoc(doc(db, 'omrResults', lr.id), sanitizeForFirestore(lr), { merge: true });
      }
    }
    const results = Array.from(mergedResMap.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    const allMap = new Map<string, OMRGradedRecord>();
    localResults.forEach((r) => allMap.set(r.id, r));
    results.forEach((r) => {
      const existing = allMap.get(r.id);
      allMap.set(r.id, existing ? pickNewerByTime(existing, r) : r);
    });
    writeLocalJson(
      LS_RESULTS_KEY,
      Array.from(allMap.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
    );

    invalidateOMRCaches();
    return { templates, results, synced: true, syncedAt };
  } catch (err) {
    if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
    console.warn('syncAllOMRDataFromCloud note:', err);
    const localTemplates = readLocalJson<OMRTemplateConfig[]>(LS_TEMPLATES_KEY, []);
    const localAll = readLocalJson<OMRGradedRecord[]>(LS_RESULTS_KEY, []);
    const results = templateId ? localAll.filter((r) => r.templateId === templateId) : localAll;
    return { templates: localTemplates, results, synced: false, syncedAt };
  }
}

export async function saveOMRGradedResult(
  record: OMRGradedRecord,
  sheetImage?: { dataUrl: string; width: number; height: number } | null,
  linkedQuestions?: Question[],
  linkedExam?: Exam | null
): Promise<{ result: OMRGradedRecord; firestoreSynced: boolean }> {
  const now = new Date().toISOString();
  const hasImg = Boolean(sheetImage?.dataUrl) || record.hasImage;
  const savedRecord: OMRGradedRecord = {
    ...record,
    hasImage: hasImg,
    updatedAt: now,
    createdAt: record.createdAt || now,
  };

  // Strip heavy bubble measurement arrays from persisted record to keep Firestore docs ultra-light
  const compactRecord: OMRGradedRecord = {
    ...savedRecord,
    part1Results: savedRecord.part1Results.map((r) => ({
      ...r,
      reading: {
        ...r.reading,
        bubbles: [],
      },
    })),
    part2Results: savedRecord.part2Results.map((p2) => ({
      ...p2,
      items: {
        a: { ...p2.items.a, reading: { ...p2.items.a.reading, bubbles: [] } },
        b: { ...p2.items.b, reading: { ...p2.items.b.reading, bubbles: [] } },
        c: { ...p2.items.c, reading: { ...p2.items.c.reading, bubbles: [] } },
        d: { ...p2.items.d, reading: { ...p2.items.d.reading, bubbles: [] } },
      },
    })),
    part3ShortResults: (savedRecord.part3ShortResults || []).map((sr) => ({
      ...sr,
      reading: {
        ...sr.reading,
        columns: (sr.reading?.columns || []).map((col) => ({
          ...col,
          bubbles: [],
        })),
      },
    })),
  };

  // 1. Persist locally first for instant reliability (scores in localStorage, full sheet images in IndexedDB)
  const localAll = readLocalJson<OMRGradedRecord[]>(LS_RESULTS_KEY, []);
  writeLocalJson(LS_RESULTS_KEY, [
    compactRecord,
    ...localAll.filter((r) => r.id !== compactRecord.id),
  ]);
  inMemoryResultsCache.clear();

  let imgDoc: OMRSheetImageRecord | null = null;
  if (sheetImage?.dataUrl) {
    imgDoc = {
      id: compactRecord.id,
      resultId: compactRecord.id,
      templateId: compactRecord.templateId,
      imageDataUrl: sheetImage.dataUrl,
      width: sheetImage.width,
      height: sheetImage.height,
      createdAt: now,
    };
    const storedInIDB = await putOMRSheetImageLocal(imgDoc);
    if (!storedInIDB) {
      // Fallback to localStorage only if IndexedDB is unavailable
      const imgCache = readLocalJson<Record<string, OMRSheetImageRecord>>(LS_IMAGES_KEY, {});
      imgCache[compactRecord.id] = imgDoc;
      const entries = Object.values(imgCache).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      const trimmed: Record<string, OMRSheetImageRecord> = {};
      entries.slice(0, 12).forEach((item) => {
        trimmed[item.id] = item;
      });
      writeLocalJson(LS_IMAGES_KEY, trimmed);
    }
  }

  let firestoreSynced = false;
  if (!isFirestoreQuotaCooldownActive()) {
    try {
      await setDoc(doc(db, 'omrResults', compactRecord.id), sanitizeForFirestore(compactRecord), {
        merge: true,
      });
      if (imgDoc) {
        await setDoc(doc(db, 'omrSheetImages', compactRecord.id), sanitizeForFirestore(imgDoc), {
          merge: true,
        });
      }
      firestoreSynced = true;
    } catch (err) {
      if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
      console.warn('saveOMRGradedResult Firestore warning (preserved locally):', err);
    }
  }

  // 2. Also sync into main EduTest `results` if linked to an existing Exam
  if (compactRecord.examId) {
    await syncOMRToExamResults(compactRecord, linkedQuestions, linkedExam);
  }

  return { result: compactRecord, firestoreSynced };
}

export async function getOMRSheetImage(resultId: string): Promise<OMRSheetImageRecord | null> {
  // 1. Check high-capacity IndexedDB first (keeps full class PDF scans locally without 5MB limit)
  const idbHit = await getOMRSheetImageLocal(resultId);
  if (idbHit?.imageDataUrl) {
    return idbHit;
  }

  // 2. Legacy localStorage fallback
  const localCache = readLocalJson<Record<string, OMRSheetImageRecord>>(LS_IMAGES_KEY, {});
  if (localCache[resultId]?.imageDataUrl) {
    return localCache[resultId];
  }

  // 3. Firestore fallback if not in quota cooldown
  if (!isFirestoreQuotaCooldownActive()) {
    try {
      const snap = await getDoc(doc(db, 'omrSheetImages', resultId));
      if (snap.exists()) {
        const remote = snap.data() as OMRSheetImageRecord;
        if (remote?.imageDataUrl) {
          void putOMRSheetImageLocal(remote);
        }
        return remote;
      }
    } catch (err) {
      if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
      console.warn('getOMRSheetImage note:', err);
    }
  }
  return null;
}

export async function deleteOMRGradedResult(resultId: string): Promise<void> {
  const localAll = readLocalJson<OMRGradedRecord[]>(LS_RESULTS_KEY, []);
  writeLocalJson(
    LS_RESULTS_KEY,
    localAll.filter((r) => r.id !== resultId)
  );
  inMemoryResultsCache.clear();
  await deleteOMRSheetImageLocal(resultId);
  const imgCache = readLocalJson<Record<string, OMRSheetImageRecord>>(LS_IMAGES_KEY, {});
  if (imgCache[resultId]) {
    delete imgCache[resultId];
    writeLocalJson(LS_IMAGES_KEY, imgCache);
  }
  if (!isFirestoreQuotaCooldownActive()) {
    try {
      await deleteDoc(doc(db, 'omrResults', resultId));
      await deleteDoc(doc(db, 'omrSheetImages', resultId));
    } catch (err) {
      if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
      console.warn('deleteOMRGradedResult Firestore note:', err);
    }
  }
}

async function syncOMRToExamResults(
  record: OMRGradedRecord,
  linkedQuestions?: Question[],
  linkedExam?: Exam | null
): Promise<void> {
  if (!record.examId) return;
  const answersMap: Record<string, any> = {};
  if (linkedQuestions && linkedQuestions.length > 0) {
    const sortedFallback = [...linkedQuestions].sort(
      (a, b) => (a.questionNumber ?? 0) - (b.questionNumber ?? 0)
    );
    const ordered = linkedExam
      ? resolveOrderedExamQuestionsByCode(linkedExam, linkedQuestions, record.examCode)
      : {
          p1: sortedFallback.filter((q) => (q.type || 'multiple_choice') === 'multiple_choice'),
          p2: sortedFallback.filter((q) => q.type === 'true_false'),
          p3: sortedFallback.filter((q) => q.type === 'fill_blank'),
        };
    const p1Qs = ordered.p1;
    const p2Qs = ordered.p2;
    const p3ShortQs = ordered.p3;
    record.part1Results.forEach((r, idx) => {
      const targetQ = p1Qs[idx];
      if (targetQ && r.selectedOption) {
        answersMap[targetQ.id] = r.selectedOption;
      }
    });
    record.part2Results.forEach((r, idx) => {
      const targetQ = p2Qs[idx];
      if (targetQ) {
        answersMap[targetQ.id] = {
          a: r.items.a.selectedValue === 'Đ' ? true : r.items.a.selectedValue === 'S' ? false : null,
          b: r.items.b.selectedValue === 'Đ' ? true : r.items.b.selectedValue === 'S' ? false : null,
          c: r.items.c.selectedValue === 'Đ' ? true : r.items.c.selectedValue === 'S' ? false : null,
          d: r.items.d.selectedValue === 'Đ' ? true : r.items.d.selectedValue === 'S' ? false : null,
        };
      }
    });
    (record.part3ShortResults || []).forEach((r, idx) => {
      const targetQ = p3ShortQs[idx];
      if (targetQ && r.enteredAnswer) {
        answersMap[targetQ.id] = r.enteredAnswer;
      }
    });
  } else {
    record.part1Results.forEach((r) => {
      if (r.selectedOption) answersMap[`q_${r.questionNumber}`] = r.selectedOption;
    });
  }

  const pct =
    record.maxScore > 0 ? Math.min(100, Math.round((record.totalScore / record.maxScore) * 100)) : 0;

  const examResult: ExamResult = {
    id: record.id,
    attemptId: record.id,
    examId: record.examId,
    studentId: record.sbd || `omr_${record.id}`,
    studentSbd: record.sbd || undefined,
    studentCode: record.sbd || undefined,
    studentName: record.studentName || `Thí sinh SBD ${record.sbd || '---'}`,
    studentEmail: record.sbd ? `SBD: ${record.sbd}` : 'Chấm OMR trực tiếp',
    classId: record.className || 'Khác',
    className: record.className || 'Khác',
    score: record.totalScore,
    maxScore: record.maxScore,
    correctCount: record.correctCount,
    wrongCount: record.wrongCount,
    unattemptedCount: record.blankCount,
    percentage: pct,
    submittedAt: record.createdAt,
    answers: answersMap,
    status: 'completed',
    hasEssay: record.part3Max > 0,
    objectiveScore: Number((record.part1Score + record.part2Score + (record.part3ShortScore || 0)).toFixed(2)),
    hasEssayGraded: record.part3Max > 0,
    essayScore: record.part3EssayScore,
    essayGradedBy: record.gradedBy,
    essayGradedAt: record.updatedAt,
    source: 'omr',
    feedback:
      record.gradingMode === 'manual_sheet'
        ? `Chấm phiếu thường (Thủ công) · Mã đề ${record.examCode}`
        : `Chấm OMR Camera · Mã đề ${record.examCode}${record.needsReview ? ' (Có ô cần rà soát)' : ''}`,
    partScores: {
      part1: {
        earned: record.part1Score,
        max: record.part1Max,
        count: record.part1Results.length,
        correctCount: record.part1Results.filter((r) => r.status === 'correct').length,
      },
      part2: {
        earned: record.part2Score,
        max: record.part2Max,
        count: record.part2Results.length,
      },
      part3:
        (record.part3ShortMax || 0) > 0
          ? {
              earned: record.part3ShortScore || 0,
              max: record.part3ShortMax || 0,
              count: record.part3ShortResults?.length || 0,
              correctCount:
                record.part3ShortResults?.filter((r) => r.status === 'correct').length || 0,
            }
          : undefined,
      part4: {
        earned: record.part3EssayScore,
        max: record.part3Max,
        count: record.part3Max > 0 ? 1 : 0,
      },
    },
  };

  saveLocalResult(examResult);
  try {
    await setDoc(doc(db, 'results', examResult.id), sanitizeForFirestore(examResult), {
      merge: true,
    });
  } catch (err) {
    console.warn('syncOMRToExamResults Firestore note:', err);
  }
}
