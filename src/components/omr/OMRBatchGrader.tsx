import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FolderOpen,
  Image as ImageIcon,
  FileText,
  Play,
  Square,
  RotateCcw,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Clock,
  Eye,
  Save,
  FileSpreadsheet,
  FileDown,
  Search,
  X,
  Unplug,
  HardDrive,
} from 'lucide-react';
import { PlickersStudent, SchoolClass } from '../../types';
import {
  OMRBatchItemStatus,
  OMRBatchQueueItem,
  OMRGradedRecord,
  OMROptionLetter,
  OMRSubKey,
  OMRTemplateConfig,
  OMRTrueFalseValue,
} from '../../types/omr';
import { useAuth } from '../../context/AuthContext';
import { GOOGLE_DRIVE_OMR_SCOPES } from '../../lib/firebase';
import { getPlickersStudents } from '../../services/db';
import { findStudentBySbd } from '../../data/students2026Roster';
import {
  classifySupportedFile,
  closePdfDocumentForOMR,
  decodeImageBlobToPayload,
  openPdfDocumentForOMR,
  processImageDataThroughUnifiedOMR,
  renderAndProcessSinglePdfPage,
  UnifiedOMRProcessOutput,
} from '../../utils/omrBatchProcessor';
import {
  computeOMRScoreBreakdown,
  generateOMRSheetGeometry,
  getObjectiveScoreSummary,
  getPart1ColumnLayout,
  OMRSheetGeometry,
} from '../../utils/omrSheetSpec';
import { OMRColorLegendBar } from './OMRVerificationPanel';
import {
  buildEffectiveAnswersAndStates,
  buildUnifiedOMRStatistics,
  getVerificationKeyPart1,
  getVerificationKeyPart2,
  getVerificationKeyPart3Short,
  mapGradeStatusToSemantic,
  OMR_COLOR_TOKENS,
  OMRChangeLogEntry,
  OMRSelectionTarget,
  OMRVerificationMap,
  serializeOMRTarget,
} from '../../utils/omrGradingUIUtils';
import { OMRSheetInteractiveViewer, OMRZoomLevel } from './OMRSheetInteractiveViewer';
import { OMRVerificationPanel } from './OMRVerificationPanel';
import {
  downloadDriveFileBlob,
  DriveAuthError,
  GoogleDrivePickedItem,
  listSupportedFilesInDriveFolder,
  pickGoogleDriveFiles,
  pickGoogleDriveFolder,
} from '../../services/googleDriveService';
import { exportOMRMultiClassWorkbook } from '../../utils/omrExportUtils';
import { exportBatchResultsReportPdf } from '../../utils/omrSheetExportUtils';

interface OMRBatchGraderProps {
  template: OMRTemplateConfig;
  classes: SchoolClass[];
  graderName: string;
  existingResults: OMRGradedRecord[];
  onSaveResult: (
    record: OMRGradedRecord,
    sheetImage: { dataUrl: string; width: number; height: number } | null
  ) => Promise<void>;
}

const BATCH_STATUS_LABEL: Record<OMRBatchItemStatus, string> = {
  pending: 'Chờ chấm',
  processing: 'Đang xử lý',
  graded: 'Đã chấm',
  needs_review: 'Cần kiểm tra',
  error: 'Lỗi xử lý',
  saved: 'Đã lưu',
};

export const OMRBatchGrader: React.FC<OMRBatchGraderProps> = ({
  template,
  classes,
  graderName,
  existingResults,
  onSaveResult,
}) => {
  const {
    getGoogleAccessToken,
    requestGoogleScopes,
    disconnectGoogleWorkspace,
    hasGoogleDriveAccess,
  } = useAuth();

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const imagesInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<boolean>(false);
  const queueRef = useRef<OMRBatchQueueItem[]>([]);

  const [queue, setQueue] = useState<OMRBatchQueueItem[]>([]);
  queueRef.current = queue;

  const [selectedClass, setSelectedClass] = useState<string>(classes[0]?.name || 'Khác');
  const [classStudents, setClassStudents] = useState<PlickersStudent[]>([]);
  const [duplicatePolicy, setDuplicatePolicy] = useState<'skip' | 'overwrite'>('skip');

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isPreparingFiles, setIsPreparingFiles] = useState<boolean>(false);
  const [isSavingBatch, setIsSavingBatch] = useState<boolean>(false);
  const [driveLoading, setDriveLoading] = useState<boolean>(false);
  const [driveFolderName, setDriveFolderName] = useState<string | null>(null);

  const [banner, setBanner] = useState<{ type: 'info' | 'success' | 'warn' | 'error'; text: string } | null>(
    null
  );
  const [statusFilter, setStatusFilter] = useState<'ALL' | OMRBatchItemStatus>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Inspection & Manual Override Modal
  const [inspectingId, setInspectingId] = useState<string | null>(null);
  const [batchVerificationMaps, setBatchVerificationMaps] = useState<
    Record<string, OMRVerificationMap>
  >({});
  const [batchChangeLogs, setBatchChangeLogs] = useState<
    Record<string, OMRChangeLogEntry[]>
  >({});
  const [inspectTarget, setInspectTarget] = useState<OMRSelectionTarget | null>(null);
  const [inspectZoom, setInspectZoom] = useState<OMRZoomLevel>(100);
  const [inspectPreviewMode, setInspectPreviewMode] = useState<'overlay' | 'warped' | 'original'>('original');
  const [inspectShowRegions, setInspectShowRegions] = useState<boolean>(true);
  const [inspectScrollSeq, setInspectScrollSeq] = useState<number>(0);
  const inspectRightRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    if (!selectedClass || selectedClass === 'Khác') {
      setClassStudents([]);
      return;
    }
    getPlickersStudents(selectedClass)
      .then((list: PlickersStudent[]) => setClassStudents(list))
      .catch(() => setClassStudents([]));
  }, [selectedClass]);

  useEffect(() => {
    setQueue((prev) => {
      const hasScanned = prev.some((it) => it.gradedRecord && it.status !== 'saved');
      if (!hasScanned) return prev;
      let changed = false;
      const next = prev.map((it) => {
        if (!it.gradedRecord || it.status === 'saved' || it.status === 'pending' || it.status === 'processing' || it.status === 'error') {
          return it;
        }
        const vMap = batchVerificationMaps[it.id] || {};
        const eff = buildEffectiveAnswersAndStates({
          template,
          analysis: it.analysis || null,
          locked: true,
          part1Edits: it.part1Edits,
          part2Edits: it.part2Edits,
          part3ShortEdits: it.part3ShortEdits || {},
          verificationMap: vMap,
        });
        const breakdown = computeOMRScoreBreakdown({
          template,
          examCode: it.examCode || '__UNREADABLE__',
          part1Answers: eff.part1Answers,
          part2Answers: eff.part2Answers,
          part1States: eff.part1States,
          part2States: eff.part2States,
          part3ShortAnswers: eff.part3ShortAnswers,
          part3ShortReadings: eff.part3ShortReadings,
          part3EssayScore: it.part3Score,
        });
        const prevRec = it.gradedRecord;
        if (
          prevRec.part1Score === breakdown.part1Score &&
          prevRec.part2Score === breakdown.part2Score &&
          prevRec.part3ShortScore === breakdown.part3ShortScore &&
          prevRec.totalScore === breakdown.totalScore &&
          prevRec.correctCount === breakdown.correctCount &&
          prevRec.wrongCount === breakdown.wrongCount &&
          prevRec.needsReview === breakdown.needsReview
        ) {
          return it;
        }
        changed = true;
        return {
          ...it,
          gradedRecord: {
            ...prevRec,
            part1Results: breakdown.part1Results,
            part2Results: breakdown.part2Results,
            part3ShortResults: breakdown.part3ShortResults,
            part1Score: breakdown.part1Score,
            part1Max: breakdown.part1Max,
            part2Score: breakdown.part2Score,
            part2Max: breakdown.part2Max,
            part3ShortScore: breakdown.part3ShortScore,
            part3ShortMax: breakdown.part3ShortMax,
            part3EssayScore: breakdown.part3EssayScore,
            part3Max: breakdown.part3Max,
            totalScore: breakdown.totalScore,
            maxScore: breakdown.maxScore,
            correctCount: breakdown.correctCount,
            wrongCount: breakdown.wrongCount,
            blankCount: breakdown.blankCount,
            multipleCount: breakdown.multipleCount,
            ambiguousCount: breakdown.ambiguousCount,
            needsReview: breakdown.needsReview,
            updatedAt: new Date().toISOString(),
          },
        };
      });
      return changed ? next : prev;
    });
  }, [template, batchVerificationMaps]);

  const inspectingItem = useMemo(
    () => queue.find((item) => item.id === inspectingId) || null,
    [queue, inspectingId]
  );

  const inspectingGeometry = useMemo(() => {
    const a = inspectingItem?.analysis;
    if (a?.customGeometry) {
      return a.customGeometry as OMRSheetGeometry;
    }
    return generateOMRSheetGeometry({
      schemaVersion: a?.detectedSchemaVersion ?? template.schemaVersion,
      sbdDigits: template.sbdDigits,
      examCodeDigits: template.examCodeDigits,
      part1Count: template.part1Count,
      part2Count: template.part2Count,
      part3ShortCount: template.part3ShortCount,
      includePart3Essay: template.includePart3Essay,
      sheetLayout: {
        ...(template.sheetLayout || {}),
        part1Cols: a?.detectedPart1Cols ?? template.sheetLayout?.part1Cols,
      },
    });
  }, [inspectingItem?.analysis, template]);

  const inspectingVerificationMap = inspectingItem
    ? batchVerificationMaps[inspectingItem.id] || {}
    : {};

  const inspectingChangeLogs = inspectingItem
    ? batchChangeLogs[inspectingItem.id] || []
    : [];

  const inspectingEffective = useMemo(() => {
    if (!inspectingItem) return null;
    return buildEffectiveAnswersAndStates({
      template,
      analysis: inspectingItem.analysis || null,
      locked: true,
      part1Edits: inspectingItem.part1Edits,
      part2Edits: inspectingItem.part2Edits,
      part3ShortEdits: inspectingItem.part3ShortEdits || {},
      verificationMap: inspectingVerificationMap,
    });
  }, [inspectingItem, template, inspectingVerificationMap]);

  const inspectingBreakdown = useMemo(() => {
    if (!inspectingItem || !inspectingEffective) return null;
    return computeOMRScoreBreakdown({
      template,
      examCode: inspectingItem.examCode || '__UNREADABLE__',
      part1Answers: inspectingEffective.part1Answers,
      part2Answers: inspectingEffective.part2Answers,
      part1States: inspectingEffective.part1States,
      part2States: inspectingEffective.part2States,
      part3ShortAnswers: inspectingEffective.part3ShortAnswers,
      part3ShortReadings: inspectingEffective.part3ShortReadings,
      part3EssayScore: inspectingItem.part3Score,
    });
  }, [inspectingItem, inspectingEffective, template]);

  const inspectingStats = useMemo(() => {
    if (!inspectingItem || !inspectingEffective || !inspectingBreakdown) return null;
    return buildUnifiedOMRStatistics({
      template,
      examCode: inspectingItem.examCode || '__UNREADABLE__',
      breakdown: inspectingBreakdown,
      analysis: inspectingItem.analysis || null,
      verificationMap: inspectingVerificationMap,
      part1Answers: inspectingEffective.part1Answers,
      part2Answers: inspectingEffective.part2Answers,
      part3ShortAnswers: inspectingEffective.part3ShortAnswers,
    });
  }, [
    inspectingItem,
    inspectingEffective,
    inspectingBreakdown,
    inspectingVerificationMap,
    template,
  ]);

  // Map existing saved SBD -> record ID for duplicate protection
  const existingBySbd = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of existingResults) {
      const clean = (r.sbd || '').trim();
      if (clean && !clean.includes('?')) {
        map.set(clean, r.id);
      }
    }
    return map;
  }, [existingResults]);

  // Progress KPIs
  const metrics = useMemo(() => {
    const distinctFiles = new Set(queue.map((q) => q.driveFileId || q.relativePath || q.fileName));
    const totalPages = queue.length;
    const gradedCount = queue.filter((q) => q.status === 'graded' || q.status === 'saved').length;
    const savedCount = queue.filter((q) => q.status === 'saved').length;
    const reviewCount = queue.filter((q) => q.status === 'needs_review').length;
    const errorCount = queue.filter((q) => q.status === 'error').length;
    const completedCount = gradedCount + reviewCount + errorCount;
    const percent = totalPages > 0 ? Math.round((completedCount / totalPages) * 100) : 0;
    const readyToSaveCount = queue.filter((q) => q.status === 'graded' && q.gradedRecord).length;
    return {
      totalFiles: distinctFiles.size,
      totalPages,
      gradedCount,
      savedCount,
      reviewCount,
      errorCount,
      completedCount,
      percent,
      readyToSaveCount,
    };
  }, [queue]);

  const filteredQueue = useMemo(() => {
    const qLower = searchTerm.trim().toLowerCase();
    return queue.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (qLower) {
        const hay = `${item.fileName} ${item.sbd} ${item.studentName} ${item.examCode}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });
  }, [queue, statusFilter, searchTerm]);

  const createBlankItem = (partial: Omit<OMRBatchQueueItem, 'index' | 'part1Edits' | 'part2Edits' | 'part3Score' | 'notes' | 'reviewReasons'>): OMRBatchQueueItem => ({
    ...partial,
    index: 0,
    part1Edits: {},
    part2Edits: {},
    part3Score: 0,
    notes: '',
    reviewReasons: [],
  });

  const appendQueueItems = (newItems: OMRBatchQueueItem[]) => {
    setQueue((prev) => {
      const combined = [...prev, ...newItems].map((item, idx) => ({
        ...item,
        index: idx + 1,
      }));
      return combined;
    });
  };

  // ==================== LOCAL FILES / FOLDER / PDF ENQUEUE ====================

  const handleEnqueueLocalFiles = async (
    fileList: FileList | null,
    sourceType: 'folder' | 'images' | 'pdf'
  ) => {
    if (!fileList || fileList.length === 0) return;
    setIsPreparingFiles(true);
    setBanner(null);

    try {
      const files = Array.from(fileList).sort((a, b) => {
        const pa = (a as any).webkitRelativePath || a.name;
        const pb = (b as any).webkitRelativePath || b.name;
        return pa.localeCompare(pb, 'vi', { numeric: true });
      });

      const itemsToAdd: OMRBatchQueueItem[] = [];
      let skippedUnsupported = 0;

      for (const file of files) {
        const relPath = ((file as any).webkitRelativePath as string) || file.name;
        const kind = classifySupportedFile(file.name, file.type);

        if (kind === 'unsupported') {
          // Ignore hidden OS metadata files quietly, count other unsupported docs
          if (!file.name.startsWith('.') && file.name !== 'Thumbs.db') {
            skippedUnsupported++;
          }
          continue;
        }

        if (sourceType === 'images' && kind !== 'image') {
          skippedUnsupported++;
          continue;
        }
        if (sourceType === 'pdf' && kind !== 'pdf') {
          skippedUnsupported++;
          continue;
        }

        if (kind === 'image') {
          itemsToAdd.push(
            createBlankItem({
              id: `batch_img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
              fileName: file.name,
              relativePath: relPath,
              pageNumber: 1,
              totalPages: 1,
              sourceType,
              mimeType: file.type || 'image/jpeg',
              fileSize: file.size,
              localFile: file,
              status: 'pending',
              sbd: '',
              studentName: '',
              className: selectedClass,
              examCode: '',
            })
          );
        } else {
          // PDF: validate & read page count right away without rendering pixels into RAM
          try {
            const { pdfDoc, numPages } = await openPdfDocumentForOMR(file);
            await closePdfDocumentForOMR(pdfDoc);
            for (let p = 1; p <= numPages; p++) {
              itemsToAdd.push(
                createBlankItem({
                  id: `batch_pdf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}_p${p}`,
                  fileName: file.name,
                  relativePath: relPath,
                  pageNumber: p,
                  totalPages: numPages,
                  sourceType: sourceType === 'folder' ? 'folder' : 'pdf',
                  mimeType: 'application/pdf',
                  fileSize: file.size,
                  localFile: file,
                  status: 'pending',
                  sbd: '',
                  studentName: '',
                  className: selectedClass,
                  examCode: '',
                })
              );
            }
          } catch (err) {
            itemsToAdd.push(
              createBlankItem({
                id: `batch_pdferr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                fileName: file.name,
                relativePath: relPath,
                pageNumber: 1,
                totalPages: 1,
                sourceType: sourceType === 'folder' ? 'folder' : 'pdf',
                mimeType: 'application/pdf',
                fileSize: file.size,
                localFile: file,
                status: 'error',
                errorMessage: err instanceof Error ? err.message : 'File PDF không hợp lệ.',
                sbd: '',
                studentName: '',
                className: selectedClass,
                examCode: '',
              })
            );
          }
        }
      }

      if (itemsToAdd.length > 0) {
        appendQueueItems(itemsToAdd);
        setBanner({
          type: 'info',
          text: `Đã thêm ${itemsToAdd.length} trang bài thi vào hàng đợi.${
            skippedUnsupported > 0
              ? ` (Đã bỏ qua ${skippedUnsupported} tệp không phải ảnh/PDF.)`
              : ''
          }`,
        });
      } else {
        setBanner({
          type: 'warn',
          text: 'Không tìm thấy ảnh (.jpg, .png, .webp) hoặc file .pdf hợp lệ trong nguồn vừa chọn.',
        });
      }
    } finally {
      setIsPreparingFiles(false);
    }
  };

  // ==================== GOOGLE DRIVE + PICKER ====================

  const ensureDriveToken = async (forcePrompt = false): Promise<string | null> => {
    if (!forcePrompt) {
      const existing = await getGoogleAccessToken();
      if (existing && hasGoogleDriveAccess) return existing;
    }
    const token = await requestGoogleScopes(GOOGLE_DRIVE_OMR_SCOPES);
    if (!token) {
      setBanner({
        type: 'warn',
        text: 'Bạn chưa cấp quyền hoặc đã đóng cửa sổ kết nối Google Drive.',
      });
    }
    return token;
  };

  const handleConnectGoogleDrive = async () => {
    setDriveLoading(true);
    setBanner(null);
    try {
      const token = await ensureDriveToken(true);
      if (token) {
        setBanner({
          type: 'success',
          text: 'Đã kết nối Google Drive thành công. Hãy chọn thư mục hoặc tệp bài thi.',
        });
      }
    } finally {
      setDriveLoading(false);
    }
  };

  const enqueueDrivePickedItems = (driveFiles: GoogleDrivePickedItem[], folderTitle?: string) => {
    const valid = driveFiles.filter((f) => classifySupportedFile(f.name, f.mimeType) !== 'unsupported');
    if (valid.length === 0) {
      setBanner({
        type: 'warn',
        text: folderTitle
          ? `Thư mục "${folderTitle}" chưa có ảnh (.jpg, .png) hoặc file PDF nào.`
          : 'Không có tệp ảnh hoặc PDF hợp lệ được chọn từ Google Drive.',
      });
      return;
    }

    const newItems = valid.map((f) =>
      createBlankItem({
        id: `batch_drv_${f.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        fileName: f.name,
        relativePath: folderTitle ? `${folderTitle}/${f.name}` : f.name,
        pageNumber: 1,
        totalPages: 1, // PDF pages on Drive will auto-expand cleanly when downloaded & processed
        sourceType: 'google_drive',
        mimeType: f.mimeType,
        fileSize: f.size,
        driveFileId: f.id,
        status: 'pending',
        sbd: '',
        studentName: '',
        className: selectedClass,
        examCode: '',
      })
    );

    appendQueueItems(newItems);
    setBanner({
      type: 'info',
      text: `Đã đưa ${newItems.length} tệp từ Google Drive${
        folderTitle ? ` ("${folderTitle}")` : ''
      } vào hàng đợi chấm.`,
    });
  };

  const handlePickDriveFolder = async () => {
    setDriveLoading(true);
    setBanner(null);
    try {
      const token = await ensureDriveToken(false);
      if (!token) return;
      const folder = await pickGoogleDriveFolder(token);
      if (!folder) return;

      setDriveFolderName(folder.name);
      const filesInFolder = await listSupportedFilesInDriveFolder(token, folder.id);
      enqueueDrivePickedItems(filesInFolder, folder.name);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        disconnectGoogleWorkspace();
        setBanner({ type: 'warn', text: err.message });
      } else {
        setBanner({
          type: 'error',
          text: err instanceof Error ? err.message : 'Không thể mở thư mục Google Drive.',
        });
      }
    } finally {
      setDriveLoading(false);
    }
  };

  const handlePickDriveFiles = async () => {
    setDriveLoading(true);
    setBanner(null);
    try {
      const token = await ensureDriveToken(false);
      if (!token) return;
      const picked = await pickGoogleDriveFiles(token);
      if (picked.length > 0) {
        enqueueDrivePickedItems(picked);
      }
    } catch (err) {
      if (err instanceof DriveAuthError) {
        disconnectGoogleWorkspace();
        setBanner({ type: 'warn', text: err.message });
      } else {
        setBanner({
          type: 'error',
          text: err instanceof Error ? err.message : 'Không thể chọn tệp từ Google Drive.',
        });
      }
    } finally {
      setDriveLoading(false);
    }
  };

  // ==================== UNIFIED BATCH PROCESSING LOOP ====================

  const applyOutputToItem = (
    item: OMRBatchQueueItem,
    output: UnifiedOMRProcessOutput,
    previewImage: { dataUrl: string; width: number; height: number },
    seenBatchSbds: Set<string>
  ): OMRBatchQueueItem => {
    const cleanSbd = (output.sbd || '').trim();
    const dupId =
      cleanSbd && !cleanSbd.includes('?')
        ? existingBySbd.get(cleanSbd) || (seenBatchSbds.has(cleanSbd) ? 'batch_dup' : undefined)
        : undefined;
    if (cleanSbd && !cleanSbd.includes('?')) {
      seenBatchSbds.add(cleanSbd);
    }

    return {
      ...item,
      status: output.status,
      errorMessage: undefined,
      reviewReasons: output.reviewReasons,
      isBlankPage: output.isBlankPage,
      isNonOMRPage: output.isNonOMRPage,
      analysis: output.analysis,
      sbd: output.sbd,
      studentName: output.studentName,
      className: output.className,
      examCode: output.examCode,
      part1Edits: output.part1Edits,
      part2Edits: output.part2Edits,
      part3ShortEdits: output.part3ShortEdits,
      part3Score: 0,
      notes: output.gradedRecord.notes || '',
      gradedRecord: output.gradedRecord,
      previewImage,
      duplicateOfRecordId: dupId,
    };
  };

  const updateSingleQueueItem = (targetId: string, updater: (prev: OMRBatchQueueItem) => OMRBatchQueueItem) => {
    setQueue((prev) => prev.map((it) => (it.id === targetId ? updater(it) : it)));
  };

  const handleStartBatch = async () => {
    const pendingItems = queueRef.current.filter((it) => it.status === 'pending');
    if (pendingItems.length === 0) {
      setBanner({ type: 'info', text: 'Không có trang nào đang chờ chấm.' });
      return;
    }

    abortRef.current = false;
    setIsRunning(true);
    setBanner(null);

    const seenBatchSbds = new Set<string>(
      queueRef.current
        .filter((q) => q.sbd && !q.sbd.includes('?') && (q.status === 'graded' || q.status === 'saved'))
        .map((q) => q.sbd.trim())
    );

    // Group contiguous pages sharing the same local File so each multi-page PDF is opened ONCE
    // and its pages are rendered & discarded one-by-one in strict memory-safe order.
    let i = 0;
    const snapshot = [...queueRef.current];

    while (i < snapshot.length) {
      if (abortRef.current) break;

      const currentItem = queueRef.current.find((q) => q.id === snapshot[i].id);
      if (!currentItem || currentItem.status !== 'pending') {
        i++;
        continue;
      }

      const kind = classifySupportedFile(currentItem.fileName, currentItem.mimeType);

      // 1. GOOGLE DRIVE FILE (Image or multi-page PDF)
      if (currentItem.sourceType === 'google_drive' && currentItem.driveFileId) {
        updateSingleQueueItem(currentItem.id, (p) => ({ ...p, status: 'processing' }));
        try {
          const token = await getGoogleAccessToken();
          if (!token) {
            throw new DriveAuthError('Phiên Google Drive đã hết hạn. Vui lòng kết nối lại Google Drive.');
          }
          const blob = await downloadDriveFileBlob(token, currentItem.driveFileId);

          if (kind === 'pdf') {
            const { pdfDoc, numPages } = await openPdfDocumentForOMR(blob);
            try {
              // Expand 1 placeholder Drive PDF entry into 1..N exact page entries in place
              const expandedIds: string[] = [currentItem.id];
              if (numPages > 1) {
                const extraPages: OMRBatchQueueItem[] = [];
                for (let pNum = 2; pNum <= numPages; pNum++) {
                  const newId = `${currentItem.id}_p${pNum}`;
                  expandedIds.push(newId);
                  extraPages.push(
                    createBlankItem({
                      id: newId,
                      fileName: currentItem.fileName,
                      relativePath: currentItem.relativePath,
                      pageNumber: pNum,
                      totalPages: numPages,
                      sourceType: 'google_drive',
                      mimeType: 'application/pdf',
                      fileSize: currentItem.fileSize,
                      driveFileId: currentItem.driveFileId,
                      status: 'pending',
                      sbd: '',
                      studentName: '',
                      className: currentItem.className,
                      examCode: '',
                    })
                  );
                }
                setQueue((prev) => {
                  const idx = prev.findIndex((x) => x.id === currentItem.id);
                  if (idx === -1) return prev;
                  const updatedFirst = { ...prev[idx], totalPages: numPages, pageNumber: 1 };
                  const next = [
                    ...prev.slice(0, idx),
                    updatedFirst,
                    ...extraPages,
                    ...prev.slice(idx + 1),
                  ];
                  return next.map((x, k) => ({ ...x, index: k + 1 }));
                });
              }

              for (let pNum = 1; pNum <= numPages; pNum++) {
                if (abortRef.current) break;
                const pageItemId = expandedIds[pNum - 1];
                updateSingleQueueItem(pageItemId, (p) => ({ ...p, status: 'processing' }));
                try {
                  const recId = `omr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
                  const { output, previewImage } = await renderAndProcessSinglePdfPage(
                    pdfDoc,
                    pNum,
                    template,
                    {
                      recordId: recId,
                      defaultClassName: currentItem.className,
                      graderName,
                      rosterStudents: classStudents,
                      sourceLabel: `Google Drive · ${currentItem.fileName} tr.${pNum}`,
                    }
                  );
                  updateSingleQueueItem(pageItemId, (prev) =>
                    applyOutputToItem(prev, output, previewImage, seenBatchSbds)
                  );
                } catch (pageErr) {
                  updateSingleQueueItem(pageItemId, (prev) => ({
                    ...prev,
                    status: 'error',
                    errorMessage:
                      pageErr instanceof Error ? pageErr.message : `Lỗi xử lý trang ${pNum}.`,
                  }));
                }
                await new Promise((r) => setTimeout(r, 0));
              }
            } finally {
              await closePdfDocumentForOMR(pdfDoc);
            }
          } else {
            const decoded = await decodeImageBlobToPayload(blob);
            const recId = `omr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            const output = processImageDataThroughUnifiedOMR(decoded.imageData, template, {
              recordId: recId,
              defaultClassName: currentItem.className,
              graderName,
              rosterStudents: classStudents,
              hasPreviewImage: Boolean(decoded.previewImage.dataUrl),
              sourceLabel: `Google Drive · ${currentItem.fileName}`,
            });
            updateSingleQueueItem(currentItem.id, (prev) =>
              applyOutputToItem(prev, output, decoded.previewImage, seenBatchSbds)
            );
          }
        } catch (err) {
          if (err instanceof DriveAuthError) {
            disconnectGoogleWorkspace();
            updateSingleQueueItem(currentItem.id, (prev) => ({
              ...prev,
              status: 'error',
              errorMessage: err.message,
            }));
            setBanner({ type: 'warn', text: err.message });
            abortRef.current = true;
            break;
          }
          updateSingleQueueItem(currentItem.id, (prev) => ({
            ...prev,
            status: 'error',
            errorMessage: err instanceof Error ? err.message : 'Lỗi tải từ Google Drive.',
          }));
        }
        i++;
        await new Promise((r) => setTimeout(r, 0));
        continue;
      }

      // 2. LOCAL MULTI-PAGE PDF GROUP
      if (kind === 'pdf' && currentItem.localFile) {
        const targetFile = currentItem.localFile;
        const groupedIndices: number[] = [];
        let j = i;
        while (j < snapshot.length && snapshot[j].localFile === targetFile) {
          const live = queueRef.current.find((q) => q.id === snapshot[j].id);
          if (live && live.status === 'pending') {
            groupedIndices.push(j);
          }
          j++;
        }

        let pdfHandle: Awaited<ReturnType<typeof openPdfDocumentForOMR>>['pdfDoc'] | null = null;
        try {
          const opened = await openPdfDocumentForOMR(targetFile);
          pdfHandle = opened.pdfDoc;

          for (const snapIdx of groupedIndices) {
            if (abortRef.current) break;
            const pageItem = queueRef.current.find((q) => q.id === snapshot[snapIdx].id);
            if (!pageItem || pageItem.status !== 'pending') continue;

            updateSingleQueueItem(pageItem.id, (p) => ({ ...p, status: 'processing' }));
            try {
              const recId = `omr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
              const { output, previewImage } = await renderAndProcessSinglePdfPage(
                pdfHandle,
                pageItem.pageNumber,
                template,
                {
                  recordId: recId,
                  defaultClassName: pageItem.className,
                  graderName,
                  rosterStudents: classStudents,
                  sourceLabel: `${pageItem.fileName} · Trang ${pageItem.pageNumber}/${pageItem.totalPages}`,
                }
              );
              updateSingleQueueItem(pageItem.id, (prev) =>
                applyOutputToItem(prev, output, previewImage, seenBatchSbds)
              );
            } catch (pageErr) {
              updateSingleQueueItem(pageItem.id, (prev) => ({
                ...prev,
                status: 'error',
                errorMessage:
                  pageErr instanceof Error
                    ? pageErr.message
                    : `Không xử lý được trang ${pageItem.pageNumber}.`,
              }));
            }
            // Yield to event loop so React updates progress smoothly & Cancel responds immediately
            await new Promise((r) => setTimeout(r, 0));
          }
        } catch (pdfErr) {
          const msg = pdfErr instanceof Error ? pdfErr.message : 'File PDF không đọc được.';
          for (const snapIdx of groupedIndices) {
            updateSingleQueueItem(snapshot[snapIdx].id, (prev) => ({
              ...prev,
              status: 'error',
              errorMessage: msg,
            }));
          }
        } finally {
          await closePdfDocumentForOMR(pdfHandle);
        }

        i = j;
        continue;
      }

      // 3. LOCAL SINGLE IMAGE FILE
      if (kind === 'image' && currentItem.localFile) {
        updateSingleQueueItem(currentItem.id, (p) => ({ ...p, status: 'processing' }));
        try {
          const decoded = await decodeImageBlobToPayload(currentItem.localFile);
          const recId = `omr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          const output = processImageDataThroughUnifiedOMR(decoded.imageData, template, {
            recordId: recId,
            defaultClassName: currentItem.className,
            graderName,
            rosterStudents: classStudents,
            hasPreviewImage: Boolean(decoded.previewImage.dataUrl),
            sourceLabel: currentItem.fileName,
          });
          updateSingleQueueItem(currentItem.id, (prev) =>
            applyOutputToItem(prev, output, decoded.previewImage, seenBatchSbds)
          );
        } catch (imgErr) {
          updateSingleQueueItem(currentItem.id, (prev) => ({
            ...prev,
            status: 'error',
            errorMessage: imgErr instanceof Error ? imgErr.message : 'Lỗi đọc file ảnh.',
          }));
        }
        i++;
        await new Promise((r) => setTimeout(r, 0));
        continue;
      }

      // Fallback invalid entry
      updateSingleQueueItem(currentItem.id, (prev) => ({
        ...prev,
        status: 'error',
        errorMessage: 'Không tìm thấy nguồn dữ liệu tệp để chấm.',
      }));
      i++;
    }

    setIsRunning(false);
    if (abortRef.current) {
      setBanner({
        type: 'warn',
        text: 'Đã tạm dừng phiên chấm hàng loạt. Các bài đã chấm vẫn được giữ nguyên.',
      });
    } else {
      setBanner({
        type: 'success',
        text: 'Đã hoàn thành xử lý hàng đợi chấm thi OMR. Kiểm tra các bài "Cần kiểm tra" (nếu có) trước khi lưu vào kỳ thi.',
      });
    }
  };

  const handleStopBatch = () => {
    abortRef.current = true;
  };

  const handleRetryErrors = () => {
    setQueue((prev) =>
      prev.map((it) =>
        it.status === 'error'
          ? { ...it, status: 'pending', errorMessage: undefined }
          : it
      )
    );
  };

  const handleClearQueue = () => {
    if (isRunning) return;
    setQueue([]);
    setDriveFolderName(null);
    setBanner(null);
  };

  // ==================== MANUAL INSPECTION & RE-GRADING ====================

  const updateInspectingItemFields = (
    patch: Partial<
      Pick<
        OMRBatchQueueItem,
        | 'sbd'
        | 'studentName'
        | 'className'
        | 'examCode'
        | 'part1Edits'
        | 'part2Edits'
        | 'part3ShortEdits'
        | 'part3Score'
        | 'notes'
      >
    >,
    overrideVerificationMap?: OMRVerificationMap
  ) => {
    if (!inspectingItem) return;
    const nextItem: OMRBatchQueueItem = { ...inspectingItem, ...patch };
    const activeVMap =
      overrideVerificationMap || batchVerificationMaps[inspectingItem.id] || {};

    // Auto-match student name & class if SBD changed (official 358-student roster first)
    if (patch.sbd !== undefined) {
      const clean = patch.sbd.trim();
      const official = findStudentBySbd(clean);
      const matched = classStudents.find((st) => (st.sbd || st.studentCode || '').trim() === clean);
      if (official) {
        nextItem.studentName = official.fullName;
        nextItem.className = official.className;
      } else if (matched) {
        nextItem.studentName = matched.displayName;
      }
    }

    const eff = buildEffectiveAnswersAndStates({
      template,
      analysis: nextItem.analysis || null,
      locked: true,
      part1Edits: nextItem.part1Edits,
      part2Edits: nextItem.part2Edits,
      part3ShortEdits: nextItem.part3ShortEdits || {},
      verificationMap: activeVMap,
    });

    const breakdown = computeOMRScoreBreakdown({
      template,
      examCode: nextItem.examCode || '__UNREADABLE__',
      part1Answers: eff.part1Answers,
      part2Answers: eff.part2Answers,
      part1States: eff.part1States,
      part2States: eff.part2States,
      part3ShortAnswers: eff.part3ShortAnswers,
      part3ShortReadings: eff.part3ShortReadings,
      part3EssayScore: nextItem.part3Score,
    });

    const baseId = nextItem.gradedRecord?.id || `omr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const updatedRecord: OMRGradedRecord = {
      ...(nextItem.gradedRecord || {
        id: baseId,
        templateId: template.id,
        templateTitle: template.title,
        examId: template.linkedExamId,
        hasImage: Boolean(nextItem.previewImage?.dataUrl),
        gradedBy: graderName,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
      studentName: nextItem.studentName || (nextItem.sbd ? `Thí sinh SBD ${nextItem.sbd}` : 'Chưa xác định'),
      sbd: nextItem.sbd,
      className: nextItem.className || selectedClass,
      examCode: nextItem.examCode || '---',
      part1Results: breakdown.part1Results,
      part2Results: breakdown.part2Results,
      part3ShortResults: breakdown.part3ShortResults,
      part1Score: breakdown.part1Score,
      part1Max: breakdown.part1Max,
      part2Score: breakdown.part2Score,
      part2Max: breakdown.part2Max,
      part3ShortScore: breakdown.part3ShortScore,
      part3ShortMax: breakdown.part3ShortMax,
      part3EssayScore: breakdown.part3EssayScore,
      part3Max: breakdown.part3Max,
      totalScore: breakdown.totalScore,
      maxScore: breakdown.maxScore,
      correctCount: breakdown.correctCount,
      wrongCount: breakdown.wrongCount,
      blankCount: breakdown.blankCount,
      multipleCount: breakdown.multipleCount,
      ambiguousCount: breakdown.ambiguousCount,
      needsReview: breakdown.needsReview,
      notes: nextItem.notes,
      updatedAt: new Date().toISOString(),
    };

    nextItem.gradedRecord = updatedRecord;
    nextItem.duplicateOfRecordId =
      nextItem.sbd && existingBySbd.has(nextItem.sbd.trim())
        ? existingBySbd.get(nextItem.sbd.trim())
        : undefined;

    setQueue((prev) => prev.map((q) => (q.id === nextItem.id ? nextItem : q)));
  };

  const openBatchInspection = (itemId: string) => {
    setInspectingId(itemId);
    setInspectTarget(null);
    setInspectZoom(100);
    setInspectShowRegions(true);
    setInspectPreviewMode('original');
  };

  const appendBatchLog = (
    itemId: string,
    targetKey: string,
    targetLabel: string,
    action: 'confirm' | 'edit',
    fromLabel: string,
    toLabel: string
  ) => {
    const timeStr = new Date().toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setBatchChangeLogs((prev) => ({
      ...prev,
      [itemId]: [
        {
          id: `blog_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          targetKey,
          targetLabel,
          action,
          fromLabel,
          toLabel,
          timestamp: timeStr,
        },
        ...(prev[itemId] || []),
      ],
    }));
  };

  const handleBatchVerifyPart1 = (
    q: number,
    value: OMROptionLetter | null,
    action: 'confirm' | 'edit'
  ) => {
    if (!inspectingItem) return;
    const raw = inspectingItem.analysis?.part1Readings?.[q];
    const vKey = getVerificationKeyPart1(q);
    const prevDisp =
      inspectingItem.part1Edits[q] ||
      (raw?.state === 'multiple' || raw?.state === 'ambiguous'
        ? `Cần KT (${raw.candidates.join('/') || '?'})`
        : 'Trống');
    const nextVMap: OMRVerificationMap = {
      ...(batchVerificationMaps[inspectingItem.id] || {}),
      [vKey]: {
        source: action === 'edit' ? 'teacher_edited' : 'teacher_verified',
        verifiedValue: value,
        previousAutoValue: raw?.value || null,
        previousAutoState: raw?.state || 'blank',
        verifiedAt: new Date().toISOString(),
      },
    };
    setBatchVerificationMaps((prev) => ({ ...prev, [inspectingItem.id]: nextVMap }));
    appendBatchLog(
      inspectingItem.id,
      vKey,
      `Phần I · Câu ${q}`,
      action,
      prevDisp,
      value || 'Bỏ trống'
    );
    updateInspectingItemFields(
      { part1Edits: { ...inspectingItem.part1Edits, [q]: value } },
      nextVMap
    );
  };

  const handleBatchVerifyPart2Sub = (
    q: number,
    subKey: OMRSubKey,
    value: OMRTrueFalseValue | null,
    action: 'confirm' | 'edit'
  ) => {
    if (!inspectingItem) return;
    const raw = inspectingItem.analysis?.part2Readings?.[q]?.[subKey];
    const vKey = getVerificationKeyPart2(q, subKey);
    const prevDisp =
      inspectingItem.part2Edits[q]?.[subKey] ||
      (raw?.state === 'multiple' || raw?.state === 'ambiguous'
        ? `Cần KT (${raw.candidates.join('/') || '?'})`
        : 'Trống');
    const nextVMap: OMRVerificationMap = {
      ...(batchVerificationMaps[inspectingItem.id] || {}),
      [vKey]: {
        source: action === 'edit' ? 'teacher_edited' : 'teacher_verified',
        verifiedValue: value,
        previousAutoValue: raw?.value || null,
        previousAutoState: raw?.state || 'blank',
        verifiedAt: new Date().toISOString(),
      },
    };
    setBatchVerificationMaps((prev) => ({ ...prev, [inspectingItem.id]: nextVMap }));
    appendBatchLog(
      inspectingItem.id,
      vKey,
      `Phần II · Câu ${q} ý ${subKey}`,
      action,
      prevDisp,
      value || 'Bỏ trống'
    );
    updateInspectingItemFields(
      {
        part2Edits: {
          ...inspectingItem.part2Edits,
          [q]: {
            ...(inspectingItem.part2Edits[q] || { a: null, b: null, c: null, d: null }),
            [subKey]: value,
          },
        },
      },
      nextVMap
    );
  };

  const handleBatchVerifyPart3Short = (
    q: number,
    value: string,
    action: 'confirm' | 'edit'
  ) => {
    if (!inspectingItem) return;
    const raw = inspectingItem.analysis?.part3ShortReadings?.[q];
    const vKey = getVerificationKeyPart3Short(q);
    const prevDisp = inspectingItem.part3ShortEdits?.[q] ?? raw?.recognizedText ?? '';
    const nextVMap: OMRVerificationMap = {
      ...(batchVerificationMaps[inspectingItem.id] || {}),
      [vKey]: {
        source: action === 'edit' ? 'teacher_edited' : 'teacher_verified',
        verifiedValue: value.trim() || null,
        previousAutoValue: raw?.recognizedText || null,
        previousAutoState: raw?.state || 'blank',
        verifiedAt: new Date().toISOString(),
      },
    };
    setBatchVerificationMaps((prev) => ({ ...prev, [inspectingItem.id]: nextVMap }));
    appendBatchLog(
      inspectingItem.id,
      vKey,
      `Phần III · Câu ${q}`,
      action,
      prevDisp || 'Trống',
      value.trim() || 'Bỏ trống'
    );
    updateInspectingItemFields(
      {
        part3ShortEdits: {
          ...(inspectingItem.part3ShortEdits || {}),
          [q]: value,
        },
      },
      nextVMap
    );
  };

  const handleBatchJumpNextPending = () => {
    if (!inspectingStats || inspectingStats.pendingTargets.length === 0) return;
    const currKey = serializeOMRTarget(inspectTarget);
    const currIdx = inspectingStats.pendingTargets.findIndex(
      (t) => serializeOMRTarget(t) === currKey
    );
    const nextT =
      inspectingStats.pendingTargets[(currIdx + 1) % inspectingStats.pendingTargets.length];
    setInspectTarget(nextT);
    if (inspectZoom === 100) setInspectZoom(150);
    setInspectScrollSeq((s) => s + 1);
    const nk = serializeOMRTarget(nextT);
    requestAnimationFrame(() => {
      const el =
        inspectRightRefs.current[nk] ||
        (nextT.section === 'part2' ? inspectRightRefs.current[`p2:${nextT.questionNumber}`] : null);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const handleConfirmInspectingItem = () => {
    if (!inspectingItem) return;
    updateInspectingItemFields({});
    setQueue((prev) =>
      prev.map((q) =>
        q.id === inspectingItem.id
          ? {
              ...q,
              status: 'graded',
              reviewReasons: [],
              gradedRecord: q.gradedRecord ? { ...q.gradedRecord, needsReview: false } : q.gradedRecord,
            }
          : q
      )
    );
    setInspectingId(null);
  };

  // ==================== SAVE TO EXAM + EXPORT EXCEL & PDF ====================

  const handleSaveBatchToExam = async () => {
    const candidates = queue.filter((q) => q.status === 'graded' && q.gradedRecord);
    if (candidates.length === 0) {
      setBanner({
        type: 'warn',
        text: 'Chưa có bài thi hợp lệ nào sẵn sàng lưu. Hãy kiểm tra và xác nhận các bài "Cần kiểm tra" trước.',
      });
      return;
    }

    setIsSavingBatch(true);
    setBanner(null);
    let savedNow = 0;
    let skippedDup = 0;

    try {
      const seenInSaveRun = new Set<string>();
      for (const item of candidates) {
        const rec = item.gradedRecord!;
        const sbdKey = (rec.sbd || '').trim();
        const existingId = sbdKey && !sbdKey.includes('?') ? existingBySbd.get(sbdKey) : undefined;
        const isDup = Boolean(existingId) || (sbdKey !== '' && seenInSaveRun.has(sbdKey));

        if (isDup && duplicatePolicy === 'skip') {
          skippedDup++;
          continue;
        }
        if (sbdKey) seenInSaveRun.add(sbdKey);

        const finalRecord: OMRGradedRecord =
          isDup && duplicatePolicy === 'overwrite' && existingId
            ? { ...rec, id: existingId }
            : rec;

        await onSaveResult(finalRecord, item.previewImage || null);
        savedNow++;

        updateSingleQueueItem(item.id, (prev) => ({
          ...prev,
          status: 'saved',
          gradedRecord: finalRecord,
        }));
      }

      setBanner({
        type: 'success',
        text: `Đã lưu ${savedNow} bài thi vào hệ thống${
          skippedDup > 0 ? ` (bỏ qua ${skippedDup} bài trùng SBD theo cấu hình).` : '.'
        }`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Có lỗi khi lưu danh sách kết quả.',
      });
    } finally {
      setIsSavingBatch(false);
    }
  };

  const completedRecordsForExport = useMemo(
    () =>
      queue
        .filter((q) => q.gradedRecord && (q.status === 'graded' || q.status === 'saved' || q.status === 'needs_review'))
        .map((q) => q.gradedRecord!),
    [queue]
  );

  const handleExportExcel = () => {
    if (completedRecordsForExport.length === 0) return;
    exportOMRMultiClassWorkbook(completedRecordsForExport, template);
  };

  const handleExportPdfReport = async () => {
    if (completedRecordsForExport.length === 0) return;
    try {
      await exportBatchResultsReportPdf(completedRecordsForExport, template);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể xuất báo cáo PDF.',
      });
    }
  };

  const renderStatusBadge = (item: OMRBatchQueueItem) => {
    switch (item.status) {
      case 'processing':
        return (
          <span className="inline-flex items-center gap-1.5 text-sky-700 font-bold">
            <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{BATCH_STATUS_LABEL[item.status]}</span>
          </span>
        );
      case 'graded':
        return (
          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-bold">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{BATCH_STATUS_LABEL[item.status]}</span>
          </span>
        );
      case 'saved':
        return (
          <span className="inline-flex items-center gap-1.5 text-indigo-700 font-bold">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{BATCH_STATUS_LABEL[item.status]}</span>
          </span>
        );
      case 'needs_review':
        return (
          <span className="inline-flex items-center gap-1.5 text-amber-800 font-bold">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>{BATCH_STATUS_LABEL[item.status]}</span>
          </span>
        );
      case 'error':
        return (
          <span className="inline-flex items-center gap-1.5 text-rose-700 font-bold">
            <XCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{BATCH_STATUS_LABEL[item.status]}</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 text-slate-600 font-semibold">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>{BATCH_STATUS_LABEL[item.status]}</span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Input Source & Google Drive Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4 shadow-2xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              CHẤM THI HÀNG LOẠT — Ảnh, Thư mục, PDF nhiều trang &amp; Google Drive
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Sử dụng chung bộ máy nhận diện OMR chuẩn A4 với Camera trực tiếp · Hỗ trợ PDF hàng trăm trang không tràn bộ nhớ
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
              <span className="font-semibold text-slate-600">Lớp mặc định:</span>
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                disabled={isRunning}
                className="font-bold text-slate-900 bg-transparent focus:outline-none"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
                <option value="Khác">Khác</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
              <span className="font-semibold text-slate-600">Khi trùng SBD:</span>
              <select
                value={duplicatePolicy}
                onChange={(e) => setDuplicatePolicy(e.target.value as 'skip' | 'overwrite')}
                className="font-bold text-slate-900 bg-transparent focus:outline-none"
              >
                <option value="skip">Bỏ qua bài trùng</option>
                <option value="overwrite">Cập nhật ghi đè</option>
              </select>
            </div>
          </div>
        </div>

        {/* Hidden Inputs */}
        <input
          ref={folderInputRef}
          type="file"
          multiple
          {...({ webkitdirectory: '', directory: '' } as any)}
          onChange={(e) => {
            handleEnqueueLocalFiles(e.target.files, 'folder');
            e.target.value = '';
          }}
          className="hidden"
        />
        <input
          ref={imagesInputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          onChange={(e) => {
            handleEnqueueLocalFiles(e.target.files, 'images');
            e.target.value = '';
          }}
          className="hidden"
        />
        <input
          ref={pdfInputRef}
          type="file"
          multiple
          accept="application/pdf,.pdf"
          onChange={(e) => {
            handleEnqueueLocalFiles(e.target.files, 'pdf');
            e.target.value = '';
          }}
          className="hidden"
        />

        {/* Source Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
          <button
            type="button"
            disabled={isRunning || isPreparingFiles}
            onClick={() => folderInputRef.current?.click()}
            className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <FolderOpen className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Chọn thư mục máy tính</span>
          </button>

          <button
            type="button"
            disabled={isRunning || isPreparingFiles}
            onClick={() => imagesInputRef.current?.click()}
            className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-900 text-xs font-bold flex items-center justify-center gap-2 border border-slate-200 cursor-pointer transition-colors"
          >
            <ImageIcon className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Chọn nhiều ảnh</span>
          </button>

          <button
            type="button"
            disabled={isRunning || isPreparingFiles}
            onClick={() => pdfInputRef.current?.click()}
            className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-900 text-xs font-bold flex items-center justify-center gap-2 border border-slate-200 cursor-pointer transition-colors"
          >
            <FileText className="w-4 h-4 text-rose-600 shrink-0" />
            <span>Chọn file PDF</span>
          </button>

          {!hasGoogleDriveAccess ? (
            /* Official Google Material-style Sign-In Button for Google Drive access */
            <button
              type="button"
              disabled={driveLoading || isRunning}
              onClick={handleConnectGoogleDrive}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-bold border border-slate-300 shadow-2xs flex items-center justify-center gap-2.5 cursor-pointer transition-colors"
            >
              <svg
                version="1.1"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 48 48"
                className="w-4 h-4 shrink-0"
              >
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>{driveLoading ? 'Đang kết nối...' : 'Kết nối Google Drive'}</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={driveLoading || isRunning}
                onClick={handlePickDriveFolder}
                className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <HardDrive className="w-4 h-4 shrink-0" />
                <span>Chọn thư mục Google Drive</span>
              </button>
              <button
                type="button"
                disabled={driveLoading || isRunning}
                onClick={handlePickDriveFiles}
                className="min-h-[44px] px-2.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-xs font-bold cursor-pointer shrink-0"
                title="Chọn nhiều tệp từ Google Drive"
              >
                + Tệp
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => {
                  disconnectGoogleWorkspace();
                  setDriveFolderName(null);
                }}
                className="min-h-[44px] p-2.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 cursor-pointer shrink-0"
                title="Ngắt kết nối Google Drive"
              >
                <Unplug className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {driveFolderName && hasGoogleDriveAccess && (
          <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-xl flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Thư mục Google Drive đã chọn: <strong>{driveFolderName}</strong>
            </span>
          </div>
        )}

        {isPreparingFiles && (
          <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-xs font-semibold flex items-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-sky-600 shrink-0" />
            <span>Đang kiểm tra định dạng và đếm số trang tệp đã chọn...</span>
          </div>
        )}

        {banner && (
          <div
            className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
              banner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : banner.type === 'warn'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : banner.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : 'bg-sky-50 border-sky-200 text-sky-900'
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="font-bold opacity-75 hover:opacity-100 cursor-pointer shrink-0"
            >
              Đóng
            </button>
          </div>
        )}
      </div>

      {/* 2. Progress Summary & Batch Execution Controls */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4 shadow-2xs">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-[11px] font-semibold text-slate-500">Tổng số file</div>
            <div className="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">
              {metrics.totalFiles}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-[11px] font-semibold text-slate-500">Tổng số trang</div>
            <div className="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">
              {metrics.totalPages}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-[11px] font-semibold text-emerald-700">Đã chấm</div>
            <div className="text-lg font-extrabold text-emerald-700 tabular-nums mt-0.5">
              {metrics.gradedCount}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-[11px] font-semibold text-amber-800">Cần kiểm tra</div>
            <div className="text-lg font-extrabold text-amber-800 tabular-nums mt-0.5">
              {metrics.reviewCount}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
            <div className="text-[11px] font-semibold text-rose-700">Lỗi xử lý</div>
            <div className="text-lg font-extrabold text-rose-700 tabular-nums mt-0.5">
              {metrics.errorCount}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900 text-white">
            <div className="text-[11px] font-semibold text-slate-300">Hoàn thành</div>
            <div className="text-lg font-extrabold tabular-nums mt-0.5">{metrics.percent}%</div>
          </div>
        </div>

        {/* Progress Bar */}
        {metrics.totalPages > 0 && (
          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-600 transition-all duration-300"
              style={{ width: `${metrics.percent}%` }}
            />
          </div>
        )}

        {/* Batch Run + Export + Save Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {!isRunning ? (
              <button
                type="button"
                disabled={queue.filter((q) => q.status === 'pending').length === 0}
                onClick={handleStartBatch}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Play className="w-4 h-4" />
                <span>
                  Bắt đầu chấm ({queue.filter((q) => q.status === 'pending').length} trang chờ)
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStopBatch}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Square className="w-4 h-4" />
                <span>Tạm dừng &amp; Hủy</span>
              </button>
            )}

            {metrics.errorCount > 0 && !isRunning && (
              <button
                type="button"
                onClick={handleRetryErrors}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Chấm lại mục lỗi ({metrics.errorCount})</span>
              </button>
            )}

            {queue.length > 0 && !isRunning && (
              <button
                type="button"
                onClick={handleClearQueue}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Xóa danh sách</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={completedRecordsForExport.length === 0}
              onClick={handleExportExcel}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-900 border border-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>Xuất Excel</span>
            </button>

            <button
              type="button"
              disabled={completedRecordsForExport.length === 0}
              onClick={handleExportPdfReport}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-900 border border-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <FileDown className="w-4 h-4 text-rose-600" />
              <span>Xuất PDF</span>
            </button>

            <button
              type="button"
              disabled={metrics.readyToSaveCount === 0 || isSavingBatch || isRunning}
              onClick={handleSaveBatchToExam}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Save className="w-4 h-4 text-emerald-400" />
              <span>
                {isSavingBatch
                  ? 'Đang lưu...'
                  : `Lưu vào kỳ thi (${metrics.readyToSaveCount} bài)`}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* 3. Queue & Results Table */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                ['ALL', `Tất cả (${queue.length})`],
                ['needs_review', `Cần kiểm tra (${metrics.reviewCount})`],
                ['error', `Lỗi xử lý (${metrics.errorCount})`],
                ['graded', `Đã chấm (${queue.filter((q) => q.status === 'graded').length})`],
                ['saved', `Đã lưu (${metrics.savedCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                  statusFilter === key
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm SBD, tên file, học sinh..."
              className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>

        {filteredQueue.length === 0 ? (
          <div className="py-12 text-center space-y-2 text-slate-500 text-xs">
            <p className="font-semibold text-slate-700">
              {queue.length === 0
                ? 'Chưa có bài thi nào trong hàng đợi.'
                : 'Không có bài thi nào khớp bộ lọc hiện tại.'}
            </p>
            {queue.length === 0 && (
              <p>
                Chọn thư mục máy tính, nhiều ảnh, file PDF nhiều trang hoặc kết nối Google Drive ở phía trên để bắt đầu chấm tự động.
              </p>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px]">
                  <th className="py-2.5 px-2.5">STT</th>
                  <th className="py-2.5 px-2.5">Tên file</th>
                  <th className="py-2.5 px-2.5 text-center">Trang</th>
                  <th className="py-2.5 px-2.5">Số báo danh</th>
                  <th className="py-2.5 px-2.5 text-center">Mã đề</th>
                  <th className="py-2.5 px-2.5 text-right">Điểm</th>
                  <th className="py-2.5 px-2.5">Trạng thái</th>
                  <th className="py-2.5 px-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredQueue.map((item) => (
                  <tr
                    key={item.id}
                    className={`hover:bg-slate-50/80 ${
                      item.status === 'needs_review' ? 'bg-amber-50/35' : ''
                    }`}
                  >
                    <td className="py-2.5 px-2.5 font-mono font-bold text-slate-500 tabular-nums">
                      {item.index}
                    </td>
                    <td className="py-2.5 px-2.5 max-w-[240px]">
                      <div className="font-semibold text-slate-900 truncate" title={item.relativePath || item.fileName}>
                        {item.fileName}
                      </div>
                      {item.studentName && item.status !== 'pending' && (
                        <div className="text-[11px] text-slate-500 truncate">
                          {item.studentName} · Lớp {item.className}
                        </div>
                      )}
                      {item.errorMessage && (
                        <div className="text-[11px] text-rose-700">{item.errorMessage}</div>
                      )}
                      {item.reviewReasons.length > 0 && item.status === 'needs_review' && (
                        <div className="text-[11px] text-amber-800">{item.reviewReasons[0]}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-slate-700">
                      {item.pageNumber}/{item.totalPages}
                    </td>
                    <td className="py-2.5 px-2.5 font-mono font-bold tabular-nums">
                      <span
                        className={
                          item.sbd.includes('?') ? 'text-amber-700' : 'text-slate-900'
                        }
                      >
                        {item.sbd || '---'}
                      </span>
                      {item.duplicateOfRecordId && (
                        <span className="ml-1.5 text-[10px] font-sans font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                          Trùng SBD
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-center font-mono font-bold text-indigo-700 tabular-nums">
                      {item.examCode || '---'}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-extrabold text-emerald-700 tabular-nums">
                      {item.gradedRecord
                        ? `${item.gradedRecord.totalScore} / ${item.gradedRecord.maxScore}`
                        : '--'}
                    </td>
                    <td className="py-2.5 px-2.5">{renderStatusBadge(item)}</td>
                    <td className="py-2.5 px-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {item.status !== 'pending' && item.status !== 'processing' && (
                          <button
                            type="button"
                            onClick={() => openBatchInspection(item.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                            title="Xem phiếu & sửa đáp án"
                          >
                            <Eye className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Kiểm tra</span>
                          </button>
                        )}
                        {!isRunning && (
                          <button
                            type="button"
                            onClick={() =>
                              setQueue((prev) =>
                                prev
                                  .filter((x) => x.id !== item.id)
                                  .map((x, idx) => ({ ...x, index: idx + 1 }))
                              )
                            }
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Xóa khỏi hàng đợi"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 4. Inspection & Manual Review Modal (Two-way Sync + Unified 5-Color Overlay) */}
      {inspectingItem && inspectingBreakdown && inspectingStats && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-6xl w-full max-h-[94vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-sm">
                  Kiểm tra bài thi: {inspectingItem.fileName} (Trang {inspectingItem.pageNumber}/
                  {inspectingItem.totalPages})
                </h4>
                <p className="text-xs text-slate-300 tabular-nums">
                  SBD: {inspectingItem.sbd || '---'} · Mã đề: {inspectingItem.examCode || '---'} ·{' '}
                  {inspectingStats.hasPendingVerification
                    ? `Điểm tạm tính: ${inspectingStats.provisionalScore}/${inspectingStats.maxScore}đ (Đã XN: ${inspectingStats.confirmedScore}đ)`
                    : `Tổng điểm đã xác nhận: ${inspectingStats.confirmedScore}/${inspectingStats.maxScore}đ`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectingId(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left: Interactive 5-Color Sheet Viewer */}
              <div className="lg:col-span-6 space-y-2.5">
                <OMRSheetInteractiveViewer
                  analysis={inspectingItem.analysis || null}
                  geometry={inspectingGeometry}
                  capturedImage={inspectingItem.previewImage || null}
                  breakdown={inspectingBreakdown}
                  verificationMap={inspectingVerificationMap}
                  selectedTarget={inspectTarget}
                  onSelectTarget={(target) => {
                    setInspectTarget(target);
                    const key = serializeOMRTarget(target);
                    requestAnimationFrame(() => {
                      const el =
                        inspectRightRefs.current[key] ||
                        (target.section === 'part2'
                          ? inspectRightRefs.current[`p2:${target.questionNumber}`]
                          : null);
                      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    });
                  }}
                  previewMode={inspectPreviewMode}
                  onChangePreviewMode={setInspectPreviewMode}
                  showRecognitionRegions={inspectShowRegions}
                  onToggleRecognitionRegions={() => setInspectShowRegions((s) => !s)}
                  zoomLevel={inspectZoom}
                  onChangeZoom={setInspectZoom}
                  scrollTriggerSeq={inspectScrollSeq}
                />

                {inspectingItem.reviewReasons.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>Lý do cần giáo viên kiểm tra:</span>
                    </div>
                    <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                      {inspectingItem.reviewReasons.map((reason, idx) => (
                        <li key={idx}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Right: Top MC-First Score Bar + Unified Stats + Verification Inspector + Synchronized Results */}
              <div className="lg:col-span-6 space-y-4 text-xs">
                {/* Instant MC Score + Optional Essay Score RIGHT AT TOP */}
                {(() => {
                  const obj = getObjectiveScoreSummary(inspectingBreakdown);
                  return (
                    <div className="p-3 rounded-xl bg-gradient-to-r from-emerald-50 via-white to-amber-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-[11px] font-bold text-emerald-800">
                          Điểm Trắc nghiệm (tính ngay)
                        </div>
                        <div className="text-xl font-black text-emerald-700 tabular-nums leading-tight">
                          {obj.objectiveScore}{' '}
                          <span className="text-xs font-semibold text-slate-500">
                            / {obj.objectiveMax}đ TN
                          </span>
                        </div>
                        {template.includePart3Essay && (
                          <div className="text-[11px] font-bold text-slate-700 tabular-nums">
                            Tổng hiện tại (cả TL): {obj.totalScore} / {obj.maxScore}đ
                          </div>
                        )}
                      </div>

                      {template.includePart3Essay && (
                        <div className="flex items-center gap-2 bg-white px-2.5 py-1.5 rounded-xl border border-amber-300">
                          <span className="text-[11px] font-bold text-amber-900">
                            Tự luận (nhập sau):
                          </span>
                          <input
                            type="number"
                            step={0.25}
                            min={0}
                            max={template.part3MaxScore}
                            value={inspectingItem.part3Score}
                            onChange={(e) =>
                              updateInspectingItemFields({
                                part3Score: Math.max(
                                  0,
                                  Math.min(template.part3MaxScore, Number(e.target.value) || 0)
                                ),
                              })
                            }
                            className="w-16 px-2 py-1 rounded-lg border border-amber-300 font-extrabold text-right tabular-nums"
                          />
                          <span className="text-[11px] text-amber-800 font-semibold">
                            /{template.part3MaxScore}đ
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* 4 Unified Summary Cards */}
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200">
                    <div className="text-base font-extrabold text-emerald-700 tabular-nums">
                      {inspectingStats.correctCount}
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-800">Đúng</div>
                  </div>
                  <div className="p-2 rounded-xl bg-rose-50 border border-rose-200">
                    <div className="text-base font-extrabold text-rose-700 tabular-nums">
                      {inspectingStats.wrongCount}
                    </div>
                    <div className="text-[11px] font-semibold text-rose-800">Sai</div>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-base font-extrabold text-slate-700 tabular-nums">
                      {inspectingStats.blankCount}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-600">Bỏ trống</div>
                  </div>
                  <div className="p-2 rounded-xl bg-amber-50 border border-amber-300">
                    <div className="text-base font-extrabold text-amber-800 tabular-nums">
                      {inspectingStats.needsReviewCount}
                    </div>
                    <div className="text-[11px] font-semibold text-amber-900">Cần KT</div>
                  </div>
                </div>

                <OMRVerificationPanel
                  locked={true}
                  analysis={inspectingItem.analysis || null}
                  breakdown={inspectingBreakdown}
                  stats={inspectingStats}
                  verificationMap={inspectingVerificationMap}
                  changeLogs={inspectingChangeLogs}
                  selectedTarget={inspectTarget}
                  onSelectTarget={(t) => {
                    setInspectTarget(t);
                    if (inspectZoom === 100) setInspectZoom(150);
                    setInspectScrollSeq((s) => s + 1);
                  }}
                  onJumpToNextPending={handleBatchJumpNextPending}
                  onVerifyPart1={handleBatchVerifyPart1}
                  onVerifyPart2Sub={handleBatchVerifyPart2Sub}
                  onVerifyPart3Short={handleBatchVerifyPart3Short}
                  onSwitchSheetView={(m) => {
                    setInspectPreviewMode(m);
                    setInspectShowRegions(true);
                  }}
                />

                <div className="space-y-2">
                  <div className="grid grid-cols-12 gap-2">
                    <div className="col-span-4 sm:col-span-2">
                      <label className="block font-semibold text-slate-600 mb-1">Lớp</label>
                      <select
                        value={inspectingItem.className}
                        onChange={(e) => updateInspectingItemFields({ className: e.target.value })}
                        className="w-full min-h-[40px] px-2 py-2 rounded-xl border border-slate-200 font-semibold bg-white"
                      >
                        {classes.map((c) => (
                          <option key={c.id} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                        <option value="Khác">Khác</option>
                      </select>
                    </div>

                    <div className="col-span-4 sm:col-span-3">
                      <label className="block font-semibold text-slate-600 mb-1 truncate">SBD</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={inspectingItem.sbd}
                        onChange={(e) => updateInspectingItemFields({ sbd: e.target.value })}
                        className={`w-full min-h-[40px] px-2.5 py-2 rounded-xl border font-mono font-bold text-center sm:text-left ${
                          inspectingItem.sbd.trim() && !inspectingItem.sbd.includes('?') && !findStudentBySbd(inspectingItem.sbd)
                            ? 'border-rose-400 bg-rose-50 text-rose-900'
                            : 'border-slate-200'
                        }`}
                      />
                    </div>

                    <div className="col-span-4 sm:col-span-2">
                      <label className="block font-semibold text-slate-600 mb-1 truncate">Mã đề</label>
                      <select
                        value={inspectingItem.examCode}
                        onChange={(e) => updateInspectingItemFields({ examCode: e.target.value })}
                        className="w-full min-h-[40px] px-2 py-2 rounded-xl border border-slate-200 font-mono font-bold text-center bg-white"
                      >
                        <option value="">--</option>
                        {template.examCodes.map((v) => (
                          <option key={v.code} value={v.code}>
                            {v.code}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-span-12 sm:col-span-5">
                      <label className="block font-semibold text-slate-600 mb-1">Họ tên học sinh</label>
                      <input
                        type="text"
                        value={inspectingItem.studentName}
                        onChange={(e) => updateInspectingItemFields({ studentName: e.target.value })}
                        placeholder="Tự khớp SBD hoặc nhập họ tên..."
                        className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 font-semibold text-slate-900"
                      />
                    </div>
                  </div>
                  {inspectingItem.sbd.trim() && !inspectingItem.sbd.includes('?') && !findStudentBySbd(inspectingItem.sbd) && (
                    <p className="text-[11px] font-bold text-rose-700">
                      ⚠️ SBD "{inspectingItem.sbd.trim()}" không có trong danh sách 358 học sinh
                    </p>
                  )}
                </div>

                {/* Part I Override Grid — EXACT column layout matching the printed sheet! */}
                {template.part1Count > 0 && (() => {
                  const colLayout = getPart1ColumnLayout(template);
                  const byQ = new Map(
                    inspectingBreakdown.part1Results.map((r) => [r.questionNumber, r])
                  );
                  return (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-slate-800">
                        <span>
                          Phần I: Trắc nghiệm ({inspectingBreakdown.part1Score}/
                          {inspectingBreakdown.part1Max}đ) ·{' '}
                          <span className="text-emerald-700">
                            {colLayout.activeCols} cột × {colLayout.rowsPerCol} câu như phiếu in
                          </span>
                        </span>
                        <span className="text-[11px] font-normal text-slate-500">
                          Nhấn câu để soi ảnh · Viền xanh dương = ĐA chuẩn
                        </span>
                      </div>

                      <OMRColorLegendBar />

                      <div
                        className={`grid gap-2 max-h-[300px] overflow-y-auto pr-1 ${
                          colLayout.activeCols >= 5
                            ? 'grid-cols-2 sm:grid-cols-5'
                            : colLayout.activeCols === 4
                            ? 'grid-cols-2 sm:grid-cols-4'
                            : 'grid-cols-1 sm:grid-cols-2'
                        }`}
                      >
                        {colLayout.columns.map((col) => (
                          <div
                            key={`b-col-${col.colIndex}`}
                            className="space-y-1.5 bg-slate-50/80 border border-slate-200 rounded-xl p-1.5"
                          >
                            <div className="text-[10px] font-extrabold text-slate-700 text-center py-0.5 bg-white rounded-lg border border-slate-200/80">
                              Cột {col.colIndex + 1} (C{col.startQ}–{col.endQ})
                            </div>

                            {col.questionNumbers.map((qNum) => {
                              const res = byQ.get(qNum);
                              if (!res) return null;
                              const sem = mapGradeStatusToSemantic(res.status);
                              const rawReading = inspectingItem.analysis?.part1Readings?.[res.questionNumber];
                              const rawScannedLabel = rawReading?.value
                                ? rawReading.value
                                : rawReading?.state === 'multiple'
                                ? 'Nhiều'
                                : rawReading?.state === 'ambiguous'
                                ? '?'
                                : '—';
                              const isSelected =
                                inspectTarget?.section === 'part1' &&
                                inspectTarget.questionNumber === res.questionNumber;

                              return (
                                <div
                                  key={`b-p1-${res.questionNumber}`}
                                  ref={(el) => {
                                    inspectRightRefs.current[`p1:${res.questionNumber}`] = el;
                                  }}
                                  onClick={() => {
                                    setInspectTarget({
                                      section: 'part1',
                                      questionNumber: res.questionNumber,
                                    });
                                    if (inspectZoom === 100) setInspectZoom(150);
                                    setInspectScrollSeq((s) => s + 1);
                                  }}
                                  className={`p-1.5 rounded-xl border space-y-1 cursor-pointer ${
                                    OMR_COLOR_TOKENS[sem].cardClass
                                  } ${isSelected ? 'ring-2 ring-blue-600' : ''}`}
                                >
                                  <div className="flex justify-between items-center font-bold text-[11px] gap-1">
                                    <span>C.{res.questionNumber}</span>
                                    <span className={`px-1 rounded text-[9px] border ${OMR_COLOR_TOKENS[sem].badgeClass}`}>
                                      {OMR_COLOR_TOKENS[sem].shortLabel}
                                    </span>
                                  </div>
                                  <div className="flex justify-between items-center text-[10px]">
                                    <span className="text-slate-600">
                                      Quét: <strong className="text-slate-900">{rawScannedLabel}</strong>
                                    </span>
                                    {res.correctOption && (
                                      <span className="text-blue-700 font-bold">
                                        ĐA: {res.correctOption}
                                      </span>
                                    )}
                                  </div>
                                  <div className="grid grid-cols-4 gap-0.5">
                                    {(['A', 'B', 'C', 'D'] as OMROptionLetter[]).map((opt) => {
                                      const active = res.selectedOption === opt;
                                      const isKey = res.correctOption === opt;
                                      return (
                                        <button
                                          key={opt}
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setInspectTarget({
                                              section: 'part1',
                                              questionNumber: res.questionNumber,
                                            });
                                            handleBatchVerifyPart1(
                                              res.questionNumber,
                                              active ? null : opt,
                                              'edit'
                                            );
                                          }}
                                          className={`py-0.5 rounded font-bold text-[10px] cursor-pointer ${
                                            active
                                              ? sem === 'correct'
                                                ? 'bg-emerald-700 text-white'
                                                : sem === 'wrong'
                                                ? 'bg-rose-700 text-white'
                                                : 'bg-slate-900 text-white'
                                              : isKey && sem !== 'correct'
                                              ? 'bg-blue-50 text-blue-800 border-2 border-blue-600'
                                              : 'bg-white text-slate-700 border border-slate-200'
                                          }`}
                                        >
                                          {opt}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Part II Override Grid (Independent a, b, c, d sub-items) */}
                {template.part2Count > 0 && (
                  <div className="space-y-2">
                    <div className="font-bold text-slate-800">
                      Phần II: Đúng / Sai ({inspectingBreakdown.part2Score}/
                      {inspectingBreakdown.part2Max}đ)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[190px] overflow-y-auto pr-1">
                      {inspectingBreakdown.part2Results.map((blk) => (
                        <div
                          key={`b-p2-${blk.questionNumber}`}
                          ref={(el) => {
                            inspectRightRefs.current[`p2:${blk.questionNumber}`] = el;
                          }}
                          className="p-2 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5"
                        >
                          <div className="flex justify-between font-bold">
                            <span>Câu {blk.questionNumber}</span>
                            <span className="text-emerald-700">{blk.earnedPoints}đ</span>
                          </div>
                          <div className="grid grid-cols-4 gap-1">
                            {(['a', 'b', 'c', 'd'] as OMRSubKey[]).map((sk) => {
                              const it = blk.items[sk];
                              const sem = mapGradeStatusToSemantic(it.status);
                              const isSubFocus =
                                inspectTarget?.section === 'part2' &&
                                inspectTarget.questionNumber === blk.questionNumber &&
                                inspectTarget.subKey === sk;
                              const nextVal = (): OMRTrueFalseValue | null => {
                                if (it.selectedValue === 'Đ') return 'S';
                                if (it.selectedValue === 'S') return null;
                                return 'Đ';
                              };
                              return (
                                <button
                                  key={sk}
                                  type="button"
                                  ref={(el) => {
                                    inspectRightRefs.current[`p2:${blk.questionNumber}:${sk}`] =
                                      el as any;
                                  }}
                                  onClick={() => {
                                    setInspectTarget({
                                      section: 'part2',
                                      questionNumber: blk.questionNumber,
                                      subKey: sk,
                                    });
                                    if (inspectZoom === 100) setInspectZoom(150);
                                    setInspectScrollSeq((s) => s + 1);
                                    if (isSubFocus) {
                                      handleBatchVerifyPart2Sub(
                                        blk.questionNumber,
                                        sk,
                                        nextVal(),
                                        'edit'
                                      );
                                    }
                                  }}
                                  className={`py-1 rounded border text-[11px] font-bold cursor-pointer flex flex-col items-center leading-tight ${
                                    OMR_COLOR_TOKENS[sem].cardClass
                                  } ${isSubFocus ? 'ring-2 ring-blue-600' : ''}`}
                                >
                                  <span>
                                    {sk}: {it.selectedValue || (sem === 'needs_review' ? '?' : '-')}
                                  </span>
                                  {it.correctValue && sem !== 'correct' && (
                                    <span className="text-[9px] font-extrabold text-blue-700">
                                      ĐA:{it.correctValue}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Part III Short Answer Override Grid */}
                {(template.part3ShortCount || 0) > 0 && (
                  <div className="space-y-2">
                    <div className="font-bold text-slate-800">
                      Phần III: Trả lời ngắn ({inspectingBreakdown.part3ShortScore || 0}/
                      {inspectingBreakdown.part3ShortMax || 0}đ)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[170px] overflow-y-auto pr-1">
                      {inspectingBreakdown.part3ShortResults.map((sr) => {
                        const sem = mapGradeStatusToSemantic(sr.status);
                        return (
                          <div
                            key={`b-p3s-${sr.questionNumber}`}
                            ref={(el) => {
                              inspectRightRefs.current[`p3s:${sr.questionNumber}`] = el;
                            }}
                            onClick={() => {
                              setInspectTarget({
                                section: 'part3_short',
                                questionNumber: sr.questionNumber,
                              });
                              if (inspectZoom === 100) setInspectZoom(150);
                              setInspectScrollSeq((s) => s + 1);
                            }}
                            className={`p-2 rounded-xl border space-y-1 cursor-pointer ${
                              OMR_COLOR_TOKENS[sem].cardClass
                            }`}
                          >
                            <div className="flex justify-between font-bold text-[11px]">
                              <span>Câu {sr.questionNumber}</span>
                              <span className="text-blue-700">
                                {sr.status === 'correct'
                                  ? `Đúng (+${sr.earnedPoints}đ)`
                                  : sr.acceptableAnswers[0]
                                  ? `ĐA: ${sr.acceptableAnswers[0]}`
                                  : ''}
                              </span>
                            </div>
                            <input
                              type="text"
                              value={inspectingItem.part3ShortEdits?.[sr.questionNumber] ?? sr.enteredAnswer}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                handleBatchVerifyPart3Short(
                                  sr.questionNumber,
                                  e.target.value,
                                  'edit'
                                )
                              }
                              placeholder="Trống"
                              className="w-full px-2 py-1 rounded-lg border border-slate-200 bg-white font-mono font-bold text-[11px]"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Part III + Confirm */}
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  {template.includePart3Essay ? (
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-700">
                        Điểm Tự luận (tối đa {template.part3MaxScore}đ):
                      </span>
                      <input
                        type="number"
                        step={0.25}
                        min={0}
                        max={template.part3MaxScore}
                        value={inspectingItem.part3Score}
                        onChange={(e) =>
                          updateInspectingItemFields({
                            part3Score: Math.max(
                              0,
                              Math.min(template.part3MaxScore, Number(e.target.value) || 0)
                            ),
                          })
                        }
                        className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 font-bold text-right tabular-nums"
                      />
                    </div>
                  ) : (
                    <div />
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setInspectingId(null)}
                      className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold cursor-pointer"
                    >
                      Đóng
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmInspectingItem}
                      className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Xác nhận &amp; Chốt bài</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
