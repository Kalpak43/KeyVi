'use client';

import { useEffect, useMemo, useSyncExternalStore, type RefObject } from 'react';
import { Volume1Icon, Volume2Icon, VolumeXIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * Volume and mute for the players (preview and editor), shared and remembered in this browser. Videos have narration,
 * music and effects, so players start with sound on; a click on Play is the user gesture browsers need for audio.
 */
const KEY = 'player-volume';
const EVENT = 'player-volume-change';
type Vol = { volume: number; muted: boolean };
const DEFAULT: Vol = { volume: 1, muted: false };

function read(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}
function subscribe(cb: () => void) {
  window.addEventListener('storage', cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener('storage', cb);
    window.removeEventListener(EVENT, cb);
  };
}

export function useVolume(): [Vol, (v: Vol) => void] {
  const raw = useSyncExternalStore(subscribe, read, () => '');
  const v = useMemo<Vol>(() => {
    try {
      const p = (raw ? JSON.parse(raw) : {}) as Partial<Vol>;
      return { volume: typeof p.volume === 'number' ? Math.min(1, Math.max(0, p.volume)) : 1, muted: !!p.muted };
    } catch {
      return DEFAULT;
    }
  }, [raw]);
  const set = (next: Vol) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* no storage: the setting cannot be changed in this browser */
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [v, set];
}

function applyVolume(el: HTMLVideoElement | null, v: Vol) {
  if (!el) return;
  el.muted = v.muted || v.volume === 0;
  el.volume = v.volume;
}

/** Applies the shared volume to a <video> (after every render, so a newly mounted element gets it too). */
export function useApplyVolume(video: RefObject<HTMLVideoElement | null>, v: Vol) {
  useEffect(() => applyVolume(video.current, v));
}

/** A mute button with a small volume slider. */
export function VolumeControl({ value, onChange }: { value: Vol; onChange: (v: Vol) => void }) {
  const off = value.muted || value.volume === 0;
  const Icon = off ? VolumeXIcon : value.volume < 0.5 ? Volume1Icon : Volume2Icon;
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={off ? 'Unmute' : 'Mute'}
              aria-pressed={off}
              onClick={() => onChange(off ? { volume: value.volume || 1, muted: false } : { ...value, muted: true })}
            />
          }
        >
          <Icon />
        </TooltipTrigger>
        <TooltipContent>{off ? 'Unmute (M)' : 'Mute (M)'}</TooltipContent>
      </Tooltip>
      <div className="hidden w-16 sm:block">
        <Slider
        aria-label="Volume"
        min={0}
        max={100}
        step={1}
        value={off ? 0 : Math.round(value.volume * 100)}
        onValueChange={(x) => {
          const n = (Array.isArray(x) ? x[0] : x) / 100;
          onChange({ volume: n, muted: n === 0 });
        }}
        />
      </div>
    </div>
  );
}
