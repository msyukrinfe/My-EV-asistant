import React, { useState } from 'react';
import { AudioLines } from 'lucide-react';
import type { EvoState } from '../types';

interface EvoAvatarPanelProps {
  state: EvoState;
  compact: boolean;
  evoAnimationEnabled: boolean;
  isSpeakingAudio: boolean;
  vehicleLabel?: string;
  offlineMessage?: string;
  onOpenLiveVoice?: () => void;
  liveDisabled?: boolean;
}

const STATE_CONFIG: Record<
  EvoState,
  {
    label: string;
    accentColor: string;
    borderClass: string;
    textClass: string;
  }
> = {
  standby: {
    label: 'พร้อมช่วยเหลือคุณ',
    accentColor: '#00E5FF',
    borderClass: 'border-[#00E5FF]/30',
    textClass: 'text-[#00E5FF]',
  },
  listening: {
    label: 'กำลังฟังคุณ...',
    accentColor: '#00E5FF',
    borderClass: 'border-[#00E5FF]/70',
    textClass: 'text-[#00E5FF]',
  },
  thinking: {
    label: 'EVO กำลังประมวลผล...',
    accentColor: '#00E5FF',
    borderClass: 'border-[#00E5FF]/80',
    textClass: 'text-[#00E5FF]',
  },
  responding: {
    label: 'กำลังสื่อสารคำตอบ',
    accentColor: '#22C55E',
    borderClass: 'border-[#22C55E]/50',
    textClass: 'text-[#22C55E]',
  },
  offline: {
    label: 'ออฟไลน์ / ยังไม่พร้อมเชื่อมต่อ AI',
    accentColor: '#F59E0B',
    borderClass: 'border-[#F59E0B]/40',
    textClass: 'text-[#F59E0B]',
  },
};

const EvoSvgPortrait: React.FC<{ state: EvoState; compact: boolean }> = ({
  state,
  compact,
}) => {
  const isOffline = state === 'offline';
  const isThinking = state === 'thinking';
  const eyeColor = isOffline ? '#64748B' : state === 'responding' ? '#22C55E' : '#00E5FF';
  const coreOpacity = isOffline ? 0.35 : isThinking ? 1 : 0.85;

  return (
    <svg
      viewBox="0 0 120 120"
      className="h-full w-full select-none"
      role="img"
      aria-label="ภาพตัวละครผู้ช่วย EVO"
    >
      <defs>
        <radialGradient id="evo-bg-glow" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor={eyeColor} stopOpacity={isOffline ? '0.08' : '0.28'} />
          <stop offset="70%" stopColor="#0B2474" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#050B28" stopOpacity="0.95" />
        </radialGradient>
        <linearGradient id="evo-armor" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#1E293B" />
          <stop offset="50%" stopColor="#0F172A" />
          <stop offset="100%" stopColor="#050B28" />
        </linearGradient>
      </defs>

      <rect width="120" height="120" rx="20" fill="url(#evo-bg-glow)" />

      {/* Shoulders / Automotive Chassis */}
      {!compact && (
        <path
          d="M16 116 C20 92, 36 84, 60 84 C84 84, 100 92, 104 116 Z"
          fill="url(#evo-armor)"
          stroke={eyeColor}
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
      )}

      {/* Chest Neural Core */}
      {!compact && (
        <g opacity={coreOpacity}>
          <polygon
            points="60,91 68,99 60,107 52,99"
            fill={eyeColor}
            fillOpacity="0.25"
            stroke={eyeColor}
            strokeWidth="1.5"
          />
          <circle cx="60" cy="99" r="3" fill={eyeColor} />
        </g>
      )}

      {/* Neck / Head Silhouette */}
      <path
        d="M36 48 C36 28, 46 20, 60 20 C74 20, 84 28, 84 48 L80 70 C78 78, 70 83, 60 83 C50 83, 42 78, 40 70 Z"
        fill="url(#evo-armor)"
        stroke="#94A3B8"
        strokeOpacity="0.4"
        strokeWidth="1.2"
      />

      {/* Side Automotive Fin Ears */}
      <path d="M34 42 L27 50 L31 64 L37 62 Z" fill="#0B2474" stroke={eyeColor} strokeOpacity="0.6" strokeWidth="1" />
      <path d="M86 42 L93 50 L89 64 L83 62 Z" fill="#0B2474" stroke={eyeColor} strokeOpacity="0.6" strokeWidth="1" />

      {/* Forehead Crest */}
      <path
        d="M52 24 L60 32 L68 24"
        fill="none"
        stroke={eyeColor}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeOpacity={isOffline ? 0.3 : 0.9}
      />

      {/* Visor Mask */}
      <path
        d="M41 47 C41 42, 48 40, 60 40 C72 40, 79 42, 79 47 L77 60 C76 64, 69 66, 60 66 C51 66, 44 64, 43 60 Z"
        fill="#020617"
        stroke={eyeColor}
        strokeOpacity="0.5"
        strokeWidth="1"
      />

      {/* Glowing Friendly Optical Eyes */}
      <rect
        x="46"
        y="49"
        width="10"
        height="5"
        rx="2.5"
        fill={eyeColor}
        opacity={isOffline ? 0.3 : 0.95}
      />
      <rect
        x="64"
        y="49"
        width="10"
        height="5"
        rx="2.5"
        fill={eyeColor}
        opacity={isOffline ? 0.3 : 0.95}
      />

      {/* Subtle Mouth / Voice Arc */}
      <path
        d="M53 73 Q60 76 67 73"
        fill="none"
        stroke={eyeColor}
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeOpacity={isOffline ? 0.25 : 0.7}
      />
    </svg>
  );
};

export const EvoAvatarPanel: React.FC<EvoAvatarPanelProps> = ({
  state,
  compact,
  evoAnimationEnabled,
  isSpeakingAudio,
  vehicleLabel,
  offlineMessage,
  onOpenLiveVoice,
  liveDisabled,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const cfg = STATE_CONFIG[state];

  const showWaveform =
    state === 'listening' || (state === 'responding' && isSpeakingAudio);

  return (
    <div
      className={`relative z-20 border-b border-[#00E5FF]/15 bg-[#050B28]/85 backdrop-blur-md transition-all duration-200 ${
        evoAnimationEnabled ? '' : 'disable-evo-anim'
      }`}
    >
      <div
        className={`mx-auto flex max-w-4xl items-center gap-3 px-4 transition-all duration-200 ${
          compact ? 'py-2' : 'py-3 sm:py-3.5'
        }`}
      >
        {/* EVO Character Frame */}
        <div
          className={`relative shrink-0 overflow-hidden rounded-2xl border bg-[#020617] transition-all duration-200 ${
            cfg.borderClass
          } ${compact ? 'h-12 w-12 sm:h-14 sm:w-14' : 'h-16 w-16 sm:h-20 sm:w-20'}`}
        >
          {/* Holographic Thinking Rings */}
          {state === 'thinking' && (
            <>
              <div className="animate-evo-ring pointer-events-none absolute inset-0 rounded-2xl border border-dashed border-[#00E5FF]/60" />
              <div className="animate-evo-ring-reverse pointer-events-none absolute inset-1.5 rounded-xl border border-[#00E5FF]/35" />
            </>
          )}

          {/* Listening / Standby Pulse Glow */}
          {(state === 'standby' || state === 'listening' || state === 'responding') && (
            <div
              className="animate-evo-glow pointer-events-none absolute inset-0 rounded-2xl"
              style={{
                background: `radial-gradient(circle at 50% 45%, ${cfg.accentColor}22 0%, transparent 70%)`,
              }}
            />
          )}

          <div
            className={`h-full w-full ${
              state === 'standby' ? 'animate-evo-breathe' : ''
            }`}
          >
            {!imgFailed ? (
              <img
                src="/evo.png"
                alt="EVO ผู้ช่วยประจำรถไฟฟ้า"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className={`h-full w-full object-cover object-top transition-opacity ${
                  state === 'offline' ? 'opacity-45 grayscale' : 'opacity-100'
                }`}
              />
            ) : (
              <EvoSvgPortrait state={state} compact={compact} />
            )}
          </div>
        </div>

        {/* EVO Identity & Operational Status */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h2 className="font-display text-base font-semibold tracking-tight text-[#F1F6FF] sm:text-lg">
              EVO
            </h2>
            <span className="text-xs text-[#F1F6FF]/50">·</span>
            <span className="text-xs text-[#F1F6FF]/70">
              Your Intelligent EV Companion
            </span>
          </div>

          <div className="mt-1 flex items-center gap-2.5">
            <span className={`text-xs font-medium sm:text-sm ${cfg.textClass}`}>
              {offlineMessage && state === 'offline' ? offlineMessage : cfg.label}
            </span>

            {showWaveform && (
              <div
                aria-hidden="true"
                className="flex h-4 items-center gap-0.5"
              >
                {[0, 1, 2, 3, 4].map((bar) => (
                  <span
                    key={bar}
                    className="animate-evo-wave inline-block h-3.5 w-1 rounded-full bg-[#00E5FF]"
                    style={{ animationDelay: `${bar * 120}ms` }}
                  />
                ))}
              </div>
            )}
          </div>

          {!compact && vehicleLabel && (
            <p className="mt-1 truncate text-xs text-[#F1F6FF]/60">
              รถที่เชื่อมต่อโปรไฟล์: {vehicleLabel}
            </p>
          )}
        </div>

        {onOpenLiveVoice && (
          <button
            type="button"
            disabled={liveDisabled}
            onClick={onOpenLiveVoice}
            title="เปิดโหมดสนทนาด้วยเสียง Real-time (EVO Live Voice)"
            className="inline-flex min-h-[42px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-[#00E5FF]/50 bg-[#0B2474]/60 px-3 py-2 text-xs font-semibold text-[#00E5FF] shadow-sm shadow-[#00E5FF]/15 transition-all hover:bg-[#00E5FF]/15 active:scale-95 disabled:opacity-45 sm:px-3.5"
          >
            <AudioLines className="h-4 w-4 shrink-0" />
            <span className="hidden xs:inline sm:inline">Live Voice</span>
          </button>
        )}
      </div>
    </div>
  );
};
