import React from 'react';

interface CommandBackgroundProps {
  animated: boolean;
}

export const CommandBackground: React.FC<CommandBackgroundProps> = ({ animated }) => {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#020617] ${
        animated ? '' : 'disable-bg-anim'
      }`}
    >
      {/* Subtle Radial Deep-Space Glow */}
      <div
        className="animate-neural-drift absolute -top-32 left-1/2 h-[520px] w-[780px] -translate-x-1/2 rounded-full opacity-40"
        style={{
          background:
            'radial-gradient(circle, rgba(11,36,116,0.55) 0%, rgba(0,229,255,0.08) 45%, rgba(2,6,23,0) 75%)',
        }}
      />

      {/* Subtle Neural Grid Lines */}
      <svg
        className="absolute inset-0 h-full w-full opacity-[0.09]"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern
            id="evo-circuit-grid"
            width="64"
            height="64"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 64 0 L 0 0 0 64"
              fill="none"
              stroke="#00E5FF"
              strokeWidth="0.6"
            />
            <circle cx="0" cy="0" r="1.5" fill="#00E5FF" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#evo-circuit-grid)" />
      </svg>

      {/* Bottom ambient electric blue horizon */}
      <div
        className="absolute inset-x-0 bottom-0 h-64 opacity-40"
        style={{
          background:
            'linear-gradient(to top, rgba(5,11,40,0.95) 0%, rgba(2,6,23,0) 100%)',
        }}
      />
    </div>
  );
};
