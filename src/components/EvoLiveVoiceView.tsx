import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type {
  EvoLiveState,
  LiveQuotaSnapshot,
  LiveTranscriptTurn,
  LiveTransportMode,
  ManualCitation,
  VehicleProfile,
} from '../types';

interface EvoLiveVoiceViewProps {
  liveState: EvoLiveState;
  transportMode: LiveTransportMode;
  isMuted: boolean;
  elapsedSeconds: number;
  maxSessionSeconds: number;
  errorMessage: string | null;
  errorCode: string | null;
  quotaBlocked: boolean;
  liveUsage: LiveQuotaSnapshot | null;
  liveModel: string;
  transcripts: LiveTranscriptTurn[];
  activeCitations: ManualCitation[];
  micLevel: number;
  speakerLevel: number;
  isToolSearching: boolean;
  isSupportedBrowser: boolean;
  isOnline: boolean;
  evoAnimationEnabled: boolean;
  activeVehicle: VehicleProfile | null;
  onStartSession: () => Promise<void>;
  onToggleMute: () => void;
  onEndSession: () => Promise<void>;
  onResetStaleSession: () => Promise<void>;
  onExitToClassicMode: () => void;
}

const STATE_META: Record<
  EvoLiveState,
  {
    title: string;
    subtitle: string;
    accentHex: string;
    textClass: string;
    borderClass: string;
  }
> = {
  connecting: {
    title: 'กำลังเชื่อมต่อเซสชันเสียง...',
    subtitle: 'กำลังเตรียมช่องทางเสียง Full-duplex และยืนยันสิทธิ์ปลอดภัย',
    accentHex: '#00E5FF',
    textClass: 'text-[#00E5FF]',
    borderClass: 'border-[#00E5FF]/60',
  },
  listening: {
    title: 'กำลังฟังคุณ...',
    subtitle: 'พูดถามได้เลยทันที ไม่ต้องกดส่ง หรือพูดแทรกได้ตลอดเวลา',
    accentHex: '#00E5FF',
    textClass: 'text-[#00E5FF]',
    borderClass: 'border-[#00E5FF]/75',
  },
  thinking: {
    title: 'EVO กำลังประมวลผล...',
    subtitle: 'กำลังวิเคราะห์คำถามและตรวจสอบข้อมูลจากคู่มือรถ',
    accentHex: '#00E5FF',
    textClass: 'text-[#00E5FF]',
    borderClass: 'border-[#00E5FF]/85',
  },
  speaking: {
    title: 'EVO กำลังตอบกลับ',
    subtitle: 'คุณสามารถพูดแทรกเพื่อเปลี่ยนคำถามได้ทันที',
    accentHex: '#22C55E',
    textClass: 'text-[#22C55E]',
    borderClass: 'border-[#22C55E]/75',
  },
  muted: {
    title: 'ปิดไมโครโฟนชั่วคราว',
    subtitle: 'ระบบไม่ส่งเสียงจากไมโครโฟนไปยัง AI จนกว่าจะเปิดไมค์อีกครั้ง',
    accentHex: '#F59E0B',
    textClass: 'text-[#F59E0B]',
    borderClass: 'border-[#F59E0B]/60',
  },
  disconnected: {
    title: 'EVO Live Voice พร้อมสนทนา',
    subtitle: 'แตะเริ่มสนทนาด้วยเสียงเพียงครั้งเดียว เพื่อคุยโต้ตอบแบบต่อเนื่อง',
    accentHex: '#94A3B8',
    textClass: 'text-[#F1F6FF]/85',
    borderClass: 'border-[#00E5FF]/30',
  },
  error: {
    title: 'ไม่สามารถเชื่อมต่อ Live Voice ได้',
    subtitle: 'สามารถลองใหม่หรือสลับกลับไปใช้โหมดแชท/เสียงเดิมได้ทันที',
    accentHex: '#EF4444',
    textClass: 'text-[#EF4444]',
    borderClass: 'border-[#EF4444]/65',
  },
};

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = String(Math.floor(safe / 60)).padStart(2, '0');
  const s = String(safe % 60).padStart(2, '0');
  return `${m}:${s}`;
}

const EvoLivePortraitSvg: React.FC<{ state: EvoLiveState; accentHex: string }> = ({
  state,
  accentHex,
}) => {
  const isInactive = state === 'disconnected' || state === 'error';
  const coreOpacity = isInactive ? 0.45 : 0.95;

  return (
    <svg
      viewBox="0 0 240 240"
      className="h-full w-full select-none"
      role="img"
      aria-label="EVO ผู้ช่วยประจำรถไฟฟ้า"
    >
      <defs>
        <radialGradient id="live-evo-glow" cx="50%" cy="44%" r="55%">
          <stop offset="0%" stopColor={accentHex} stopOpacity={isInactive ? '0.12' : '0.32'} />
          <stop offset="68%" stopColor="#0B2474" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#020617" stopOpacity="0.98" />
        </radialGradient>
        <linearGradient id="live-evo-chassis" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#1E293B" />
          <stop offset="50%" stopColor="#0F172A" />
          <stop offset="100%" stopColor="#050B28" />
        </linearGradient>
      </defs>

      <rect width="240" height="240" rx="120" fill="url(#live-evo-glow)" />

      {/* Shoulders & Armor */}
      <path
        d="M36 228 C44 176, 74 162, 120 162 C166 162, 196 176, 204 228 Z"
        fill="url(#live-evo-chassis)"
        stroke={accentHex}
        strokeOpacity="0.5"
        strokeWidth="2"
      />

      {/* Chest Neural Core */}
      <g opacity={coreOpacity}>
        <polygon
          points="120,174 136,190 120,206 104,190"
          fill={accentHex}
          fillOpacity="0.22"
          stroke={accentHex}
          strokeWidth="2"
        />
        <circle cx="120" cy="190" r="6" fill={accentHex} />
      </g>

      {/* Head Silhouette */}
      <path
        d="M72 96 C72 56, 92 40, 120 40 C148 40, 168 56, 168 96 L160 138 C156 154, 140 164, 120 164 C100 164, 84 154, 80 138 Z"
        fill="url(#live-evo-chassis)"
        stroke="#94A3B8"
        strokeOpacity="0.45"
        strokeWidth="2"
      />

      {/* Side Automotive Fin Ears */}
      <path
        d="M68 84 L54 100 L62 128 L74 124 Z"
        fill="#0B2474"
        stroke={accentHex}
        strokeOpacity="0.65"
        strokeWidth="1.6"
      />
      <path
        d="M172 84 L186 100 L178 128 L166 124 Z"
        fill="#0B2474"
        stroke={accentHex}
        strokeOpacity="0.65"
        strokeWidth="1.6"
      />

      {/* Forehead Crest */}
      <path
        d="M104 48 L120 64 L136 48"
        fill="none"
        stroke={accentHex}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeOpacity={coreOpacity}
      />

      {/* Visor Mask */}
      <path
        d="M82 94 C82 84, 96 80, 120 80 C144 80, 158 84, 158 94 L154 120 C152 128, 138 132, 120 132 C102 132, 88 128, 86 120 Z"
        fill="#020617"
        stroke={accentHex}
        strokeOpacity="0.55"
        strokeWidth="1.6"
      />

      {/* Optical Eyes */}
      <rect
        x="92"
        y="98"
        width="20"
        height="10"
        rx="5"
        fill={accentHex}
        opacity={coreOpacity}
      />
      <rect
        x="128"
        y="98"
        width="20"
        height="10"
        rx="5"
        fill={accentHex}
        opacity={coreOpacity}
      />

      {/* Friendly Voice Arc */}
      <path
        d={state === 'speaking' ? 'M102 143 Q120 154 138 143' : 'M106 144 Q120 150 134 144'}
        fill="none"
        stroke={accentHex}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeOpacity={coreOpacity}
      />
    </svg>
  );
};

export const EvoLiveVoiceView: React.FC<EvoLiveVoiceViewProps> = ({
  liveState,
  transportMode,
  isMuted,
  elapsedSeconds,
  maxSessionSeconds,
  errorMessage,
  errorCode,
  quotaBlocked,
  liveUsage,
  liveModel,
  transcripts,
  activeCitations,
  micLevel,
  speakerLevel,
  isToolSearching,
  isSupportedBrowser,
  isOnline,
  evoAnimationEnabled,
  activeVehicle,
  onStartSession,
  onToggleMute,
  onEndSession,
  onResetStaleSession,
  onExitToClassicMode,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  // Sync live audio telemetry & state for smooth 60fps canvas animation
  const animDataRef = useRef({
    liveState,
    micLevel,
    speakerLevel,
    evoAnimationEnabled,
  });
  animDataRef.current = {
    liveState,
    micLevel,
    speakerLevel,
    evoAnimationEnabled,
  };

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcripts.length, transcripts[transcripts.length - 1]?.text]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const nodes = Array.from({ length: 22 }, (_, i) => ({
      x: ((i * 73 + 19) % 100) / 100,
      y: ((i * 41 + 11) % 100) / 100,
      vx: (((i % 5) - 2) * 0.00028) || 0.00018,
      vy: ((((i + 2) % 5) - 2) * 0.00022) || -0.00015,
    }));

    let rafId = 0;
    let phase = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const draw = () => {
      const { liveState: st, micLevel: mic, speakerLevel: spk, evoAnimationEnabled: animOn } =
        animDataRef.current;
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      ctx.clearRect(0, 0, w, h);

      const reduceMotion =
        !animOn ||
        (typeof window !== 'undefined' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches);

      const accent =
        st === 'speaking'
          ? '34, 197, 94'
          : st === 'muted'
          ? '245, 158, 11'
          : st === 'error'
          ? '239, 68, 68'
          : '0, 229, 255';

      if (!reduceMotion) {
        phase += st === 'thinking' || st === 'connecting' ? 0.055 : 0.03;
      }

      // 1. Subtle Neural Network Grid
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!reduceMotion) {
          n.x = (n.x + n.vx + 1) % 1;
          n.y = (n.y + n.vy + 1) % 1;
        }
        const nx = n.x * w;
        const ny = n.y * h;

        for (let j = i + 1; j < nodes.length; j++) {
          const m = nodes[j];
          const mx = m.x * w;
          const my = m.y * h;
          const dist = Math.hypot(nx - mx, ny - my);
          if (dist < 175) {
            const alpha = (1 - dist / 175) * (st === 'thinking' ? 0.2 : 0.1);
            ctx.strokeStyle = `rgba(${accent}, ${alpha})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(nx, ny);
            ctx.lineTo(mx, my);
            ctx.stroke();
          }
        }

        ctx.fillStyle = `rgba(${accent}, ${st === 'disconnected' ? 0.18 : 0.35})`;
        ctx.beginPath();
        ctx.arc(nx, ny, 2, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Real Audio Reactive Waveform Bars across lower mid band
      const activeEnergy =
        st === 'speaking'
          ? Math.max(0.18, spk)
          : st === 'listening'
          ? Math.max(0.08, mic)
          : st === 'thinking' || st === 'connecting'
          ? 0.22
          : 0.03;

      const barCount = Math.min(48, Math.max(24, Math.floor(w / 14)));
      const totalWidth = Math.min(w * 0.86, 520);
      const startX = (w - totalWidth) / 2;
      const step = totalWidth / barCount;
      const baselineY = h * 0.52;

      for (let i = 0; i < barCount; i++) {
        const norm = i / (barCount - 1);
        const envelope = Math.sin(norm * Math.PI);
        const wave = reduceMotion
          ? 0.35
          : Math.abs(Math.sin(phase * 2.1 + i * 0.42)) * 0.65 +
            Math.abs(Math.cos(phase * 1.4 - i * 0.25)) * 0.35;
        const barH = Math.max(4, envelope * activeEnergy * wave * 76);
        const x = startX + i * step;

        ctx.fillStyle = `rgba(${accent}, ${st === 'disconnected' || st === 'error' ? 0.2 : 0.72})`;
        ctx.beginPath();
        ctx.roundRect(x, baselineY - barH / 2, Math.max(2.5, step * 0.48), barH, 3);
        ctx.fill();
      }

      if (!reduceMotion) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  const meta = STATE_META[liveState];
  const isActive =
    liveState === 'connecting' ||
    liveState === 'listening' ||
    liveState === 'thinking' ||
    liveState === 'speaking' ||
    liveState === 'muted';

  const activeEnergy =
    liveState === 'speaking'
      ? speakerLevel
      : liveState === 'listening'
      ? micLevel
      : liveState === 'thinking' || liveState === 'connecting'
      ? 0.35
      : 0;

  const haloScale = 1 + activeEnergy * 0.16;
  const transportLabel =
    transportMode === 'webrtc'
      ? 'WebRTC Full-duplex'
      : transportMode === 'websocket'
      ? 'WebSocket PCM'
      : liveState === 'error' ? 'เชื่อมต่อไม่สำเร็จ' : liveState === 'connecting' ? 'กำลังเชื่อมต่อ' : 'พร้อมเชื่อมต่อ';

  const vehicleText = activeVehicle
    ? `${activeVehicle.brand} ${activeVehicle.model}${activeVehicle.variant ? ` ${activeVehicle.variant}` : ''}`
    : 'ยังไม่ได้เลือกโปรไฟล์รถ';

  const handleBack = async () => {
    if (isActive) {
      await onEndSession();
    }
    onExitToClassicMode();
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex h-[100dvh] flex-col overflow-hidden bg-[#020617] text-[#F1F6FF] ${
        evoAnimationEnabled ? '' : 'disable-evo-anim'
      }`}
    >
      {/* Background Radial Glow + Neural/Waveform Canvas */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at 50% 38%, ${meta.accentHex}1F 0%, rgba(11, 36, 116, 0.18) 38%, rgba(2, 6, 23, 0.98) 76%)`,
        }}
      />
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {/* Top Command Center Header */}
      <header className="pt-safe relative z-10 shrink-0 border-b border-[#00E5FF]/15 bg-[#050B28]/80 px-4 py-3 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#F1F6FF]/15 bg-[#020617]/70 px-3 py-1.5 text-xs font-medium text-[#F1F6FF] transition-colors hover:border-[#00E5FF]/50"
          >
            <ArrowLeft className="h-4 w-4 text-[#00E5FF]" />
            <span>กลับโหมดแชท</span>
          </button>

          <div className="min-w-0 text-center">
            <div className="flex items-center justify-center gap-1.5">
              <Radio
                className={`h-3.5 w-3.5 ${
                  isActive ? 'text-[#22C55E]' : 'text-[#00E5FF]'
                }`}
              />
              <span className="font-display text-xs font-semibold tracking-wider text-[#F1F6FF] sm:text-sm">
                EVO LIVE VOICE
              </span>
            </div>
            <p className="font-mono-tech mt-0.5 truncate text-[11px] text-[#F1F6FF]/65">
              {transportLabel} · {formatDuration(elapsedSeconds)} / {formatDuration(maxSessionSeconds)}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <p className="font-mono-tech text-[11px] font-medium text-[#00E5FF]">
              {liveUsage
                ? `${liveUsage.dailyUsed}/${liveUsage.dailyLimit} วันนี้`
                : liveModel}
            </p>
            <p className="max-w-[120px] truncate text-[10px] text-[#F1F6FF]/55">
              {vehicleText}
            </p>
          </div>
        </div>
      </header>

      {/* Main Holographic Stage */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-between px-4 py-4">
        {/* Center EVO Avatar + Holographic Rings */}
        <div className="flex flex-1 flex-col items-center justify-center">
          <div className="relative flex h-52 w-52 items-center justify-center sm:h-64 sm:w-64">
            {/* Reactive Outer Energy Halo */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full transition-transform duration-100"
              style={{
                transform: `scale(${haloScale})`,
                boxShadow: `0 0 ${28 + activeEnergy * 34}px ${meta.accentHex}44, inset 0 0 24px ${meta.accentHex}22`,
                border: `1px solid ${meta.accentHex}44`,
              }}
            />

            {/* Holographic Rotating Ring 1 */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-2 rounded-full border border-dashed ${
                isActive ? 'animate-evo-ring opacity-85' : 'opacity-30'
              }`}
              style={{ borderColor: meta.accentHex }}
            />

            {/* Holographic Counter-Rotating Ring 2 */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-5 rounded-full border ${
                liveState === 'thinking' || liveState === 'connecting' || liveState === 'speaking'
                  ? 'animate-evo-ring-reverse opacity-75'
                  : 'opacity-25'
              }`}
              style={{ borderColor: `${meta.accentHex}88` }}
            />

            {/* Centered Large EVO Portrait */}
            <div
              className={`relative h-36 w-36 overflow-hidden rounded-full border-2 bg-[#050B28] shadow-2xl sm:h-44 sm:w-44 ${meta.borderClass} ${
                liveState === 'disconnected' ? 'animate-evo-breathe' : ''
              }`}
            >
              {!imgFailed ? (
                <img
                  src="/evo.png"
                  alt="EVO Live Voice Companion"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className={`h-full w-full object-cover object-top transition-opacity ${
                    liveState === 'error' ? 'opacity-50 grayscale' : 'opacity-100'
                  }`}
                />
              ) : (
                <EvoLivePortraitSvg state={liveState} accentHex={meta.accentHex} />
              )}
            </div>
          </div>

          {/* Live State Status & Honest Protection Notice */}
          <div className="mt-4 max-w-md text-center">
            <h1 className={`font-display text-lg font-bold sm:text-xl ${meta.textClass}`}>
              {isToolSearching ? 'กำลังค้นหาข้อมูลในคู่มือรถ...' : meta.title}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-[#F1F6FF]/75 sm:text-sm">
              {errorMessage && (liveState === 'error' || liveState === 'disconnected')
                ? errorMessage
                : meta.subtitle}
            </p>
            {errorCode && (liveState === 'error' || liveState === 'disconnected') && (
              <p className="mt-1 font-mono text-[11px] text-[#F1F6FF]/55">{errorCode}</p>
            )}
            <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-[#F1F6FF]/55">
              <ShieldCheck className="h-3.5 w-3.5 text-[#00E5FF]" />
              <span>Free Tier · Ephemeral Auth · ไม่บันทึกไฟล์เสียงดิบ</span>
            </div>
          </div>
        </div>

        {/* Live Transcript & Verified Citations Panel */}
        {(transcripts.length > 0 || activeCitations.length > 0) && (
          <section className="mx-auto mb-3 w-full max-w-2xl rounded-2xl border border-[#00E5FF]/20 bg-[#050B28]/90 backdrop-blur-md">
            <button
              type="button"
              onClick={() => setTranscriptOpen((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-2 text-xs font-medium text-[#00E5FF]"
            >
              <span>คำบรรยายสดและแหล่งอ้างอิงคู่มือ ({transcripts.length})</span>
              {transcriptOpen ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronUp className="h-4 w-4" />
              )}
            </button>

            {transcriptOpen && (
              <div className="max-h-36 space-y-2 overflow-y-auto border-t border-[#00E5FF]/15 px-4 py-2.5 text-xs sm:max-h-44">
                {transcripts.map((turn) => (
                  <div
                    key={turn.id}
                    className={`flex flex-col ${
                      turn.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[90%] rounded-xl px-3 py-1.5 ${
                        turn.role === 'user'
                          ? 'bg-[#0B2474]/70 text-[#F1F6FF]'
                          : 'border border-[#F1F6FF]/10 bg-[#020617]/80 text-[#F1F6FF]/90'
                      }`}
                    >
                      <span className="mr-1.5 font-semibold text-[#00E5FF]">
                        {turn.role === 'user' ? 'คุณ:' : 'EVO:'}
                      </span>
                      <span className={turn.interim ? 'opacity-75' : ''}>{turn.text}</span>
                      {turn.sources && turn.sources.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] text-[#00E5FF]/85">
                          {turn.sources.map((src, idx) => (
                            <span key={`${src.documentName}-${src.pageNumber}-${idx}`}>
                              <BookOpen className="mr-1 inline h-3 w-3" />
                              {src.documentName} หน้า {src.pageNumber}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {activeCitations.length > 0 && transcripts.length === 0 && (
                  <div className="text-[11px] text-[#00E5FF]">
                    อ้างอิงคู่มือ:{' '}
                    {activeCitations
                      .map((c) => `${c.documentName} (หน้า ${c.pageNumber})`)
                      .join(', ')}
                  </div>
                )}
                <div ref={transcriptEndRef} />
              </div>
            )}
          </section>
        )}

        {/* Warnings when Offline / Unsupported / Quota Full */}
        {(!isOnline || !isSupportedBrowser || quotaBlocked) && !isActive && (
          <div className="mx-auto mb-3 flex w-full max-w-xl items-start gap-2.5 rounded-2xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs text-[#F1F6FF]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
            <p className="leading-relaxed">
              {!isOnline
                ? 'ขณะนี้ออฟไลน์อยู่ EVO Live Voice ต้องใช้อินเทอร์เน็ตเพื่อเชื่อมต่อเสียงแบบ Real-time'
                : !isSupportedBrowser
                ? 'เบราว์เซอร์นี้ไม่รองรับการสตรีมเสียงจากไมโครโฟน กรุณาสลับไปใช้โหมดแชทหรือเสียงเดิม'
                : 'โควตา EVO Live Voice Free Tier สำหรับวันนี้ครบแล้ว เพื่อปกป้องระบบไม่ให้เกินโควตา กรุณาสลับไปใช้โหมดแชทปกติหรือ SpeechSynthesis เดิมแทน'}
            </p>
          </div>
        )}
      </main>

      {/* Bottom Action Dock */}
      <footer className="pb-safe relative z-10 shrink-0 border-t border-[#00E5FF]/15 bg-[#050B28]/90 px-4 py-4 backdrop-blur-md">
        <div className="mx-auto flex max-w-xl flex-wrap items-center justify-center gap-3">
          {!isActive ? (
            <>
              <button
                type="button"
                disabled={!isOnline || !isSupportedBrowser || quotaBlocked}
                onClick={onStartSession}
                className="inline-flex min-h-[52px] flex-1 items-center justify-center gap-2.5 rounded-2xl bg-[#00E5FF] px-6 py-3 text-sm font-bold text-[#020617] shadow-lg shadow-[#00E5FF]/20 transition-transform active:scale-[0.98] disabled:opacity-40 sm:flex-initial sm:min-w-[230px]"
              >
                <Mic className="h-5 w-5" />
                <span>เริ่มสนทนาด้วยเสียง</span>
              </button>

              {errorCode === 'LIVE_SESSION_ALREADY_ACTIVE' && (
                <button
                  type="button"
                  onClick={onResetStaleSession}
                  className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border border-[#F59E0B]/50 bg-[#F59E0B]/15 px-4 py-3 text-xs font-semibold text-[#F59E0B]"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>ปิดเซสชันค้างเดิม</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleBack}
                className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border border-[#F1F6FF]/20 bg-[#020617]/80 px-4 py-3 text-xs font-medium text-[#F1F6FF]/90 hover:border-[#00E5FF]/40"
              >
                <MessageSquare className="h-4 w-4 text-[#00E5FF]" />
                <span>ใช้โหมดเสียง/แชทเดิม</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'เปิดไมโครโฟน' : 'ปิดไมโครโฟน'}
                className={`inline-flex min-h-[52px] min-w-[140px] items-center justify-center gap-2 rounded-2xl border px-5 py-3 text-sm font-semibold transition-colors ${
                  isMuted
                    ? 'border-[#F59E0B]/70 bg-[#F59E0B]/20 text-[#F59E0B]'
                    : 'border-[#00E5FF]/45 bg-[#0B2474]/60 text-[#F1F6FF]'
                }`}
              >
                {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5 text-[#00E5FF]" />}
                <span>{isMuted ? 'เปิดไมค์' : 'ปิดเสียงไมค์'}</span>
              </button>

              <button
                type="button"
                onClick={onEndSession}
                aria-label="จบการสนทนา"
                className="inline-flex min-h-[52px] min-w-[160px] items-center justify-center gap-2 rounded-2xl bg-[#EF4444] px-6 py-3 text-sm font-bold text-[#F1F6FF] shadow-lg shadow-[#EF4444]/25 transition-transform active:scale-[0.98]"
              >
                <PhoneOff className="h-5 w-5" />
                <span>จบการสนทนา</span>
              </button>
            </>
          )}
        </div>
      </footer>
    </div>
  );
};
