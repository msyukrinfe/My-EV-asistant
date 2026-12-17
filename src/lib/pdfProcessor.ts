import * as pdfjsLib from 'pdfjs-dist';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { extractTopKeywords } from './thaiTokenizer';
import type { IndexEntry, PdfImportCheckpoint } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

const CHECKPOINT_STORAGE_PREFIX = 'evo_pdf_ckpt_';
const CHUNK_TARGET_CHARS = 1600; // ~450-700 Thai/English tokens
const CHUNK_OVERLAP_CHARS = 180;
const BATCH_CHUNK_LIMIT = 25;
const SHARD_MAX_ENTRIES = 110;

export interface PdfImportParams {
  uid: string;
  file: File;
  documentName: string;
  vehicleModel: string;
  vehicleVariant: string;
  manualVersion: string;
  resumeCheckpoint?: PdfImportCheckpoint | null;
  abortSignal?: AbortSignal;
  onProgress: (info: {
    processedPages: number;
    totalPages: number;
    totalChunks: number;
    failedPages: number[];
    percent: number;
    phase: 'extracting' | 'indexing' | 'done';
  }) => void;
}

export interface PdfImportResult {
  documentId: string;
  status: 'ready' | 'partial' | 'failed';
  totalPages: number;
  processedPages: number;
  totalChunks: number;
  failedPages: number[];
}

export function getFileFingerprint(file: File): string {
  return `${file.name}__${file.size}__${file.lastModified}`;
}

export function loadLocalCheckpoint(fingerprint: string): PdfImportCheckpoint | null {
  try {
    const raw = localStorage.getItem(`${CHECKPOINT_STORAGE_PREFIX}${fingerprint}`);
    if (!raw) return null;
    return JSON.parse(raw) as PdfImportCheckpoint;
  } catch {
    return null;
  }
}

export function saveLocalCheckpoint(ckpt: PdfImportCheckpoint): void {
  try {
    localStorage.setItem(
      `${CHECKPOINT_STORAGE_PREFIX}${ckpt.fingerprint}`,
      JSON.stringify(ckpt)
    );
  } catch {
    // Ignore storage quota warnings
  }
}

export function clearLocalCheckpoint(fingerprint: string): void {
  try {
    localStorage.removeItem(`${CHECKPOINT_STORAGE_PREFIX}${fingerprint}`);
  } catch {
    // Ignore
  }
}

function detectSectionTitle(pageText: string): string {
  const lines = pageText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 3 && l.length <= 100);
  if (lines.length === 0) return '';
  return lines[0].slice(0, 180);
}

function splitPageIntoChunks(pageText: string): string[] {
  const cleaned = pageText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= CHUNK_TARGET_CHARS) {
    return [cleaned];
  }

  const chunks: string[] = [];
  let start = 0;
  while (start < cleaned.length) {
    let end = Math.min(cleaned.length, start + CHUNK_TARGET_CHARS);
    if (end < cleaned.length) {
      const lastSpace = cleaned.lastIndexOf(' ', end);
      if (lastSpace > start + CHUNK_TARGET_CHARS * 0.6) {
        end = lastSpace;
      }
    }
    const piece = cleaned.slice(start, end).trim();
    if (piece.length > 0) {
      chunks.push(piece);
    }
    if (end >= cleaned.length) break;
    start = Math.max(end - CHUNK_OVERLAP_CHARS, start + 1);
  }
  return chunks;
}

async function rebuildAndWriteIndexShards(
  uid: string,
  documentId: string,
  termMap: Map<string, Set<string>>
): Promise<void> {
  const indexesPath = `users/${uid}/documents/${documentId}/indexes`;

  // Delete any previous shards for this document before writing fresh ones
  try {
    const existingSnap = await getDocs(
      query(collection(db, indexesPath), where('ownerId', '==', uid), limit(500))
    );
    if (!existingSnap.empty) {
      let delBatch = writeBatch(db);
      let count = 0;
      for (const d of existingSnap.docs) {
        delBatch.delete(d.ref);
        count++;
        if (count >= 400) {
          await delBatch.commit();
          delBatch = writeBatch(db);
          count = 0;
        }
      }
      if (count > 0) await delBatch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, indexesPath);
  }

  const entries: IndexEntry[] = [];
  for (const [term, refsSet] of termMap.entries()) {
    // Cap refs per term to keep shard docs compact and fast
    const chunkRefs = Array.from(refsSet).slice(0, 20);
    if (chunkRefs.length > 0) {
      entries.push({ term, chunkRefs });
    }
  }

  // Write in shards of SHARD_MAX_ENTRIES
  let shardNumber = 0;
  let batch = writeBatch(db);
  let batchOps = 0;

  for (let i = 0; i < entries.length; i += SHARD_MAX_ENTRIES) {
    const slice = entries.slice(i, i + SHARD_MAX_ENTRIES);
    const shardId = `shard_${shardNumber}`;
    const shardRef = doc(db, indexesPath, shardId);
    batch.set(shardRef, {
      ownerId: uid,
      documentId,
      shardNumber,
      entries: slice,
      createdAt: serverTimestamp(),
    });
    shardNumber++;
    batchOps++;
    if (batchOps >= 20) {
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, indexesPath);
      }
      batch = writeBatch(db);
      batchOps = 0;
    }
  }

  if (batchOps > 0) {
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, indexesPath);
    }
  }
}

export async function processLargePdfAndImport(
  params: PdfImportParams
): Promise<PdfImportResult> {
  const {
    uid,
    file,
    documentName,
    vehicleModel,
    vehicleVariant,
    manualVersion,
    resumeCheckpoint,
    abortSignal,
    onProgress,
  } = params;

  const fingerprint = getFileFingerprint(file);
  const documentId =
    resumeCheckpoint?.documentId ||
    `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const docPath = `users/${uid}/documents/${documentId}`;
  const chunksPath = `${docPath}/chunks`;
  const blobUrl = URL.createObjectURL(file);

  const termToChunkRefs = new Map<string, Set<string>>();

  let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;

  try {
    loadingTask = pdfjsLib.getDocument({
      url: blobUrl,
      disableAutoFetch: true,
      rangeChunkSize: 65536,
    });

    const pdf = await loadingTask.promise;
    const totalPages = pdf.numPages;

    let startPage = 1;
    let totalChunks = 0;
    const failedPages: number[] = [];

    if (resumeCheckpoint && resumeCheckpoint.documentId === documentId) {
      startPage = Math.max(1, resumeCheckpoint.lastProcessedPage + 1);
      totalChunks = resumeCheckpoint.totalChunks;
      failedPages.push(...resumeCheckpoint.failedPages);

      // Hydrate existing index shards so resumed build preserves prior page terms
      try {
        const existingShards = await getDocs(
          query(
            collection(db, `${docPath}/indexes`),
            where('ownerId', '==', uid),
            limit(500)
          )
        );
        for (const sDoc of existingShards.docs) {
          const data = sDoc.data() as { entries?: IndexEntry[] };
          for (const e of data.entries || []) {
            if (!termToChunkRefs.has(e.term)) {
              termToChunkRefs.set(e.term, new Set());
            }
            for (const ref of e.chunkRefs || []) {
              termToChunkRefs.get(e.term)!.add(ref);
            }
          }
        }
      } catch {
        // Non-fatal if resuming from a run that hadn't written shards yet
      }

      try {
        await updateDoc(doc(db, docPath), {
          status: 'processing',
          errorMessage: '',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, docPath);
      }
    } else {
      try {
        await setDoc(doc(db, docPath), {
          ownerId: uid,
          documentName: documentName.slice(0, 200),
          vehicleModel: vehicleModel.slice(0, 120),
          vehicleVariant: vehicleVariant.slice(0, 120),
          manualVersion: manualVersion.slice(0, 60),
          totalPages,
          processedPages: 0,
          totalChunks: 0,
          failedPagesCount: 0,
          failedPages: [],
          status: 'processing',
          errorMessage: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, docPath);
      }
    }

    let pendingBatch = writeBatch(db);
    let pendingBatchCount = 0;
    let processedPages = startPage - 1;

    const flushBatch = async (currentPage: number) => {
      if (pendingBatchCount > 0) {
        try {
          await pendingBatch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, chunksPath);
        }
        pendingBatch = writeBatch(db);
        pendingBatchCount = 0;
      }

      try {
        await updateDoc(doc(db, docPath), {
          processedPages: currentPage,
          totalChunks,
          failedPagesCount: failedPages.length,
          failedPages: failedPages.slice(0, 50),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, docPath);
      }

      saveLocalCheckpoint({
        fingerprint,
        documentId,
        documentName,
        vehicleModel,
        vehicleVariant,
        manualVersion,
        totalPages,
        lastProcessedPage: currentPage,
        totalChunks,
        failedPages: failedPages.slice(0, 50),
        updatedAt: Date.now(),
      });
    };

    for (let pageNum = startPage; pageNum <= totalPages; pageNum++) {
      if (abortSignal?.aborted) {
        await flushBatch(processedPages);
        await updateDoc(doc(db, docPath), {
          status: totalChunks > 0 ? 'partial' : 'failed',
          errorMessage: 'ผู้ใช้หยุดการนำเข้าชั่วคราว (สามารถกดดำเนินการต่อจากจุดเดิมได้)',
          updatedAt: serverTimestamp(),
        });
        await pdf.cleanup();
        throw new Error('IMPORT_ABORTED');
      }

      let pageText = '';
      try {
        const page = await pdf.getPage(pageNum);
        const textContent = await page.getTextContent();
        pageText = textContent.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .trim();
        page.cleanup();
      } catch {
        pageText = '';
      }

      if (!pageText || pageText.replace(/\s+/g, '').length < 8) {
        failedPages.push(pageNum);
      } else {
        const sectionTitle = detectSectionTitle(pageText);
        const pageChunks = splitPageIntoChunks(pageText);

        for (let cIdx = 0; cIdx < pageChunks.length; cIdx++) {
          const content = pageChunks[cIdx].slice(0, 4400);
          const chunkId = `p${pageNum}_c${cIdx}`;
          const searchKeywords = extractTopKeywords(`${sectionTitle} ${content}`, 45);

          for (const kw of searchKeywords.slice(0, 24)) {
            if (!termToChunkRefs.has(kw)) {
              termToChunkRefs.set(kw, new Set());
            }
            termToChunkRefs.get(kw)!.add(chunkId);
          }

          const chunkRef = doc(db, chunksPath, chunkId);
          pendingBatch.set(chunkRef, {
            ownerId: uid,
            documentId,
            documentName: documentName.slice(0, 200),
            vehicleModel: vehicleModel.slice(0, 120),
            vehicleVariant: vehicleVariant.slice(0, 120),
            manualVersion: manualVersion.slice(0, 60),
            pageNumber: pageNum,
            sectionTitle,
            content,
            searchKeywords,
            createdAt: serverTimestamp(),
          });
          pendingBatchCount++;
          totalChunks++;

          if (pendingBatchCount >= BATCH_CHUNK_LIMIT) {
            await flushBatch(pageNum);
          }
        }
      }

      processedPages = pageNum;
      const percent = Math.round((processedPages / totalPages) * 90);
      onProgress({
        processedPages,
        totalPages,
        totalChunks,
        failedPages: [...failedPages],
        percent,
        phase: 'extracting',
      });

      // Yield periodically to keep UI responsive on large 50MB+ files
      if (pageNum % 5 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await flushBatch(processedPages);

    onProgress({
      processedPages,
      totalPages,
      totalChunks,
      failedPages: [...failedPages],
      percent: 94,
      phase: 'indexing',
    });

    if (totalChunks > 0) {
      await rebuildAndWriteIndexShards(uid, documentId, termToChunkRefs);
    }

    const finalStatus: 'ready' | 'partial' | 'failed' =
      totalChunks === 0
        ? 'failed'
        : failedPages.length > 0
        ? 'partial'
        : 'ready';

    const errorMessage =
      finalStatus === 'failed'
        ? 'ไม่พบข้อความที่สามารถอ่านได้ในไฟล์ PDF นี้ (อาจเป็นไฟล์ภาพสแกนทั้งเล่ม) กรุณาเพิ่มข้อความคู่มือที่ตรวจสอบแล้วด้วยตนเอง'
        : finalStatus === 'partial'
        ? `อ่านข้อความไม่สำเร็จ ${failedPages.length} หน้า (อาจเป็นหน้าภาพสแกนหรือตารางรูปภาพ)`
        : '';

    try {
      await updateDoc(doc(db, docPath), {
        processedPages,
        totalChunks,
        failedPagesCount: failedPages.length,
        failedPages: failedPages.slice(0, 50),
        status: finalStatus,
        errorMessage,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, docPath);
    }

    if (finalStatus !== 'failed') {
      clearLocalCheckpoint(fingerprint);
    }

    onProgress({
      processedPages,
      totalPages,
      totalChunks,
      failedPages: [...failedPages],
      percent: 100,
      phase: 'done',
    });

    await pdf.cleanup();

    return {
      documentId,
      status: finalStatus,
      totalPages,
      processedPages,
      totalChunks,
      failedPages,
    };
  } finally {
    if (loadingTask) {
      await loadingTask.destroy().catch(() => {});
    }
    URL.revokeObjectURL(blobUrl);
  }
}

export async function appendManualVerifiedText(params: {
  uid: string;
  documentId: string;
  documentName: string;
  vehicleModel: string;
  vehicleVariant: string;
  manualVersion: string;
  pageNumber: number;
  sectionTitle: string;
  text: string;
  currentTotalChunks: number;
}): Promise<void> {
  const {
    uid,
    documentId,
    documentName,
    vehicleModel,
    vehicleVariant,
    manualVersion,
    pageNumber,
    sectionTitle,
    text,
    currentTotalChunks,
  } = params;

  const docPath = `users/${uid}/documents/${documentId}`;
  const chunksPath = `${docPath}/chunks`;
  const indexesPath = `${docPath}/indexes`;

  const chunks = splitPageIntoChunks(text);
  if (chunks.length === 0) {
    throw new Error('กรุณากรอกข้อความคู่มือที่ต้องการบันทึก');
  }

  const batch = writeBatch(db);
  const newTermMap = new Map<string, Set<string>>();

  // Read existing index shards so we merge cleanly
  try {
    const existingShards = await getDocs(
      query(collection(db, indexesPath), where('ownerId', '==', uid), limit(500))
    );
    for (const sDoc of existingShards.docs) {
      const data = sDoc.data() as { entries?: IndexEntry[] };
      for (const e of data.entries || []) {
        if (!newTermMap.has(e.term)) newTermMap.set(e.term, new Set());
        for (const ref of e.chunkRefs || []) newTermMap.get(e.term)!.add(ref);
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, indexesPath);
  }

  let added = 0;
  for (let i = 0; i < chunks.length; i++) {
    const chunkId = `manual_p${pageNumber}_${Date.now()}_${i}`;
    const keywords = extractTopKeywords(`${sectionTitle} ${chunks[i]}`, 45);

    for (const kw of keywords.slice(0, 24)) {
      if (!newTermMap.has(kw)) newTermMap.set(kw, new Set());
      newTermMap.get(kw)!.add(chunkId);
    }

    batch.set(doc(db, chunksPath, chunkId), {
      ownerId: uid,
      documentId,
      documentName: documentName.slice(0, 200),
      vehicleModel: vehicleModel.slice(0, 120),
      vehicleVariant: vehicleVariant.slice(0, 120),
      manualVersion: manualVersion.slice(0, 60),
      pageNumber,
      sectionTitle: sectionTitle.slice(0, 200),
      content: chunks[i].slice(0, 4400),
      searchKeywords: keywords,
      createdAt: serverTimestamp(),
    });
    added++;
  }

  try {
    await batch.commit();
    await rebuildAndWriteIndexShards(uid, documentId, newTermMap);
    await updateDoc(doc(db, docPath), {
      totalChunks: currentTotalChunks + added,
      status: 'ready',
      errorMessage: '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, docPath);
  }
}

export async function deleteManualDocumentWithChildren(
  uid: string,
  documentId: string
): Promise<void> {
  const docPath = `users/${uid}/documents/${documentId}`;

  for (const sub of ['chunks', 'indexes']) {
    const subPath = `${docPath}/${sub}`;
    try {
      while (true) {
        const snap = await getDocs(
          query(collection(db, subPath), where('ownerId', '==', uid), limit(300))
        );
        if (snap.empty) break;
        const batch = writeBatch(db);
        for (const d of snap.docs) {
          batch.delete(d.ref);
        }
        await batch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, subPath);
    }
  }

  try {
    await deleteDoc(doc(db, docPath));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}
