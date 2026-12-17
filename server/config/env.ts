import fs from 'node:fs';
import path from 'node:path';

export interface ServerConfig {
  geminiApiKey: string;
  geminiModel: string;
  geminiLiveModel: string;
  ownerEmail: string;
  ownerUid: string;
  maxAiRequestsPerDay: number;
  maxAiRequestsPerMinute: number;
  maxLiveSessionsPerDay: number;
  maxLiveSessionSeconds: number;
  firebaseProjectId: string;
  firebaseClientEmail: string;
  firebasePrivateKey: string;
  firebaseDatabaseId: string;
}

interface AppletFirebaseConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

function readAppletConfig(): AppletFirebaseConfig {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, 'utf-8');
      const parsed = JSON.parse(raw) as AppletFirebaseConfig;
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        return parsed;
      }
    }
  } catch {
    // Ignore malformed optional config file
  }
  return {};
}

function parsePositiveInt(val: string | undefined, fallback: number): number {
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : fallback;
}

export function getServerConfig(): ServerConfig {
  const appletCfg = readAppletConfig();
  return {
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    geminiModel: (process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite').trim(),
    geminiLiveModel: (process.env.GEMINI_LIVE_MODEL || 'gemini-live-duplex-1').trim(),
    ownerEmail: (process.env.OWNER_EMAIL || '').trim().toLowerCase(),
    ownerUid: (process.env.OWNER_UID || '').trim(),
    maxAiRequestsPerDay: parsePositiveInt(process.env.MAX_AI_REQUESTS_PER_DAY, 15),
    maxAiRequestsPerMinute: parsePositiveInt(process.env.MAX_AI_REQUESTS_PER_MINUTE, 3),
    maxLiveSessionsPerDay: parsePositiveInt(process.env.MAX_LIVE_SESSIONS_PER_DAY, 5),
    maxLiveSessionSeconds: parsePositiveInt(process.env.MAX_LIVE_SESSION_SECONDS, 300),
    firebaseProjectId: (process.env.FIREBASE_PROJECT_ID || appletCfg.projectId || '').trim(),
    firebaseClientEmail: (process.env.FIREBASE_CLIENT_EMAIL || '').trim(),
    firebasePrivateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim(),
    firebaseDatabaseId: (process.env.FIREBASE_DATABASE_ID || appletCfg.firestoreDatabaseId || '').trim(),
  };
}
