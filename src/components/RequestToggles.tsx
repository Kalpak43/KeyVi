'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { ChevronDownIcon, ClapperboardIcon, MicIcon, MusicIcon, SlidersHorizontalIcon } from 'lucide-react';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { buttonVariants } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { DEFAULT_OPTIONS, isTier, TIERS, type RequestOptions } from '@/lib/studio/types';

const KEY = 'request-options';
const EVENT = 'request-options-change';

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

/** The request's options, remembered in this browser (a per-viewer convenience; the request carries the real value). */
export function useRequestOptions(): [RequestOptions, (o: RequestOptions) => void] {
  const raw = useSyncExternalStore(subscribe, read, () => '');
  const o = useMemo<RequestOptions>(() => {
    try {
      const saved = (raw ? JSON.parse(raw) : {}) as Partial<RequestOptions>;
      return { ...DEFAULT_OPTIONS, ...saved, tier: isTier(saved.tier) ? saved.tier : DEFAULT_OPTIONS.tier };
    } catch {
      return DEFAULT_OPTIONS;
    }
  }, [raw]);
  const set = (next: RequestOptions) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* no storage: the options cannot be remembered or changed in this browser */
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [o, set];
}

type Toggle = Exclude<keyof RequestOptions, 'tier'>;

const TOGGLES: { key: Toggle; label: string; Icon: typeof MicIcon }[] = [
  { key: 'narration', label: 'Narration', Icon: MicIcon },
  { key: 'sound', label: 'Music & sound effects', Icon: MusicIcon },
  { key: 'plan', label: 'Plan first', Icon: ClapperboardIcon },
];

export interface FormatOption {
  value: string;
  ratio: string; // "16:9"
  size: string; // "1920×1080"
  w: number; // the shape drawn in the cell, in px
  h: number;
}
export const FORMATS: FormatOption[] = [
  { value: '1920x1080', ratio: '16:9', size: '1920×1080', w: 20, h: 12 },
  { value: '1080x1920', ratio: '9:16', size: '1080×1920', w: 10, h: 17 },
  { value: '1080x1080', ratio: '1:1', size: '1080×1080', w: 14, h: 14 },
];

const sectionLabel = 'text-[11px] font-medium tracking-wide text-muted-foreground uppercase';

/**
 * Everything a request carries besides its text, in one popover: the format (new videos only), narration, music and
 * plan-first switches, and the model tier slider (Steer, Cruise, Autopilot). The trigger sums it up in one line.
 */
export function VideoSettings({
  value,
  onChange,
  plan = true,
  tier = true,
  format,
  onFormat,
  disabled,
}: {
  value: RequestOptions;
  onChange: (o: RequestOptions) => void;
  /** offer "Plan first" (only before the project has a video) */
  plan?: boolean;
  /** offer the tier (only when an agent runs the request) */
  tier?: boolean;
  /** the canvas size, when the request makes a new video */
  format?: string;
  onFormat?: (v: string) => void;
  disabled?: boolean;
}) {
  const toggles = TOGGLES.filter((t) => plan || t.key !== 'plan');
  const fmt = FORMATS.find((f) => f.value === format);
  const ti = Math.max(0, TIERS.findIndex((t) => t.id === value.tier));
  const current = TIERS[ti];
  const summary = [fmt?.ratio, tier ? current.name : null].filter(Boolean).join(' · ');
  const on = toggles.filter((t) => value[t.key]);
  return (
    <Popover>
      <PopoverTrigger
        disabled={disabled}
        aria-label={`Video settings: ${[summary, ...on.map((t) => t.label)].filter(Boolean).join(', ')}`}
        className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'gap-2 px-2 text-muted-foreground data-[open]:bg-muted data-[open]:text-foreground')}
      >
        <SlidersHorizontalIcon className="size-3.5" />
        {summary && <span className="text-xs text-foreground">{summary}</span>}
        <span className="flex items-center gap-1">
          {toggles.map(({ key, Icon }) => (
            <Icon key={key} className={cn('size-3.5', value[key] ? 'text-foreground' : 'opacity-30')} />
          ))}
        </span>
        <ChevronDownIcon className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent>
        <PopoverTitle className="border-b px-3 py-2 text-sm font-medium">Video settings</PopoverTitle>

        {fmt && onFormat && (
          <section className="border-b">
            <p className={cn(sectionLabel, 'px-3 pt-3 pb-2')}>Format</p>
            <div role="radiogroup" aria-label="Format" className="grid grid-cols-3 border-t">
              {FORMATS.map((f) => {
                const sel = f.value === format;
                return (
                  <button
                    key={f.value}
                    type="button"
                    role="radio"
                    aria-checked={sel}
                    onClick={() => onFormat(f.value)}
                    className={cn(
                      'flex flex-col items-center gap-1.5 border-r py-2.5 text-xs outline-none last:border-r-0 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                      sel ? 'bg-muted text-foreground shadow-[inset_0_-2px_0_var(--primary)]' : 'text-muted-foreground',
                    )}
                  >
                    <span className="flex h-5 items-center">
                      <span className={cn('border-[1.5px]', sel ? 'border-primary' : 'border-current')} style={{ width: f.w, height: f.h }} />
                    </span>
                    <span className="font-medium">{f.ratio}</span>
                    <span className="text-[10px] text-muted-foreground">{f.size}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section className="border-b">
          <p className={cn(sectionLabel, 'px-3 pt-3 pb-1')}>Sound and plan</p>
          {toggles.map(({ key, label, Icon }) => {
            const id = `opt-${key}`;
            return (
              <label key={key} htmlFor={id} className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/60">
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 text-sm">{label}</span>
                <Switch id={id} checked={value[key]} onCheckedChange={(c: boolean) => onChange({ ...value, [key]: c })} />
              </label>
            );
          })}
        </section>

        {tier && (
          <section className="px-3 pt-3 pb-3">
            <div className="flex items-baseline justify-between">
              <p className={sectionLabel}>Model</p>
              <p className="text-sm font-medium">{current.name}</p>
            </div>
            <div className="px-1.5 pt-3">
              <Slider
                aria-label="Model tier"
                min={0}
                max={TIERS.length - 1}
                step={1}
                value={ti}
                onValueChange={(x) => {
                  const next = TIERS[Math.round(Array.isArray(x) ? x[0] : x)];
                  if (next && next.id !== value.tier) onChange({ ...value, tier: next.id });
                }}
              />
            </div>
            <div className="mt-1 grid grid-cols-3 text-xs">
              {TIERS.map((t, k) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onChange({ ...value, tier: t.id })}
                  className={cn(
                    'py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                    k === 0 ? 'text-left' : k === TIERS.length - 1 ? 'text-right' : 'text-center',
                    t.id === value.tier ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t.name}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{current.hint}</p>
          </section>
        )}
      </PopoverContent>
    </Popover>
  );
}
