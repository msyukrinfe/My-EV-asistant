import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { LogIn, ShieldCheck, AlertTriangle, Server, Copy, Check } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import type { ServerHealth } from '../types';

interface AuthGateProps {
  serverHealth: ServerHealth | null;
  authErrorMessage?: string;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  serverHealth,
  authErrorMessage,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [localError, setLocalError] = useState('');
  const [unauthorizedDomain, setUnauthorizedDomain] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);

  const currentHostname =
    typeof window !== 'undefined' ? window.location.hostname : '';

  const handleCopyDomain = async () => {
    if (!currentHostname) return;
    try {
      await navigator.clipboard.writeText(currentHostname);
      setCopiedDomain(true);
      window.setTimeout(() => setCopiedDomain(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleGoogleSignIn = async () => {
    setLocalError('');
    setUnauthorizedDomain(false);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (msg.includes('popup-closed-by-user') || code === 'auth/popup-closed-by-user') {
        setLocalError('ยกเลิกการเข้าสู่ระบบ');
      } else if (
        msg.includes('unauthorized-domain') ||
        code === 'auth/unauthorized-domain'
      ) {
        setUnauthorizedDomain(true);
        setLocalError(
          'โดเมนนี้ยังไม่ได้เพิ่มใน Authorized Domains ของ Firebase Authentication'
        );
      } else {
        setLocalError('ไม่สามารถเข้าสู่ระบบด้วย Google ได้ กรุณาลองใหม่อีกครั้ง');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const missingConfig =
    serverHealth && (!serverHealth.hasGeminiKey || !serverHealth.hasOwnerAllowlist);

  return (
    <div className="relative z-10 flex min-h-screen items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-3xl border border-[#00E5FF]/25 bg-[#050B28]/90 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
        <div className="flex items-center gap-3.5">
          <img
            src="/icon-192.png"
            alt="My EV Assistant Icon"
            referrerPolicy="no-referrer"
            className="h-14 w-14 rounded-2xl border border-[#00E5FF]/30 object-cover"
          />
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-[#F1F6FF]">
              My EV Assistant
            </h1>
            <p className="text-xs text-[#00E5FF]">EVO · Your Intelligent EV Companion</p>
          </div>
        </div>

        <p className="mt-5 text-sm leading-relaxed text-[#F1F6FF]/80">
          ระบบผู้ช่วยอัจฉริยะส่วนตัวสำหรับเจ้าของรถยนต์ไฟฟ้า
          เข้าสู่ระบบด้วยบัญชี Google ของเจ้าของรถเพื่อเข้าถึงประวัติการสนทนา ข้อมูลรถ
          และคู่มือรถส่วนตัวของคุณ
        </p>

        <div className="mt-4 flex items-center gap-2 text-xs text-[#F1F6FF]/65">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#22C55E]" />
          <span>ระบบส่วนตัว ตรวจสอบสิทธิ์เฉพาะเจ้าของที่อนุญาตเท่านั้น</span>
        </div>

        {missingConfig && (
          <div className="mt-5 rounded-2xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-4 text-xs leading-relaxed text-[#F1F6FF]/90">
            <div className="flex items-center gap-2 font-semibold text-[#F59E0B]">
              <Server className="h-4 w-4 shrink-0" />
              <span>พบการตั้งค่าเซิร์ฟเวอร์ที่ยังไม่สมบูรณ์</span>
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[#F1F6FF]/80">
              {!serverHealth.hasGeminiKey && (
                <li>ยังไม่ได้ตั้งค่า GEMINI_API_KEY ใน Server Environment</li>
              )}
              {!serverHealth.hasOwnerAllowlist && (
                <li>ยังไม่ได้ตั้งค่า OWNER_EMAIL หรือ OWNER_UID ใน Server Environment</li>
              )}
            </ul>
          </div>
        )}

        {(authErrorMessage || localError) && (
          <div className="mt-5 rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-3.5 text-xs text-[#F1F6FF]">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="leading-relaxed">{authErrorMessage || localError}</p>
                {unauthorizedDomain && currentHostname && (
                  <div className="space-y-2 rounded-xl border border-[#F1F6FF]/15 bg-[#020617]/80 p-2.5">
                    <p className="text-[11px] text-[#F1F6FF]/70">
                      คัดลอก Domain ด้านล่างไปเพิ่มที่ Firebase Console &gt; Authentication &gt; Settings &gt; Authorized domains:
                    </p>
                    <div className="flex items-center justify-between gap-2">
                      <code className="font-mono-tech min-w-0 flex-1 truncate rounded-lg bg-[#050B28] px-2.5 py-1.5 text-[11px] text-[#00E5FF]">
                        {currentHostname}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopyDomain}
                        className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-[#00E5FF]/40 bg-[#0B2474]/60 px-2.5 py-1 text-[11px] font-medium text-[#F1F6FF] hover:bg-[#0B2474]"
                      >
                        {copiedDomain ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                            <span>คัดลอกแล้ว</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5 text-[#00E5FF]" />
                            <span>Copy Domain</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={signingIn}
          className="mt-6 flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#00E5FF] px-5 py-3 text-sm font-semibold text-[#020617] transition-all hover:bg-[#00E5FF]/90 active:scale-[0.99] disabled:opacity-60"
        >
          <LogIn className="h-4 w-4" />
          <span>{signingIn ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบด้วย Google'}</span>
        </button>
      </div>
    </div>
  );
};
