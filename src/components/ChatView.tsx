import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Camera,
  Copy,
  History,
  ImagePlus,
  Mic,
  MicOff,
  Plus,
  RotateCcw,
  Send,
  Square,
  Volume2,
  X,
  BookOpen,
  AlertTriangle,
} from 'lucide-react';
import { EvoAvatarPanel } from './EvoAvatarPanel';
import { validateAndCompressImage, type CompressedImageResult } from '../lib/imageCompressor';
import type {
  ChatMessage,
  EvoState,
  ManualCitation,
  ServerHealth,
  UsageSnapshot,
  VehicleProfile,
} from '../types';

interface ChatViewProps {
  messages: ChatMessage[];
  loadingMessages: boolean;
  evoState: EvoState;
  evoAnimationEnabled: boolean;
  isOnline: boolean;
  isSpeakingAudio: boolean;
  speakingMessageId: string | null;
  isListening: boolean;
  supportsVoiceInput: boolean;
  supportsVoiceOutput: boolean;
  activeVehicle: VehicleProfile | null;
  serverHealth: ServerHealth | null;
  usage: UsageSnapshot | null;
  lastError: { message: string; retryable: boolean } | null;
  draftText: string;
  onDraftTextChange: (val: string) => void;
  onSendMessage: (text: string, image?: CompressedImageResult | null) => Promise<void>;
  onRetryLast: () => void;
  onNewChat: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  onStartVoice: () => void;
  onStopVoice: () => void;
  onSpeakMessage: (text: string, messageId: string) => void;
  onStopSpeaking: () => void;
  onCopyMessage: (text: string) => void;
  onNotifyError: (msg: string) => void;
  onOpenLiveVoice: () => void;
}

const QUICK_ACTIONS = [
  {
    label: 'สัญลักษณ์ไฟแจ้งเตือน',
    prompt: 'ช่วยอธิบายความหมายของสัญลักษณ์ไฟแจ้งเตือนบนหน้าปัดรถ EV ที่พบบ่อยและวิธีรับมือเบื้องต้น',
  },
  {
    label: 'วิธีชาร์จแบตเตอรี่',
    prompt: 'ช่วยแนะนำวิธีชาร์จแบตเตอรี่รถ EV ทั้ง AC และ DC อย่างถูกต้องและปลอดภัยสำหรับมือใหม่',
  },
  {
    label: 'การตั้งค่ารถยนต์',
    prompt: 'การตั้งค่าพื้นฐานสำคัญที่เจ้าของรถ EV มือใหม่ควรตรวจสอบและปรับให้เหมาะสมมีอะไรบ้าง',
  },
  {
    label: 'การแก้ปัญหาเบื้องต้น',
    prompt: 'หากรถ EV ชาร์จไม่เข้า หรือหน้าจอมัลติมีเดียค้าง ควรตรวจสอบเบื้องต้นอย่างไรอย่างปลอดภัย',
  },
  {
    label: 'การดูแลรักษารถ',
    prompt: 'ช่วยสรุปแนวทางการดูแลรักษารถยนต์ไฟฟ้าและแบตเตอรี่เพื่อยืดอายุการใช้งาน',
  },
];

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  loadingMessages,
  evoState,
  evoAnimationEnabled,
  isOnline,
  isSpeakingAudio,
  speakingMessageId,
  isListening,
  supportsVoiceInput,
  supportsVoiceOutput,
  activeVehicle,
  serverHealth,
  usage,
  lastError,
  draftText,
  onDraftTextChange,
  onSendMessage,
  onRetryLast,
  onNewChat,
  onOpenHistory,
  onOpenSettings,
  onStartVoice,
  onStopVoice,
  onSpeakMessage,
  onStopSpeaking,
  onCopyMessage,
  onNotifyError,
  onOpenLiveVoice,
}) => {
  const [attachedImage, setAttachedImage] = useState<CompressedImageResult | null>(null);
  const [compressingImage, setCompressingImage] = useState(false);
  const [compactEvo, setCompactEvo] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const isBusy = evoState === 'thinking';
  const serverUnready = Boolean(
    serverHealth && (!serverHealth.hasGeminiKey || !serverHealth.hasOwnerAllowlist)
  );

  useEffect(() => {
    bottomAnchorRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isBusy]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    setCompactEvo(el.scrollTop > 48);
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCompressingImage(true);
    try {
      const compressed = await validateAndCompressImage(file);
      setAttachedImage(compressed);
    } catch (err) {
      onNotifyError(
        err instanceof Error ? err.message : 'ไม่สามารถเตรียมรูปภาพได้'
      );
    } finally {
      setCompressingImage(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = draftText.trim();
    if ((!trimmed && !attachedImage) || isBusy || !isOnline || serverUnready) {
      return;
    }

    const imageToSend = attachedImage;
    setAttachedImage(null);
    await onSendMessage(trimmed, imageToSend);
  };

  const handleQuickAction = async (prompt: string) => {
    if (isBusy || !isOnline || serverUnready) return;
    await onSendMessage(prompt, null);
  };

  const vehicleLabel = activeVehicle
    ? `${activeVehicle.nickname ? `${activeVehicle.nickname} (` : ''}${activeVehicle.brand} ${activeVehicle.model}${activeVehicle.variant ? ` ${activeVehicle.variant}` : ''}${activeVehicle.nickname ? ')' : ''}`
    : undefined;

  const connectionLabel = !isOnline
    ? 'ออฟไลน์'
    : serverUnready
    ? 'รอการตั้งค่าเซิร์ฟเวอร์'
    : 'เชื่อมต่อพร้อมใช้งาน';

  const connectionColor = !isOnline
    ? 'text-[#F59E0B]'
    : serverUnready
    ? 'text-[#F59E0B]'
    : 'text-[#22C55E]';

  const offlineStatusText = !isOnline
    ? 'ออฟไลน์ — AI ต้องใช้อินเทอร์เน็ต'
    : serverUnready
    ? 'กรุณาตั้งค่า GEMINI_API_KEY และ OWNER_EMAIL บนเซิร์ฟเวอร์'
    : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Top Header */}
      <header className="pt-safe shrink-0 border-b border-[#00E5FF]/15 bg-[#050B28]/90 px-4 py-2.5 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/icon-192.png"
              alt="My EV Assistant"
              referrerPolicy="no-referrer"
              className="h-9 w-9 shrink-0 rounded-xl border border-[#00E5FF]/25 object-cover"
            />
            <div className="min-w-0">
              <h1 className="font-display truncate text-sm font-semibold text-[#F1F6FF] sm:text-base">
                My EV Assistant
              </h1>
              <p className={`truncate text-[11px] font-medium ${connectionColor}`}>
                {connectionLabel}
                {usage ? ` · ใช้แล้ววันนี้ ${usage.dailyUsed}/${usage.dailyLimit} ครั้ง` : ''}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onNewChat}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#00E5FF]/30 bg-[#0B2474]/40 px-3 py-1.5 text-xs font-medium text-[#F1F6FF] transition-colors hover:bg-[#0B2474]/70"
            >
              <Plus className="h-4 w-4 text-[#00E5FF]" />
              <span>แชทใหม่</span>
            </button>
            <button
              type="button"
              onClick={onOpenHistory}
              aria-label="เปิดประวัติการสนทนา"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[#F1F6FF]/15 bg-[#020617]/60 px-2.5 text-xs font-medium text-[#F1F6FF]/85 transition-colors hover:border-[#00E5FF]/40 hover:text-[#F1F6FF]"
            >
              <History className="h-4 w-4" />
              <span className="ml-1.5 hidden sm:inline">ประวัติ</span>
            </button>
          </div>
        </div>
      </header>

      {/* Persistent EVO Avatar Panel (Visible at all times above messages) */}
      <EvoAvatarPanel
        state={!isOnline || serverUnready ? 'offline' : evoState}
        compact={compactEvo}
        evoAnimationEnabled={evoAnimationEnabled}
        isSpeakingAudio={isSpeakingAudio}
        vehicleLabel={vehicleLabel}
        offlineMessage={offlineStatusText}
        onOpenLiveVoice={onOpenLiveVoice}
        liveDisabled={isBusy || serverUnready}
      />

      {/* Setup Warning Banner if Environment Incomplete */}
      {serverUnready && (
        <div className="mx-auto mt-3 w-full max-w-4xl px-4">
          <div className="flex flex-col gap-2 rounded-2xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3.5 text-xs text-[#F1F6FF] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
              <span>
                ระบบ AI ยังไม่พร้อมใช้งานจนกว่าจะตั้งค่า GEMINI_API_KEY และ OWNER_EMAIL / OWNER_UID ใน Environment Variables
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenSettings}
              className="min-h-[36px] shrink-0 rounded-xl bg-[#F59E0B] px-3 py-1.5 font-semibold text-[#020617]"
            >
              ดูวิธีตั้งค่า
            </button>
          </div>
        </div>
      )}

      {/* Scrollable Chat Messages Area */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
      >
        <div className="mx-auto flex max-w-4xl flex-col gap-4">
          {loadingMessages ? (
            <div className="py-10 text-center text-sm text-[#F1F6FF]/60">
              กำลังโหลดบทสนทนา...
            </div>
          ) : messages.length === 0 ? (
            <div className="space-y-5 py-2">
              {/* Default Greeting */}
              <div className="max-w-2xl rounded-2xl border border-[#00E5FF]/25 bg-[#050B28]/85 p-4 sm:p-5">
                <p className="text-xs font-medium text-[#00E5FF]">EVO</p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#F1F6FF] sm:text-base">
                  สวัสดีครับ ผม EVO ผู้ช่วยประจำรถของคุณ
                  <br />
                  วันนี้มีอะไรให้ผมช่วยไหมครับ?
                </p>
              </div>

              {/* Quick Actions (Real queries sent to Gemini API) */}
              <div>
                <p className="mb-2.5 text-xs font-medium text-[#F1F6FF]/65">
                  หัวข้อแนะนำสำหรับเจ้าของรถ EV
                </p>
                <div className="flex flex-wrap gap-2">
                  {QUICK_ACTIONS.map((qa) => (
                    <button
                      key={qa.label}
                      type="button"
                      disabled={isBusy || !isOnline || serverUnready}
                      onClick={() => handleQuickAction(qa.prompt)}
                      className="min-h-[40px] rounded-xl border border-[#00E5FF]/25 bg-[#0B2474]/35 px-3.5 py-2 text-left text-xs font-medium text-[#F1F6FF] transition-colors hover:border-[#00E5FF]/60 hover:bg-[#0B2474]/60 disabled:opacity-45 sm:text-sm"
                    >
                      {qa.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isThisSpeaking = speakingMessageId === msg.id && isSpeakingAudio;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-4 py-3 sm:max-w-[82%] ${
                      isUser
                        ? 'border border-[#00E5FF]/35 bg-[#0B2474]/70 text-[#F1F6FF]'
                        : 'border border-[#F1F6FF]/12 bg-[#050B28]/90 text-[#F1F6FF]'
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-3 text-[11px] text-[#F1F6FF]/55">
                      <span className={isUser ? 'text-[#00E5FF]' : 'text-[#00E5FF]'}>
                        {isUser ? 'คุณ' : 'EVO'}
                      </span>
                      {msg.hasImage && (
                        <span className="text-[#F1F6FF]/65">แนบรูปภาพประกอบ</span>
                      )}
                    </div>

                    {isUser ? (
                      <p className="whitespace-pre-wrap text-sm leading-relaxed">
                        {msg.content}
                      </p>
                    ) : (
                      <div className="evo-markdown text-sm">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {msg.content}
                        </ReactMarkdown>
                      </div>
                    )}

                    {/* Verified Manual Citations */}
                    {!isUser && msg.sources && msg.sources.length > 0 && (
                      <div className="mt-3 border-t border-[#00E5FF]/15 pt-2.5">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-[#00E5FF]">
                          <BookOpen className="h-3.5 w-3.5" />
                          <span>แหล่งอ้างอิงจากคู่มือที่ค้นคืนได้จริง</span>
                        </div>
                        <ul className="mt-1.5 space-y-1 text-xs text-[#F1F6FF]/75">
                          {msg.sources.map((src: ManualCitation, idx: number) => (
                            <li key={`${src.documentName}-${src.pageNumber}-${idx}`}>
                              {src.documentName}
                              {src.sectionTitle ? ` · ${src.sectionTitle}` : ''} · หน้า{' '}
                              <span className="font-mono-tech">{src.pageNumber}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Action Buttons on EVO Response */}
                    {!isUser && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#F1F6FF]/10 pt-2">
                        <button
                          type="button"
                          onClick={() => onCopyMessage(msg.content)}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#F1F6FF]/15 px-2.5 py-1 text-xs text-[#F1F6FF]/80 transition-colors hover:border-[#00E5FF]/40 hover:text-[#F1F6FF]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>คัดลอก</span>
                        </button>

                        {supportsVoiceOutput && (
                          isThisSpeaking ? (
                            <button
                              type="button"
                              onClick={onStopSpeaking}
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/15 px-2.5 py-1 text-xs font-medium text-[#22C55E]"
                            >
                              <Square className="h-3.5 w-3.5" />
                              <span>หยุดอ่านออกเสียง</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSpeakMessage(msg.content, msg.id)}
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#F1F6FF]/15 px-2.5 py-1 text-xs text-[#F1F6FF]/80 transition-colors hover:border-[#00E5FF]/40 hover:text-[#F1F6FF]"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                              <span>อ่านออกเสียง</span>
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {/* Error / Rate-Limit Banner */}
          {lastError && (
            <div className="flex flex-col gap-2.5 rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-3.5 text-xs text-[#F1F6FF] sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
                <p className="leading-relaxed">{lastError.message}</p>
              </div>
              {lastError.retryable && isOnline && !serverUnready && (
                <button
                  type="button"
                  onClick={onRetryLast}
                  className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#00E5FF] px-3.5 py-1.5 font-semibold text-[#020617]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>ลองใหม่</span>
                </button>
              )}
            </div>
          )}

          <div ref={bottomAnchorRef} />
        </div>
      </div>

      {/* Input Composer (Keyboard-friendly, docked above bottom nav on mobile) */}
      <div className="shrink-0 border-t border-[#00E5FF]/15 bg-[#050B28]/95 px-3 py-2.5 backdrop-blur-md sm:px-4 sm:py-3">
        <div className="mx-auto max-w-4xl">
          {/* Attached Image Preview */}
          {attachedImage && (
            <div className="mb-2.5 flex items-center gap-3 rounded-xl border border-[#00E5FF]/30 bg-[#020617]/80 p-2">
              <img
                src={attachedImage.previewDataUrl}
                alt="ตัวอย่างรูปภาพที่แนบ"
                className="h-14 w-14 rounded-lg object-cover"
              />
              <div className="min-w-0 flex-1 text-xs">
                <p className="font-medium text-[#F1F6FF]">
                  พร้อมส่งวิเคราะห์ภาพด้วย AI
                </p>
                <p className="font-mono-tech mt-0.5 text-[#F1F6FF]/60">
                  {Math.round(attachedImage.byteSize / 1024)} KB · {attachedImage.mimeType}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAttachedImage(null)}
                aria-label="ลบรูปภาพที่แนบ"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#EF4444] hover:bg-[#EF4444]/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {isListening && (
            <p className="mb-1.5 text-[11px] text-[#00E5FF]">
              กำลังฟังเสียงภาษาไทย... ข้อความจะแสดงให้ตรวจสอบก่อนส่ง (ใช้บริการประมวลผลเสียงออนไลน์ของเบราว์เซอร์)
            </p>
          )}

          {!isOnline && (
            <p className="mb-1.5 text-[11px] text-[#F59E0B]">
              ขณะนี้คุณกำลังออฟไลน์ — สามารถดูประวัติที่โหลดไว้ได้ แต่การถาม EVO จำเป็นต้องเชื่อมต่ออินเทอร์เน็ต
            </p>
          )}

          <form onSubmit={handleSubmit} className="flex items-end gap-2">
            {/* Hidden file inputs for Image Gallery & Mobile Camera */}
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleImagePick}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              onChange={handleImagePick}
              className="hidden"
            />

            {/* Attach Image Button */}
            <button
              type="button"
              disabled={isBusy || compressingImage}
              onClick={() => galleryInputRef.current?.click()}
              aria-label="แนบรูปภาพ"
              title="แนบรูปภาพ (JPEG, PNG, WebP)"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#F1F6FF]/15 bg-[#020617]/70 text-[#F1F6FF]/85 transition-colors hover:border-[#00E5FF]/50 hover:text-[#00E5FF] disabled:opacity-45"
            >
              <ImagePlus className="h-5 w-5" />
            </button>

            {/* Camera Capture Button */}
            <button
              type="button"
              disabled={isBusy || compressingImage}
              onClick={() => cameraInputRef.current?.click()}
              aria-label="ถ่ายภาพด้วยกล้อง"
              title="ถ่ายภาพไฟแจ้งเตือน / หน้าปัดรถ"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#F1F6FF]/15 bg-[#020617]/70 text-[#F1F6FF]/85 transition-colors hover:border-[#00E5FF]/50 hover:text-[#00E5FF] disabled:opacity-45"
            >
              <Camera className="h-5 w-5" />
            </button>

            {/* Textarea */}
            <div className="min-w-0 flex-1">
              <textarea
                rows={1}
                value={draftText}
                onChange={(e) => onDraftTextChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSubmit();
                  }
                }}
                placeholder={
                  compressingImage
                    ? 'กำลังปรับขนาดรูปภาพ...'
                    : 'ถาม EVO เกี่ยวกับรถ EV การชาร์จ หรือไฟเตือน...'
                }
                className="max-h-32 min-h-[44px] w-full resize-none rounded-xl border border-[#00E5FF]/25 bg-[#020617]/85 px-3.5 py-2.5 text-sm text-[#F1F6FF] placeholder:text-[#F1F6FF]/40 focus:border-[#00E5FF] focus:outline-none"
              />
            </div>

            {/* Microphone Voice Input Button */}
            {supportsVoiceInput && (
              <button
                type="button"
                disabled={isBusy}
                onClick={isListening ? onStopVoice : onStartVoice}
                aria-label={isListening ? 'หยุดรับเสียง' : 'พูดคำถามด้วยเสียง'}
                title={isListening ? 'หยุดรับเสียง' : 'พูดคำถาม (ภาษาไทย)'}
                className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border transition-colors ${
                  isListening
                    ? 'border-[#00E5FF] bg-[#00E5FF]/20 text-[#00E5FF]'
                    : 'border-[#F1F6FF]/15 bg-[#020617]/70 text-[#F1F6FF]/85 hover:border-[#00E5FF]/50 hover:text-[#00E5FF]'
                } disabled:opacity-45`}
              >
                {isListening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </button>
            )}

            {/* Send Button */}
            <button
              type="submit"
              disabled={
                isBusy ||
                compressingImage ||
                !isOnline ||
                serverUnready ||
                (!draftText.trim() && !attachedImage)
              }
              aria-label="ส่งข้อความ"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-[#00E5FF] text-[#020617] transition-all hover:bg-[#00E5FF]/90 active:scale-95 disabled:opacity-40"
            >
              <Send className="h-5 w-5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
