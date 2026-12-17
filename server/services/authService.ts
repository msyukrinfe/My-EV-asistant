import { initializeApp, getApps, getApp, cert } from 'firebase-admin/app';
import type { App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import type { Firestore } from 'firebase-admin/firestore';
import { getServerConfig } from '../config/env.ts';

export interface AuthenticatedOwner {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export class AuthError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

let cachedAdminApp: App | null = null;
let cachedAdminDb: Firestore | null = null;
let hasServiceAccountCreds = false;

export function getFirebaseAdminApp(): App {
  if (cachedAdminApp) return cachedAdminApp;

  const cfg = getServerConfig();
  if (!cfg.firebaseProjectId) {
    throw new AuthError(
      503,
      'FIREBASE_NOT_CONFIGURED',
      'ยังไม่ได้กำหนดค่า Firebase Project ID บนเซิร์ฟเวอร์'
    );
  }

  if (getApps().length > 0) {
    cachedAdminApp = getApp();
  } else if (cfg.firebaseClientEmail && cfg.firebasePrivateKey) {
    hasServiceAccountCreds = true;
    cachedAdminApp = initializeApp({
      credential: cert({
        projectId: cfg.firebaseProjectId,
        clientEmail: cfg.firebaseClientEmail,
        privateKey: cfg.firebasePrivateKey,
      }),
      projectId: cfg.firebaseProjectId,
    });
  } else {
    hasServiceAccountCreds = false;
    cachedAdminApp = initializeApp({
      projectId: cfg.firebaseProjectId,
    });
  }

  return cachedAdminApp;
}

export function getAdminFirestoreIfAvailable(): Firestore | null {
  const cfg = getServerConfig();
  if (!cfg.firebaseClientEmail || !cfg.firebasePrivateKey) {
    return null;
  }
  if (cachedAdminDb) return cachedAdminDb;
  const app = getFirebaseAdminApp();
  if (!hasServiceAccountCreds) return null;
  cachedAdminDb =
    cfg.firebaseDatabaseId && cfg.firebaseDatabaseId !== '(default)'
      ? getFirestore(app, cfg.firebaseDatabaseId)
      : getFirestore(app);
  return cachedAdminDb;
}

export async function verifyOwnerRequest(authHeader: string | undefined): Promise<AuthenticatedOwner> {
  const cfg = getServerConfig();

  // Fail closed when owner allowlist is not configured
  if (!cfg.ownerEmail && !cfg.ownerUid) {
    throw new AuthError(
      503,
      'OWNER_NOT_CONFIGURED',
      'ยังไม่ได้กำหนดค่า OWNER_EMAIL หรือ OWNER_UID ใน Environment Variables ของเซิร์ฟเวอร์'
    );
  }

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AuthError(401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบก่อนใช้งาน');
  }

  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 8192) {
    throw new AuthError(401, 'INVALID_TOKEN', 'โทเคนยืนยันตัวตนไม่ถูกต้อง');
  }

  const app = getFirebaseAdminApp();
  let decoded;
  try {
    decoded = await getAuth(app).verifyIdToken(idToken);
  } catch {
    throw new AuthError(401, 'TOKEN_VERIFICATION_FAILED', 'ไม่สามารถตรวจสอบสิทธิ์การเข้าสู่ระบบได้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
  }

  if (!decoded.email_verified) {
    throw new AuthError(403, 'EMAIL_NOT_VERIFIED', 'บัญชีนี้ยังไม่ได้ยืนยันอีเมล');
  }

  const callerUid = decoded.uid;
  const callerEmail = (decoded.email || '').trim().toLowerCase();

  const uidMatched = Boolean(cfg.ownerUid && callerUid === cfg.ownerUid);
  const emailMatched = Boolean(cfg.ownerEmail && callerEmail && callerEmail === cfg.ownerEmail);

  if (!uidMatched && !emailMatched) {
    throw new AuthError(
      403,
      'FORBIDDEN_OWNER_ONLY',
      'บัญชี Google ของคุณไม่ได้รับอนุญาตให้ใช้งานระบบส่วนตัวนี้'
    );
  }

  return {
    uid: callerUid,
    email: callerEmail,
    emailVerified: true,
  };
}
