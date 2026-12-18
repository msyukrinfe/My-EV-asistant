import { getServerConfig } from '../config/env.ts';
import { usesRedisQuota } from './redisQuotaService.ts';
import { getAdminFirestoreIfAvailable } from './authService.ts';

const THAI_STOP_WORDS = new Set([
  'และ', 'หรือ', 'ที่', 'ของ', 'ใน', 'การ', 'ความ', 'ได้', 'มี', 'ไม่', 'ให้', 'จะ',
  'เป็น', 'คือ', 'จาก', 'กับ', 'ด้วย', 'โดย', 'นี้', 'นั้น', 'ซึ่ง', 'แต่', 'ถ้า',
  'เมื่อ', 'หาก', 'อยู่', 'แล้ว', 'ยัง', 'ต้อง', 'ควร', 'สามารถ', 'อาจ', 'ไป', 'มา',
  'ทำ', 'ใช้', 'ระบบ', 'รถ', 'รถยนต์', 'ไฟฟ้า', 'the', 'and', 'for', 'with', 'that',
  'this', 'from', 'are', 'was', 'can', 'not', 'you', 'your', 'how', 'what', 'when',
]);

const EV_SYNONYM_MAP: Record<string, string[]> = {
  ชาร์จ: ['charging', 'charge', 'ac', 'dc', 'หัวชาร์จ', 'แบตเตอรี่'],
  แบต: ['แบตเตอรี่', 'battery', 'soc', 'kwh', 'hv'],
  แบตเตอรี่: ['แบต', 'battery', 'soc', 'kwh'],
  ไฟเตือน: ['warning', 'indicator', 'สัญลักษณ์', 'หน้าปัด', 'error', 'แจ้งเตือน'],
  ไฟโชว์: ['ไฟเตือน', 'warning', 'indicator', 'หน้าปัด'],
  หน้าปัด: ['cluster', 'instrument', 'display', 'ไฟเตือน'],
  ลมยาง: ['tpms', 'tire', 'pressure', 'ยาง'],
  เบรก: ['brake', 'abs', 'epb', 'regen'],
  กุญแจ: ['key', 'smart', 'nfc', 'ล็อก'],
  แอร์: ['ac', 'climate', 'hvac', 'ปรับอากาศ'],
  อัปเดต: ['ota', 'update', 'software'],
  ลากจูง: ['tow', 'towing', 'ฉุกเฉิน'],
  รีเซ็ต: ['reset', 'restart', 'reboot'],
  ระยะทาง: ['range', 'wltp', 'nedc', 'km'],
};

let thaiSegmenter: Intl.Segmenter | null = null;
try {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    thaiSegmenter = new Intl.Segmenter('th', { granularity: 'word' });
  }
} catch {
  thaiSegmenter = null;
}

function tokenizeThaiAndEnglish(text: string): string[] {
  const normalized = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s.-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return [];

  const tokens: string[] = [];
  if (thaiSegmenter) {
    for (const seg of thaiSegmenter.segment(normalized)) {
      if (!seg.isWordLike) continue;
      const w = seg.segment.trim();
      if (w.length >= 2 && !THAI_STOP_WORDS.has(w)) {
        tokens.push(w);
      }
    }
  } else {
    for (const part of normalized.split(/\s+/)) {
      if (part.length >= 2 && !THAI_STOP_WORDS.has(part)) {
        tokens.push(part);
      }
    }
  }
  return tokens;
}

function expandQueryTokens(queryText: string): string[] {
  const baseTokens = tokenizeThaiAndEnglish(queryText);
  const expanded = new Set<string>(baseTokens);

  for (const tok of baseTokens) {
    const syns = EV_SYNONYM_MAP[tok];
    if (syns) {
      for (const s of syns) expanded.add(s);
    }
  }

  return Array.from(expanded);
}

export interface LiveManualCitation {
  documentName: string;
  sectionTitle?: string;
  pageNumber: number;
  vehicleModel?: string;
}

export interface LiveManualChunk {
  documentName: string;
  vehicleModel?: string;
  vehicleVariant?: string;
  manualVersion?: string;
  pageNumber: number;
  sectionTitle?: string;
  content: string;
  score: number;
}

export interface LiveRagResult {
  found: boolean;
  searchedDocuments: number;
  chunks: LiveManualChunk[];
  citations: LiveManualCitation[];
  message: string;
}

interface StoredManualDoc {
  id: string;
  documentName: string;
  vehicleModel?: string;
  vehicleVariant?: string;
  manualVersion?: string;
  totalChunks: number;
  status: string;
}

interface StoredIndexEntry {
  term: string;
  chunkRefs: string[];
}

interface StoredChunkDoc {
  documentName: string;
  vehicleModel?: string;
  vehicleVariant?: string;
  manualVersion?: string;
  pageNumber: number;
  sectionTitle?: string;
  content: string;
}

// ---------------------------------------------------------------------------
// Firestore REST Decoder (enforces Firestore Security Rules via caller ID Token)
// ---------------------------------------------------------------------------
type FirestoreRestValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
};

function decodeRestValue(val: FirestoreRestValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue ?? '';
  if ('integerValue' in val) return Number(val.integerValue ?? 0);
  if ('doubleValue' in val) return Number(val.doubleValue ?? 0);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map((v) => decodeRestValue(v));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue?.fields || {})) {
      out[k] = decodeRestValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeRestFields(fields: Record<string, FirestoreRestValue> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeRestValue(v);
  }
  return out;
}

async function runOwnerQueryViaRest(params: {
  projectId: string;
  databaseId: string;
  idToken: string;
  parentRelativePath: string;
  collectionId: string;
  ownerUid: string;
  limitCount: number;
}): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const dbName = params.databaseId && params.databaseId !== '(default)' ? params.databaseId : '(default)';
  const parentDoc = params.parentRelativePath
    ? `projects/${params.projectId}/databases/${dbName}/documents/${params.parentRelativePath}`
    : `projects/${params.projectId}/databases/${dbName}/documents`;
  const url = `https://firestore.googleapis.com/v1/${parentDoc}:runQuery`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: params.collectionId }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'ownerId' },
            op: 'EQUAL',
            value: { stringValue: params.ownerUid },
          },
        },
        limit: params.limitCount,
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`FIRESTORE_REST_QUERY_${res.status}`);
  }

  const rows = (await res.json()) as Array<{
    document?: { name: string; fields?: Record<string, FirestoreRestValue> };
  }>;

  const docs: Array<{ id: string; data: Record<string, unknown> }> = [];
  for (const row of rows) {
    if (!row.document) continue;
    const parts = row.document.name.split('/');
    const id = parts[parts.length - 1] || '';
    docs.push({ id, data: decodeRestFields(row.document.fields) });
  }
  return docs;
}

async function getDocumentViaRest(params: {
  projectId: string;
  databaseId: string;
  idToken: string;
  docPath: string;
}): Promise<Record<string, unknown> | null> {
  const dbName = params.databaseId && params.databaseId !== '(default)' ? params.databaseId : '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${params.projectId}/databases/${dbName}/documents/${params.docPath}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
    },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`FIRESTORE_REST_GET_${res.status}`);
  }
  const doc = (await res.json()) as { fields?: Record<string, FirestoreRestValue> };
  return decodeRestFields(doc.fields);
}

// ---------------------------------------------------------------------------
// Authenticated Server-Side RAG Retrieval for Live Voice
// ---------------------------------------------------------------------------
export async function searchManualForLiveSession(params: {
  uid: string;
  idToken: string;
  queryText: string;
  vehicleModelHint?: string;
  vehicleBrandHint?: string;
  maxChunks?: number;
}): Promise<LiveRagResult> {
  const cfg = getServerConfig();
  const maxChunks = Math.min(Math.max(params.maxChunks ?? 4, 1), 5);
  const adminDb = usesRedisQuota() ? null : getAdminFirestoreIfAvailable();

  let manualDocs: StoredManualDoc[] = [];

  if (adminDb) {
    const snap = await adminDb
      .collection(`users/${params.uid}/documents`)
      .where('ownerId', '==', params.uid)
      .limit(20)
      .get();

    manualDocs = snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          documentName: String(data.documentName || 'คู่มือรถยนต์'),
          vehicleModel: data.vehicleModel ? String(data.vehicleModel) : undefined,
          vehicleVariant: data.vehicleVariant ? String(data.vehicleVariant) : undefined,
          manualVersion: data.manualVersion ? String(data.manualVersion) : undefined,
          totalChunks: Number(data.totalChunks || 0),
          status: String(data.status || ''),
        };
      })
      .filter((d) => (d.status === 'ready' || d.status === 'partial') && d.totalChunks > 0);
  } else if (cfg.firebaseProjectId) {
    const rows = await runOwnerQueryViaRest({
      projectId: cfg.firebaseProjectId,
      databaseId: cfg.firebaseDatabaseId,
      idToken: params.idToken,
      parentRelativePath: `users/${params.uid}`,
      collectionId: 'documents',
      ownerUid: params.uid,
      limitCount: 20,
    });

    manualDocs = rows
      .map(({ id, data }) => ({
        id,
        documentName: String(data.documentName || 'คู่มือรถยนต์'),
        vehicleModel: data.vehicleModel ? String(data.vehicleModel) : undefined,
        vehicleVariant: data.vehicleVariant ? String(data.vehicleVariant) : undefined,
        manualVersion: data.manualVersion ? String(data.manualVersion) : undefined,
        totalChunks: Number(data.totalChunks || 0),
        status: String(data.status || ''),
      }))
      .filter((d) => (d.status === 'ready' || d.status === 'partial') && d.totalChunks > 0);
  }

  if (manualDocs.length === 0) {
    return {
      found: false,
      searchedDocuments: 0,
      chunks: [],
      citations: [],
      message:
        'ไม่พบคู่มือรถยนต์ใน Knowledge Base ของผู้ใช้ หากต้องการตอบด้วยความรู้ทั่วไป ให้แจ้งผู้ใช้อย่างชัดเจนว่ายังไม่มีคู่มือในระบบ',
    };
  }

  const activeModelLower = (params.vehicleModelHint || '').trim().toLowerCase();
  const activeBrandLower = (params.vehicleBrandHint || '').trim().toLowerCase();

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

  const queryTokens = expandQueryTokens(params.queryText);
  if (queryTokens.length === 0) {
    return {
      found: false,
      searchedDocuments: manualDocs.length,
      chunks: [],
      citations: [],
      message: 'คำค้นหาไม่เพียงพอสำหรับค้นหาในคู่มือ กรุณาถามหรือระบุคำสำคัญเพิ่มเติม',
    };
  }
  const querySet = new Set(queryTokens);

  const candidates: Array<{ documentId: string; chunkId: string; score: number }> = [];

  for (const manual of manualDocs.slice(0, 3)) {
    const chunkScoreMap = new Map<string, number>();

    let shardRows: Array<{ entries: StoredIndexEntry[] }> = [];
    if (adminDb) {
      const shardSnap = await adminDb
        .collection(`users/${params.uid}/documents/${manual.id}/indexes`)
        .where('ownerId', '==', params.uid)
        .limit(60)
        .get();
      shardRows = shardSnap.docs.map((s) => ({
        entries: ((s.data() as { entries?: StoredIndexEntry[] }).entries || []),
      }));
    } else if (cfg.firebaseProjectId) {
      const rows = await runOwnerQueryViaRest({
        projectId: cfg.firebaseProjectId,
        databaseId: cfg.firebaseDatabaseId,
        idToken: params.idToken,
        parentRelativePath: `users/${params.uid}/documents/${manual.id}`,
        collectionId: 'indexes',
        ownerUid: params.uid,
        limitCount: 60,
      });
      shardRows = rows.map(({ data }) => ({
        entries: Array.isArray(data.entries) ? (data.entries as StoredIndexEntry[]) : [],
      }));
    }

    for (const shard of shardRows) {
      for (const entry of shard.entries || []) {
        const term = String(entry.term || '');
        if (!term) continue;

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

        if (matchedWeight > 0 && Array.isArray(entry.chunkRefs)) {
          const idf = Math.max(0.5, 2.5 - Math.log(1 + entry.chunkRefs.length));
          for (const refId of entry.chunkRefs) {
            chunkScoreMap.set(refId, (chunkScoreMap.get(refId) || 0) + matchedWeight * idf);
          }
        }
      }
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

  const chunks: LiveManualChunk[] = [];
  for (const cand of topCandidates) {
    const docPath = `users/${params.uid}/documents/${cand.documentId}/chunks/${cand.chunkId}`;
    let rawChunk: Record<string, unknown> | null = null;

    if (adminDb) {
      const snap = await adminDb.doc(docPath).get();
      if (snap.exists) {
        rawChunk = snap.data() as Record<string, unknown>;
      }
    } else if (cfg.firebaseProjectId) {
      rawChunk = await getDocumentViaRest({
        projectId: cfg.firebaseProjectId,
        databaseId: cfg.firebaseDatabaseId,
        idToken: params.idToken,
        docPath,
      });
    }

    if (rawChunk && typeof rawChunk.content === 'string') {
      const typed = rawChunk as unknown as StoredChunkDoc;
      chunks.push({
        documentName: typed.documentName || 'คู่มือรถยนต์',
        vehicleModel: typed.vehicleModel,
        vehicleVariant: typed.vehicleVariant,
        manualVersion: typed.manualVersion,
        pageNumber: Number(typed.pageNumber || 1),
        sectionTitle: typed.sectionTitle,
        content: typed.content.slice(0, 1400),
        score: cand.score,
      });
    }
  }

  const citationMap = new Map<string, LiveManualCitation>();
  for (const ch of chunks) {
    const key = `${ch.documentName}__${ch.pageNumber}`;
    if (!citationMap.has(key)) {
      citationMap.set(key, {
        documentName: ch.documentName,
        sectionTitle: ch.sectionTitle,
        pageNumber: ch.pageNumber,
        vehicleModel: ch.vehicleModel,
      });
    }
  }
  const citations = Array.from(citationMap.values()).slice(0, 6);

  if (chunks.length === 0) {
    return {
      found: false,
      searchedDocuments: manualDocs.length,
      chunks: [],
      citations: [],
      message:
        'ไม่พบหัวข้อที่ตรงกับคำถามนี้ในคู่มือรถที่นำเข้าไว้ใน Knowledge Base (หากอธิบายด้วยความรู้ทั่วไป ต้องบอกผู้ใช้ชัดเจนว่าข้อมูลยังไม่ได้รับการยืนยันจากคู่มือรถ)',
    };
  }

  return {
    found: true,
    searchedDocuments: manualDocs.length,
    chunks,
    citations,
    message: `พบเนื้อหาอ้างอิงจากคู่มือรถจำนวน ${chunks.length} ส่วน (ให้ตอบโดยอ้างอิงชื่อคู่มือและเลขหน้าตามข้อมูลจริงเท่านั้น)`,
  };
}
