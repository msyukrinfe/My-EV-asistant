import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  db,
  ensureFirestoreOnline,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from '../lib/firebase';
import type {
  ChatMessage,
  Conversation,
  ManualDocument,
  UserPreferences,
  VehicleProfile,
} from '../types';

export const DEFAULT_PREFERENCES: Omit<UserPreferences, 'ownerId'> = {
  autoReadResponse: false,
  speechRate: 1.0,
  voiceName: '',
  backgroundAnimation: true,
  evoAnimation: true,
};

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

async function withOfflineRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isFirestoreOfflineError(err) || attempt === maxRetries) {
        throw err;
      }
      await ensureFirestoreOnline();
      await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)));
    }
  }
  throw lastError;
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, path);
  try {
    await withOfflineRetry(async () => {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          uid: user.uid,
          email: (user.email || '').slice(0, 254),
          displayName: (user.displayName || '').slice(0, 120),
          photoURL: (user.photoURL || '').slice(0, 512),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(ref, {
          email: (user.email || '').slice(0, 254),
          displayName: (user.displayName || '').slice(0, 120),
          photoURL: (user.photoURL || '').slice(0, 512),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      console.warn('Firestore offline during ensureUserProfile, continuing without fatal error.');
      return;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ------------------------------------------------------------------
// Vehicles (My Car Profile)
// ------------------------------------------------------------------
export async function listVehicles(uid: string): Promise<VehicleProfile[]> {
  const path = `users/${uid}/vehicles`;
  try {
    const snap = await withOfflineRetry(() =>
      getDocs(query(collection(db, path), where('ownerId', '==', uid), limit(20)))
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<VehicleProfile, 'id'>) }))
      .sort((a, b) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveVehicle(
  uid: string,
  vehicle: Omit<VehicleProfile, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & {
    id?: string;
  }
): Promise<string> {
  const id = vehicle.id || `car_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `users/${uid}/vehicles/${id}`;

  const payload = {
    ownerId: uid,
    nickname: (vehicle.nickname || '').trim().slice(0, 80),
    brand: vehicle.brand.trim().slice(0, 80),
    model: vehicle.model.trim().slice(0, 100),
    variant: (vehicle.variant || '').trim().slice(0, 100),
    modelYear: (vehicle.modelYear || '').trim().slice(0, 16),
    color: (vehicle.color || '').trim().slice(0, 50),
    deliveryDate: (vehicle.deliveryDate || '').trim().slice(0, 32),
    batteryCapacityKwh: (vehicle.batteryCapacityKwh || '').trim().slice(0, 32),
    batteryType: (vehicle.batteryType || '').trim().slice(0, 60),
    acChargePowerKw: (vehicle.acChargePowerKw || '').trim().slice(0, 32),
    dcChargePowerKw: (vehicle.dcChargePowerKw || '').trim().slice(0, 32),
    standardRangeKm: (vehicle.standardRangeKm || '').trim().slice(0, 32),
    latestOdometerKm: (vehicle.latestOdometerKm || '').trim().slice(0, 32),
    warrantyInfo: (vehicle.warrantyInfo || '').trim().slice(0, 400),
    serviceCenterPhone: (vehicle.serviceCenterPhone || '').trim().slice(0, 40),
    emergencyPhone: (vehicle.emergencyPhone || '').trim().slice(0, 40),
    notes: (vehicle.notes || '').trim().slice(0, 1000),
    isPrimary: Boolean(vehicle.isPrimary),
    updatedAt: serverTimestamp(),
  };

  try {
    if (vehicle.id) {
      await updateDoc(doc(db, path), payload);
    } else {
      await setDoc(doc(db, path), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(
      err,
      vehicle.id ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

export async function removeVehicle(uid: string, vehicleId: string): Promise<void> {
  const path = `users/${uid}/vehicles/${vehicleId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ------------------------------------------------------------------
// Conversations & Messages
// ------------------------------------------------------------------
export async function listConversations(
  uid: string,
  pageLimit = 25,
  cursorDoc?: QueryDocumentSnapshot<DocumentData> | null
): Promise<{
  items: Conversation[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}> {
  const path = `users/${uid}/conversations`;
  try {
    const q = cursorDoc
      ? query(
          collection(db, path),
          where('ownerId', '==', uid),
          startAfter(cursorDoc),
          limit(pageLimit)
        )
      : query(collection(db, path), where('ownerId', '==', uid), limit(pageLimit));

    const snap = await withOfflineRetry(() => getDocs(q));
    const items = snap.docs
      .map((d) => {
        const data = d.data() as Omit<Conversation, 'id'>;
        return {
          id: d.id,
          ...data,
          updatedAtMs: toMillis(data.updatedAt),
        };
      })
      .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));

    return {
      items,
      lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
      hasMore: snap.docs.length === pageLimit,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createConversation(
  uid: string,
  title: string,
  vehicleId?: string
): Promise<Conversation> {
  const id = `conv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `users/${uid}/conversations/${id}`;
  const cleanTitle = title.trim().slice(0, 150) || 'สนทนาใหม่กับ EVO';

  try {
    await setDoc(doc(db, path), {
      ownerId: uid,
      title: cleanTitle,
      vehicleId: vehicleId || '',
      lastMessagePreview: '',
      messageCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id,
      ownerId: uid,
      title: cleanTitle,
      vehicleId: vehicleId || '',
      lastMessagePreview: '',
      messageCount: 0,
      updatedAtMs: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function renameConversation(
  uid: string,
  conversationId: string,
  newTitle: string
): Promise<void> {
  const path = `users/${uid}/conversations/${conversationId}`;
  try {
    await updateDoc(doc(db, path), {
      title: newTitle.trim().slice(0, 150),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listMessages(
  uid: string,
  conversationId: string,
  maxMessages = 60
): Promise<ChatMessage[]> {
  const path = `users/${uid}/conversations/${conversationId}/messages`;
  try {
    const snap = await getDocs(
      query(collection(db, path), where('ownerId', '==', uid), limit(maxMessages))
    );
    return snap.docs
      .map((d) => {
        const data = d.data() as Omit<ChatMessage, 'id'>;
        return {
          id: d.id,
          ...data,
          localTimestamp: toMillis(data.createdAt),
        };
      })
      .sort((a, b) => (a.localTimestamp || 0) - (b.localTimestamp || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function appendChatTurn(
  uid: string,
  conversationId: string,
  message: Omit<ChatMessage, 'id' | 'ownerId' | 'conversationId' | 'createdAt'>,
  nextMessageCount: number
): Promise<ChatMessage> {
  const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const msgPath = `users/${uid}/conversations/${conversationId}/messages/${msgId}`;
  const convPath = `users/${uid}/conversations/${conversationId}`;

  const docPayload: Record<string, unknown> = {
    ownerId: uid,
    conversationId,
    role: message.role,
    content: message.content.slice(0, 15800),
    createdAt: serverTimestamp(),
  };

  if (message.hasImage !== undefined) docPayload.hasImage = message.hasImage;
  if (message.imageNote) docPayload.imageNote = message.imageNote.slice(0, 200);
  if (message.urgencyLevel) docPayload.urgencyLevel = message.urgencyLevel.slice(0, 80);
  if (message.sources && message.sources.length > 0) {
    docPayload.sources = message.sources.slice(0, 8).map((s) => ({
      documentName: s.documentName.slice(0, 200),
      sectionTitle: (s.sectionTitle || '').slice(0, 200),
      pageNumber: s.pageNumber,
    }));
  }

  try {
    await setDoc(doc(db, msgPath), docPayload);
    await updateDoc(doc(db, convPath), {
      lastMessagePreview: message.content.replace(/\s+/g, ' ').trim().slice(0, 220),
      messageCount: Math.min(5000, nextMessageCount),
      updatedAt: serverTimestamp(),
    });
    return {
      id: msgId,
      ownerId: uid,
      conversationId,
      ...message,
      localTimestamp: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, msgPath);
  }
}

export async function deleteConversationWithMessages(
  uid: string,
  conversationId: string
): Promise<void> {
  const convPath = `users/${uid}/conversations/${conversationId}`;
  const msgsPath = `${convPath}/messages`;

  try {
    while (true) {
      const snap = await getDocs(
        query(collection(db, msgsPath), where('ownerId', '==', uid), limit(300))
      );
      if (snap.empty) break;
      const batch = writeBatch(db);
      for (const d of snap.docs) batch.delete(d.ref);
      await batch.commit();
    }
    await deleteDoc(doc(db, convPath));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, convPath);
  }
}

export async function clearAllConversations(uid: string): Promise<void> {
  const { items } = await listConversations(uid, 100, null);
  for (const conv of items) {
    await deleteConversationWithMessages(uid, conv.id);
  }
}

export async function exportConversationsBundle(uid: string): Promise<{
  exportedAt: string;
  conversations: Array<Conversation & { messages: ChatMessage[] }>;
}> {
  const { items } = await listConversations(uid, 100, null);
  const full = [];
  for (const conv of items) {
    const messages = await listMessages(uid, conv.id, 200);
    full.push({ ...conv, messages });
  }
  return {
    exportedAt: new Date().toISOString(),
    conversations: full,
  };
}

// ------------------------------------------------------------------
// Knowledge Base Documents
// ------------------------------------------------------------------
export async function listManualDocuments(uid: string): Promise<ManualDocument[]> {
  const path = `users/${uid}/documents`;
  try {
    const snap = await withOfflineRetry(() =>
      getDocs(query(collection(db, path), where('ownerId', '==', uid), limit(50)))
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ManualDocument, 'id'>) }))
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// ------------------------------------------------------------------
// Preferences & Daily Usage Mirror
// ------------------------------------------------------------------
export async function getUserPreferences(uid: string): Promise<UserPreferences> {
  const path = `users/${uid}/settings/preferences`;
  try {
    const snap = await withOfflineRetry(() => getDoc(doc(db, path)));
    if (snap.exists()) {
      return snap.data() as UserPreferences;
    }
    return { ownerId: uid, ...DEFAULT_PREFERENCES };
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      return { ownerId: uid, ...DEFAULT_PREFERENCES };
    }
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveUserPreferences(
  uid: string,
  prefs: Omit<UserPreferences, 'ownerId' | 'updatedAt'>
): Promise<void> {
  const path = `users/${uid}/settings/preferences`;
  try {
    await setDoc(doc(db, path), {
      ownerId: uid,
      autoReadResponse: Boolean(prefs.autoReadResponse),
      speechRate: Math.min(2.0, Math.max(0.5, Number(prefs.speechRate) || 1.0)),
      voiceName: (prefs.voiceName || '').slice(0, 120),
      backgroundAnimation: Boolean(prefs.backgroundAnimation),
      evoAnimation: Boolean(prefs.evoAnimation),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function mirrorDailyUsageCount(
  uid: string,
  dateId: string,
  count: number
): Promise<void> {
  const path = `users/${uid}/usage/${dateId}`;
  try {
    await setDoc(doc(db, path), {
      ownerId: uid,
      dateId,
      count,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal client mirror when server already tracks usage
  }
}
