import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { expandQueryTokens } from './thaiTokenizer';
import type { IndexEntry, ManualChunk, ManualDocument, VehicleProfile } from '../types';

export interface RetrievedContext {
  chunks: Array<{
    documentName: string;
    vehicleModel?: string;
    vehicleVariant?: string;
    manualVersion?: string;
    pageNumber: number;
    sectionTitle?: string;
    content: string;
    score: number;
  }>;
  searchedDocuments: number;
}

export async function retrieveRelevantManualChunks(params: {
  uid: string;
  question: string;
  activeVehicle?: VehicleProfile | null;
  maxChunks?: number;
}): Promise<RetrievedContext> {
  const { uid, question, activeVehicle, maxChunks = 5 } = params;
  const docsPath = `users/${uid}/documents`;

  let manualDocs: ManualDocument[] = [];
  try {
    const docsSnap = await getDocs(
      query(collection(db, docsPath), where('ownerId', '==', uid), limit(20))
    );
    manualDocs = docsSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ManualDocument, 'id'>) }))
      .filter((d) => (d.status === 'ready' || d.status === 'partial') && d.totalChunks > 0);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, docsPath);
  }

  if (manualDocs.length === 0) {
    return { chunks: [], searchedDocuments: 0 };
  }

  // Prioritize manuals matching the active vehicle model
  const activeModelLower = (activeVehicle?.model || '').trim().toLowerCase();
  const activeBrandLower = (activeVehicle?.brand || '').trim().toLowerCase();

  manualDocs.sort((a, b) => {
    const aModel = (a.vehicleModel || '').toLowerCase();
    const bModel = (b.vehicleModel || '').toLowerCase();
    const aMatch =
      (activeModelLower && aModel.includes(activeModelLower)) ||
      (activeBrandLower && aModel.includes(activeBrandLower))
        ? 1
        : 0;
    const bMatch =
      (activeModelLower && bModel.includes(activeModelLower)) ||
      (activeBrandLower && bModel.includes(activeBrandLower))
        ? 1
        : 0;
    return bMatch - aMatch;
  });

  const queryTokens = expandQueryTokens(question);
  if (queryTokens.length === 0) {
    return { chunks: [], searchedDocuments: manualDocs.length };
  }
  const querySet = new Set(queryTokens);

  const candidates: Array<{ documentId: string; chunkId: string; score: number }> = [];

  // Search top 3 most relevant documents to bound Firestore reads
  for (const manual of manualDocs.slice(0, 3)) {
    const indexesPath = `users/${uid}/documents/${manual.id}/indexes`;
    const chunkScoreMap = new Map<string, number>();

    try {
      const shardSnap = await getDocs(
        query(collection(db, indexesPath), where('ownerId', '==', uid), limit(60))
      );

      for (const sDoc of shardSnap.docs) {
        const data = sDoc.data() as { entries?: IndexEntry[] };
        for (const entry of data.entries || []) {
          const term = entry.term;
          let matchedWeight = 0;
          if (querySet.has(term)) {
            matchedWeight = 2.0;
          } else {
            for (const qt of queryTokens) {
              if (qt.length >= 3 && (term.includes(qt) || qt.includes(term))) {
                matchedWeight = 1.0;
                break;
              }
            }
          }

          if (matchedWeight > 0) {
            const idf = Math.max(0.5, 2.5 - Math.log(1 + entry.chunkRefs.length));
            for (const refId of entry.chunkRefs) {
              chunkScoreMap.set(
                refId,
                (chunkScoreMap.get(refId) || 0) + matchedWeight * idf
              );
            }
          }
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, indexesPath);
    }

    const modelBoost =
      activeModelLower &&
      (manual.vehicleModel || '').toLowerCase().includes(activeModelLower)
        ? 1.25
        : 1.0;

    for (const [chunkId, rawScore] of chunkScoreMap.entries()) {
      candidates.push({
        documentId: manual.id,
        chunkId,
        score: rawScore * modelBoost,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const topCandidates = candidates.slice(0, maxChunks);

  const retrieved: RetrievedContext['chunks'] = [];
  for (const cand of topCandidates) {
    const chunkPath = `users/${uid}/documents/${cand.documentId}/chunks/${cand.chunkId}`;
    try {
      const snap = await getDoc(doc(db, chunkPath));
      if (snap.exists()) {
        const data = snap.data() as Omit<ManualChunk, 'id'>;
        retrieved.push({
          documentName: data.documentName,
          vehicleModel: data.vehicleModel,
          vehicleVariant: data.vehicleVariant,
          manualVersion: data.manualVersion,
          pageNumber: data.pageNumber,
          sectionTitle: data.sectionTitle,
          content: data.content,
          score: cand.score,
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, chunkPath);
    }
  }

  return {
    chunks: retrieved,
    searchedDocuments: manualDocs.length,
  };
}
