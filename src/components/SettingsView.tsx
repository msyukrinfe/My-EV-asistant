import React, { useState } from 'react';
import {
  BookOpen,
  Download,
  LogOut,
  Smartphone,
  Trash2,
  UserCheck,
  Volume2,
  Sparkles,
  Server,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { ConfirmDialog } from './ConfirmDialog';
import type {
  LiveQuotaSnapshot,
  ServerHealth,
  UsageSnapshot,
  UserPreferences,
} from '../types';

interface SettingsViewProps {
  userEmail: string;
  userDisplayName: string;
  serverHealth: ServerHealth | null;
  usage: UsageSnapshot | null;
  liveUsage?: LiveQuotaSnapshot | null;
  isOnline: boolean;
  preferences: Omit<UserPreferences, 'ownerId'>;
  availableVoices: SpeechSynthesisVoice[];
  supportsVoiceOutput: boolean;
  onUpdatePreferences: (
    next: Omit<UserPreferences, 'ownerId'>
  ) => Promise<void>;
  onSignOut: () => Promise<void>;
  onExportHistory: (format: 'json' | 'txt') => Promise<void>;
  onClearAllHistory: () => Promise<void>;
  onNavigateKnowledgeBase: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  userEmail,
  userDisplayName,
  serverHealth,
  usage,
  liveUsage,
  isOnline,
  preferences,
  availableVoices,
  supportsVoiceOutput,
  onUpdatePreferences,
  onSignOut,
  onExportHistory,
  onClearAllHistory,
  onNavigateKnowledgeBase,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const handleClearConfirm = async () => {
    setClearing(true);
    try {
      await onClearAllHistory();
      setConfirmClearOpen(false);
    } finally {
      setClearing(false);
    }
  };

  const thaiVoices = availableVoices.filter((v) =>
    v.lang.toLowerCase().startsWith('th')
  );
  const voiceList = thaiVoices.length > 0 ? thaiVoices : availableVoices;

  const isServerConfigured = Boolean(
    serverHealth?.hasGeminiKey && serverHealth?.hasOwnerAllowlist
  );

  return (
    <div className="h-full overflow-y-auto px-4 py-5 pb-24 lg:pb-8">
      <div className="mx-auto max-w-4xl space-y-5">
        <div>
          <h1 className="font-display text-xl font-bold text-[#F1F6FF] sm:text-2xl">
            ตั้งค่าระบบ (Settings)
          </h1>
          <p className="mt-1 text-xs text-[#F1F6FF]/65 sm:text-sm">
            จัดการบัญชี เสียงผู้ช่วย EVO การแสดงผล ข้อมูลส่วนตัว และการติดตั้งแอปบนมือถือ
          </p>
        </div>

        {/* Account */}
        <SettingsSection icon={<UserCheck className="h-5 w-5 text-[#00E5FF]" />} title="บัญชีเจ้าของระบบ (Account)">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-[#F1F6FF]">
                {userDisplayName || 'เจ้าของรถ'}
              </p>
              <p className="text-xs text-[#F1F6FF]/70">{userEmail}</p>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#EF4444]/35 px-4 py-2 text-xs font-semibold text-[#EF4444] hover:bg-[#EF4444]/10"
            >
              <LogOut className="h-4 w-4" />
              <span>ออกจากระบบ</span>
            </button>
          </div>
        </SettingsSection>

        {/* AI Settings */}
        <SettingsSection icon={<Server className="h-5 w-5 text-[#00E5FF]" />} title="การเชื่อมต่อ AI และโควตาภายในแอป">
          <div className="space-y-3 text-xs sm:text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#F1F6FF]/70">โมเดล Gemini ที่เซิร์ฟเวอร์กำหนด</span>
              <span className="font-mono-tech font-medium text-[#00E5FF]">
                {serverHealth?.configuredModel || 'ยังตรวจสอบไม่ได้'}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#F1F6FF]/70">คำขอ AI ที่แอปบันทึกไว้วันนี้</span>
              <span className="font-mono-tech font-medium text-[#F1F6FF]">
                {usage
                  ? `${usage.dailyUsed} / ${usage.dailyLimit} ครั้ง (จำกัด ${usage.minuteLimit} ครั้ง/นาที)`
                  : 'ยังไม่มีข้อมูล'}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#F1F6FF]/70">โหมด EVO Live Voice (Real-time)</span>
              <span className="font-mono-tech font-medium text-[#00E5FF]">
                {serverHealth?.liveModel || 'gemini-live-duplex-1'}
                {liveUsage
                  ? ` · ใช้แล้ว ${liveUsage.dailyUsed}/${liveUsage.dailyLimit} เซสชัน (${Math.round(liveUsage.maxSessionSeconds / 60)} นาที/ครั้ง)`
                  : ''}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#F1F6FF]/70">สถานะการเชื่อมต่อจริง</span>
              <span
                className={`inline-flex items-center gap-1.5 font-medium ${
                  !isOnline
                    ? 'text-[#F59E0B]'
                    : isServerConfigured
                    ? 'text-[#22C55E]'
                    : 'text-[#F59E0B]'
                }`}
              >
                {!isOnline ? (
                  <>
                    <AlertTriangle className="h-4 w-4" />
                    <span>ออฟไลน์</span>
                  </>
                ) : isServerConfigured ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>พร้อมเชื่อมต่อ Gemini API</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-4 w-4" />
                    <span>รอการตั้งค่า Environment Variables</span>
                  </>
                )}
              </span>
            </div>

            {serverHealth && !isServerConfigured && (
              <div className="rounded-xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-3 text-xs text-[#F1F6FF]/85">
                <p className="font-semibold text-[#F59E0B]">สิ่งที่ต้องตั้งค่าใน Environment Variables ของเซิร์ฟเวอร์:</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  {!serverHealth.hasGeminiKey && <li>GEMINI_API_KEY (สร้างคีย์ Free Tier จาก Google AI Studio)</li>}
                  {!serverHealth.hasOwnerAllowlist && <li>OWNER_EMAIL หรือ OWNER_UID (เพื่ออนุญาตเฉพาะเจ้าของระบบ)</li>}
                </ul>
              </div>
            )}

            <p className="text-[11px] leading-relaxed text-[#F1F6FF]/55">
              หมายเหตุ: ตัวเลขการใช้งานข้างต้นเป็นข้อจำกัดที่แอปกำหนดเพื่อช่วยประหยัด Free Tier ไม่ใช่โควตาคงเหลือจริงจาก Google AI Studio
            </p>
          </div>
        </SettingsSection>

        {/* Voice Settings */}
        <SettingsSection icon={<Volume2 className="h-5 w-5 text-[#00E5FF]" />} title="การตั้งค่าเสียง (Voice Settings)">
          <div className="space-y-4 text-sm">
            <label className="flex cursor-pointer items-center justify-between gap-4">
              <div>
                <p className="font-medium text-[#F1F6FF]">อ่านคำตอบ EVO อัตโนมัติ</p>
                <p className="text-xs text-[#F1F6FF]/60">
                  ใช้ SpeechSynthesis ของเบราว์เซอร์ (ไม่มีค่าใช้จ่าย)
                </p>
              </div>
              <input
                type="checkbox"
                checked={preferences.autoReadResponse}
                disabled={!supportsVoiceOutput}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...preferences,
                    autoReadResponse: e.target.checked,
                  })
                }
                className="h-5 w-5 accent-[#00E5FF]"
              />
            </label>

            <div>
              <div className="flex items-center justify-between text-xs text-[#F1F6FF]/80">
                <span>ความเร็วการพูด</span>
                <span className="font-mono-tech text-[#00E5FF]">
                  {preferences.speechRate.toFixed(1)}x
                </span>
              </div>
              <input
                type="range"
                min={0.7}
                max={1.5}
                step={0.1}
                disabled={!supportsVoiceOutput}
                value={preferences.speechRate}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...preferences,
                    speechRate: parseFloat(e.target.value),
                  })
                }
                className="mt-2 w-full accent-[#00E5FF]"
              />
            </div>

            {supportsVoiceOutput ? (
              <div>
                <label className="mb-1.5 block text-xs text-[#F1F6FF]/80">
                  เสียงที่อุปกรณ์รองรับ
                </label>
                <select
                  value={preferences.voiceName || ''}
                  onChange={(e) =>
                    onUpdatePreferences({
                      ...preferences,
                      voiceName: e.target.value,
                    })
                  }
                  className="min-h-[42px] w-full rounded-xl border border-[#00E5FF]/20 bg-[#020617] px-3 text-xs text-[#F1F6FF] sm:text-sm"
                >
                  <option value="">เสียงภาษาไทยเริ่มต้นของอุปกรณ์</option>
                  {voiceList.map((v) => (
                    <option key={`${v.name}-${v.lang}`} value={v.name}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <p className="text-xs text-[#F59E0B]">
                เบราว์เซอร์นี้ไม่รองรับการอ่านออกเสียง (SpeechSynthesis)
              </p>
            )}
          </div>
        </SettingsSection>

        {/* Appearance */}
        <SettingsSection icon={<Sparkles className="h-5 w-5 text-[#00E5FF]" />} title="การแสดงผลและแอนิเมชัน (Appearance)">
          <div className="space-y-3 text-sm">
            <label className="flex cursor-pointer items-center justify-between gap-4">
              <div>
                <p className="font-medium text-[#F1F6FF]">เปิดแอนิเมชันพื้นหลัง (Neural Grid)</p>
                <p className="text-xs text-[#F1F6FF]/60">ปิดได้เพื่อประหยัดแบตเตอรี่มือถือ</p>
              </div>
              <input
                type="checkbox"
                checked={preferences.backgroundAnimation}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...preferences,
                    backgroundAnimation: e.target.checked,
                  })
                }
                className="h-5 w-5 accent-[#00E5FF]"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-4">
              <div>
                <p className="font-medium text-[#F1F6FF]">เปิดแอนิเมชันตัวละคร EVO</p>
                <p className="text-xs text-[#F1F6FF]/60">แสดงแสงและวงแหวนประมวลผลตามสถานะจริง</p>
              </div>
              <input
                type="checkbox"
                checked={preferences.evoAnimation}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...preferences,
                    evoAnimation: e.target.checked,
                  })
                }
                className="h-5 w-5 accent-[#00E5FF]"
              />
            </label>
          </div>
        </SettingsSection>

        {/* Data Management */}
        <SettingsSection icon={<BookOpen className="h-5 w-5 text-[#00E5FF]" />} title="การจัดการข้อมูล (Data Management)">
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => onExportHistory('txt')}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#00E5FF]/30 px-4 py-2 text-xs font-medium text-[#F1F6FF] hover:border-[#00E5FF]"
            >
              <Download className="h-4 w-4 text-[#00E5FF]" />
              <span>ส่งออกประวัติ (.txt)</span>
            </button>
            <button
              type="button"
              onClick={() => onExportHistory('json')}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#00E5FF]/30 px-4 py-2 text-xs font-medium text-[#F1F6FF] hover:border-[#00E5FF]"
            >
              <Download className="h-4 w-4 text-[#00E5FF]" />
              <span>ส่งออกประวัติ (.json)</span>
            </button>
            <button
              type="button"
              onClick={onNavigateKnowledgeBase}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#F1F6FF]/15 px-4 py-2 text-xs font-medium text-[#F1F6FF] hover:border-[#00E5FF]/40"
            >
              <BookOpen className="h-4 w-4 text-[#00E5FF]" />
              <span>จัดการฐานความรู้</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#EF4444]/35 px-4 py-2 text-xs font-medium text-[#EF4444] hover:bg-[#EF4444]/10"
            >
              <Trash2 className="h-4 w-4" />
              <span>ล้างประวัติการสนทนาทั้งหมด</span>
            </button>
          </div>
        </SettingsSection>

        {/* PWA Installation */}
        <SettingsSection icon={<Smartphone className="h-5 w-5 text-[#00E5FF]" />} title="ติดตั้งแอปบนมือถือ (PWA)">
          <div className="space-y-3 text-xs leading-relaxed text-[#F1F6FF]/80 sm:text-sm">
            {isInstalled ? (
              <div className="flex items-center gap-2 text-[#22C55E]">
                <CheckCircle2 className="h-4 w-4" />
                <span>กำลังใช้งานในโหมดติดตั้งแอป (Standalone PWA) แล้ว</span>
              </div>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={install}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#00E5FF] px-5 py-2.5 text-sm font-semibold text-[#020617]"
              >
                <Smartphone className="h-4 w-4" />
                <span>ติดตั้งแอป My EV Assistant</span>
              </button>
            ) : isIOS ? (
              <div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide((v) => !v)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#00E5FF]/40 bg-[#0B2474]/40 px-4 py-2 text-sm font-medium text-[#00E5FF]"
                >
                  <Smartphone className="h-4 w-4" />
                  <span>วิธีติดตั้งแอปบน iPhone / iPad</span>
                </button>
                {showIOSGuide && (
                  <ol className="mt-3 list-decimal space-y-1.5 rounded-xl border border-[#00E5FF]/20 bg-[#020617]/80 p-3.5 pl-7 text-xs text-[#F1F6FF]/85">
                    <li>เปิดเว็บนี้ผ่านเบราว์เซอร์ <strong>Safari</strong></li>
                    <li>แตะปุ่ม <strong>แชร์ (Share)</strong> ที่แถบเมนูด้านล่าง</li>
                    <li>เลื่อนลงแล้วเลือก <strong>เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)</strong></li>
                    <li>แตะ <strong>เพิ่ม (Add)</strong> เพื่อใช้งานเหมือนแอปจริง</li>
                  </ol>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#F1F6FF]/70">
                บน Android (Chrome / Edge) สามารถกดเมนูเบราว์เซอร์มุมขวาบน แล้วเลือก &ldquo;ติดตั้งแอป (Install app)&rdquo; หรือ &ldquo;เพิ่มลงในหน้าจอหลัก&rdquo; ได้ทันที
              </p>
            )}
            <p className="font-mono-tech text-xs text-[#F1F6FF]/55">
              เวอร์ชันแอป: 1.1.0
            </p>
          </div>
        </SettingsSection>

        {/* About & Privacy */}
        <SettingsSection icon={<ShieldAlert className="h-5 w-5 text-[#00E5FF]" />} title="เกี่ยวกับแอปและความเป็นส่วนตัว (About)">
          <div className="space-y-2 text-xs leading-relaxed text-[#F1F6FF]/75">
            <p className="font-semibold text-[#F1F6FF]">
              My EV Assistant · EVO Intelligent Companion (Version 1.0)
            </p>
            <p>
              ข้อจำกัดของ AI: EVO เป็นผู้ช่วยเพื่อให้ข้อมูลและคำแนะนำเบื้องต้นเท่านั้น
              ไม่ใช่ตัวแทนศูนย์บริการหรือช่างผู้เชี่ยวชาญ ไม่สามารถอ่านค่าสถานะรถแบบ Real-time
              หากพบไฟเตือนร้ายแรง ระบบเบรก ระบบบังคับเลี้ยว หรือความผิดปกติของแบตเตอรี่แรงดันสูง
              กรุณาจอดรถในที่ปลอดภัยและติดต่อศูนย์บริการทันที
            </p>
            <p>
              ความเป็นส่วนตัว &amp; Free Tier: ข้อความคำถาม รูปภาพประกอบที่บีบอัดแล้ว และข้อความอ้างอิงจากคู่มือที่จำเป็นจะถูกส่งไปยัง Gemini API (Free Tier) ผ่านเซิร์ฟเวอร์ที่ปลอดภัย เพื่อสร้างคำตอบ ระบบไม่บันทึกไฟล์รูปภาพถาวรลงฐานข้อมูล และไม่ส่งข้อมูลส่วนบุคคล เช่น เบอร์โทรศัพท์ ไปยัง AI
            </p>
          </div>
        </SettingsSection>

        <ConfirmDialog
          open={confirmClearOpen}
          title="ยืนยันการล้างประวัติการสนทนาทั้งหมด"
          description="ประวัติการสนทนาและข้อความทั้งหมดจะถูกลบออกจาก Cloud Firestore อย่างถาวร คุณแน่ใจหรือไม่?"
          confirmLabel="ล้างประวัติทั้งหมด"
          danger
          busy={clearing}
          onConfirm={handleClearConfirm}
          onCancel={() => setConfirmClearOpen(false)}
        />
      </div>
    </div>
  );
};

const SettingsSection: React.FC<{
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}> = ({ icon, title, children }) => (
  <section className="rounded-2xl border border-[#00E5FF]/20 bg-[#050B28]/80 p-5">
    <div className="mb-4 flex items-center gap-2.5 border-b border-[#F1F6FF]/10 pb-3">
      {icon}
      <h2 className="text-sm font-semibold text-[#F1F6FF] sm:text-base">{title}</h2>
    </div>
    {children}
  </section>
);
