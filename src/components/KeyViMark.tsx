import { useId } from 'react';
import { cn } from '@/lib/utils';

// The app icon (public/icon-light.svg, public/icon-dark.svg) drawn inline so it follows the app's theme, not the OS.
// Light: gold-500 → deep gold fill, gold-900 edge, brown ink. Dark: brighter fill, darker edge, near-black ink.
export function KeyViMark({ className }: { className?: string }) {
  const id = useId();
  const fill = `${id}-fill`;
  const rim = `${id}-rim`;
  return (
    <svg
      viewBox="0 0 256 256"
      aria-hidden="true"
      className={cn(
        '[--kv-top:#fcc724] [--kv-bottom:#f0b017] [--kv-edge:#cd8b09] [--kv-ink:#2d1b04]',
        'dark:[--kv-top:#fdce31] dark:[--kv-bottom:#efae17] dark:[--kv-edge:#a46f0a] dark:[--kv-ink:#111111]',
        className
      )}
    >
      <defs>
        <linearGradient id={fill} x1="0" y1="0" x2="0" y2="256" gradientUnits="userSpaceOnUse">
          <stop offset="0" style={{ stopColor: 'var(--kv-top)' }} />
          <stop offset="1" style={{ stopColor: 'var(--kv-bottom)' }} />
        </linearGradient>
        <linearGradient id={rim} x1="0" y1="0" x2="0" y2="256" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fdfead" stopOpacity="0.85" />
          <stop offset="0.3" stopColor="#fdfead" stopOpacity="0" />
          <stop offset="0.7" stopColor="#cd8b09" stopOpacity="0" />
          <stop offset="1" stopColor="#cd8b09" stopOpacity="0.3" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="252" height="252" fill={`url(#${fill})`} />
      <rect x="7" y="7" width="242" height="242" fill="none" stroke={`url(#${rim})`} strokeWidth="4" />
      <rect x="2" y="2" width="252" height="252" fill="none" stroke="var(--kv-edge)" strokeOpacity="0.7" strokeWidth="4" />
      <g transform="translate(38 37) scale(0.70)">
        <path
          d="M228 172V176A52 52 0 0 1 176 228H80A52 52 0 0 1 28 176V80A52 52 0 0 1 80 28H176A52 52 0 0 1 228 80V126"
          fill="none"
          stroke="var(--kv-ink)"
          strokeWidth="20"
          strokeLinecap="round"
        />
        <path
          d="M94 180V204H106M130 180V204H142"
          fill="none"
          stroke="var(--kv-ink)"
          strokeWidth="14"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          fill="var(--kv-ink)"
          fillRule="evenodd"
          d="M48 146C48 112 74 88 108 88C132 88 146 96 154 104A20 20 0 0 1 188 114Q208 128 224 163A6 6 0 0 1 213 168Q198 142 180 125C172 164 146 184 110 184C74 184 48 170 48 146ZM164.5 109A5.5 5.5 0 1 0 175.5 109A5.5 5.5 0 1 0 164.5 109Z"
        />
      </g>
    </svg>
  );
}
