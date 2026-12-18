export type NavTab = 'chat' | 'car' | 'knowledge' | 'history' | 'settings';

export type EvoState = 'standby' | 'listening' | 'thinking' | 'responding' | 'offline';

export interface VehicleProfile {
  id: string;
  ownerId: string;
  nickname?: string;
  brand: string;
  model: string;
  variant?: string;
  modelYear?: string;
  color?: string;
  deliveryDate?: string;
  batteryCapacityKwh?: string;
  batteryType?: string;
  acChargePowerKw?: string;
  dcChargePowerKw?: string;
  standardRangeKm?: string;
  latestOdometerKm?: string;
  warrantyInfo?: string;
  serviceCenterPhone?: string;
  emergencyPhone?: string;
  notes?: string;
  isPrimary?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ManualCitation {
  documentName: string;
  sectionTitle?: string;
  pageNumber: number;
  vehicleModel?: string;
}

export interface ChatMessage {
  id: string;
  ownerId: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  hasImage?: boolean;
  imageNote?: string;
  urgencyLevel?: string;
  sources?: ManualCitation[];
  createdAt?: unknown;
  localTimestamp?: number;
}

export interface Conversation {
  id: string;
  ownerId: string;
  title: string;
  vehicleId?: string;
  lastMessagePreview?: string;
  messageCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
  updatedAtMs?: number;
}

export interface ManualDocument {
  id: string;
  ownerId: string;
  documentName: string;
  vehicleModel?: string;
  vehicleVariant?: string;
  manualVersion?: string;
  totalPages: number;
  processedPages: number;
  totalChunks: number;
  failedPagesCount?: number;
  failedPages?: number[];
  status: 'processing' | 'ready' | 'partial' | 'failed';
  errorMessage?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ManualChunk {
  id: string;
  ownerId: string;
  documentId: string;
  documentName: string;
  vehicleModel?: string;
  vehicleVariant?: string;
  manualVersion?: string;
  pageNumber: number;
  sectionTitle?: string;
  content: string;
  searchKeywords: string[];
  createdAt?: unknown;
}

export interface IndexEntry {
  term: string;
  chunkRefs: string[];
}

export interface ManualIndexShard {
  id: string;
  ownerId: string;
  documentId: string;
  shardNumber: number;
  entries: IndexEntry[];
}

export interface UserPreferences {
  ownerId: string;
  autoReadResponse: boolean;
  speechRate: number;
  voiceName?: string;
  backgroundAnimation: boolean;
  evoAnimation: boolean;
  updatedAt?: unknown;
}

export interface ServerHealth {
  ok: boolean;
  hasGeminiKey: boolean;
  hasOwnerAllowlist: boolean;
  hasFirebaseProject: boolean;
  adminFirestoreEnabled: boolean;
  configuredModel: string;
  liveModel?: string;
  liveSupported?: boolean;
  maxDailyRequests: number;
  maxMinuteRequests: number;
  maxLiveSessionsPerDay?: number;
  maxLiveSessionSeconds?: number;
}

export interface UsageSnapshot {
  dateId: string;
  dailyUsed: number;
  dailyLimit: number;
  minuteUsed: number;
  minuteLimit: number;
  storageMode: 'firestore-transaction' | 'redis-transaction' | 'server-memory';
}

export type EvoLiveState =
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'muted'
  | 'disconnected'
  | 'error';

export type LiveTransportMode = 'webrtc' | 'websocket' | 'none';

export interface LiveQuotaSnapshot {
  dateId: string;
  dailyUsed: number;
  dailyLimit: number;
  maxSessionSeconds: number;
  activeSessionId: string | null;
  activeExpiresAt: number | null;
  quotaExhaustedToday: boolean;
  storageMode: 'firestore-transaction' | 'redis-transaction' | 'server-memory';
  persistentAcrossInstances: boolean;
}

export interface LiveTranscriptTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  interim?: boolean;
  sources?: ManualCitation[];
  timestamp: number;
}

export interface PdfImportCheckpoint {
  fingerprint: string;
  documentId: string;
  documentName: string;
  vehicleModel: string;
  vehicleVariant: string;
  manualVersion: string;
  totalPages: number;
  lastProcessedPage: number;
  totalChunks: number;
  failedPages: number[];
  updatedAt: number;
}
