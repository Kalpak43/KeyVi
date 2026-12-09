'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { BetweenHorizontalStartIcon, PencilLineIcon, SearchIcon, XIcon, ZoomInIcon, ZoomOutIcon } from 'lucide-react';
import type { Timeline as TimelineData, TimelineSegment } from '@/lib/studio/types';
import { Button } from '@/components/ui/button';
import { timecode } from '@/components/time';
import { cn } from '@/lib/utils';
import { rulerStep, secs, snapPoints, type Span } from './geometry';
import { useElementSize } from './usePlayer';

export interface Marker {
  frame: number;
  /** a span annotation: drawn as a thin band */
  toFrame?: number;
  kind: 'attached' | 'past';
  label: string;
}

const MAX_PX_PER_FRAME = 24;
const SNAP_PX = 8;
const DRAG_PX = 4;

function Block({ seg, ppf, thumb }: { seg: TimelineSegment; ppf: number; thumb: string | null }) {
  const left = seg.startFrame * ppf;
  const width = seg.frames * ppf;
  if (seg.type === 'transition' && seg.frames === 0) {
    return (
      <div
        className="absolute inset-y-0 z-[1] w-0 border-l-2 border-dashed border-amber-500"
        style={{ left }}
        title={`${seg.kind ?? 'cut'} ${seg.from} → ${seg.to}`}
      >
        <span className="absolute -top-0.5 -left-1.5 size-3 rotate-45 rounded-[2px] bg-amber-500" />
      </div>
    );
  }
  if (seg.type === 'hold') {
    return (
      <div className="absolute inset-y-0 overflow-hidden rounded-md border bg-muted" style={{ left, width }} title={`Keyframe ${seg.slide} · ${seg.frames} frames`}>
        <div className="absolute inset-0 animate-pulse bg-muted-foreground/10" />
        {thumb && <div className="absolute inset-0" style={{ backgroundImage: `url(${thumb})`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' }} />}
        {width > 30 && (
          <span className="absolute bottom-1 left-1 rounded bg-background/85 px-1.5 text-[11px] leading-4 font-medium shadow-sm">K{seg.slide}</span>
        )}
      </div>
    );
  }
  return (
    <div
      className="absolute inset-y-2 flex items-center justify-center overflow-hidden rounded border border-primary/40 bg-primary/15 text-[10px] font-medium text-primary [background-image:repeating-linear-gradient(135deg,transparent_0_4px,color-mix(in_oklch,var(--primary)_18%,transparent)_4px_8px)]"
      style={{ left, width }}
      title={`${seg.kind} ${seg.from} → ${seg.to} · ${seg.frames} frames`}
    >
      {width > 36 && <span className="truncate px-1">{seg.kind}</span>}
    </div>
  );
}

export function TimelineTrack({
  tl,
  frame,
  onSeek,
  markers,
  span,
  onSpan,
  spanMode,
  onReviseSpan,
}: {
  tl: TimelineData;
  frame: number;
  onSeek: (f: number) => void;
  markers: Marker[];
  span: Span | null;
  onSpan: (s: Span | null) => void;
  /** dragging anywhere selects a span (otherwise a short click seeks and a drag still selects) */
  spanMode: boolean;
  onReviseSpan: () => void;
}) {
  const [wrap, size] = useElementSize<HTMLDivElement>();
  const [zoom, setZoom] = useState(1);
  const inner = useRef<HTMLDivElement>(null);
  const scrolling = useRef(false);
  const fit = size.width > 0 ? size.width / tl.totalFrames : 1;
  const ppf = Math.min(fit * zoom, MAX_PX_PER_FRAME);
  const maxZoom = Math.max(1, MAX_PX_PER_FRAME / fit);
  const width = Math.max(size.width, tl.totalFrames * ppf);
  const step = rulerStep(ppf * tl.fps);
  const ticks: number[] = [];
  for (let t = 0; t * tl.fps < tl.totalFrames; t += step) ticks.push(t);

  // keep the playhead visible while it moves or the zoom changes
  useEffect(() => {
    const el = wrap.current;
    if (!el || scrolling.current) return;
    const x = (frame + 0.5) * ppf;
    if (x < el.scrollLeft + 16 || x > el.scrollLeft + el.clientWidth - 16) el.scrollTo({ left: x - el.clientWidth / 2 });
  }, [frame, ppf, wrap]);

  const last = tl.totalFrames - 1;
  const frameAt = (e: React.PointerEvent) => {
    const b = inner.current!.getBoundingClientRect();
    return Math.min(last, Math.max(0, Math.floor((e.clientX - b.left) / ppf)));
  };
  const points = useMemo(() => snapPoints(tl), [tl]);
  /** Snap a frame to the nearest segment boundary within a few px (Alt disables). */
  const snap = (f: number, e: React.PointerEvent) => {
    if (e.altKey) return f;
    let best = f;
    let bd = SNAP_PX / ppf;
    for (const p of points) {
      const d = Math.abs(p - f);
      if (d <= bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  };
  const makeSpan = (a: number, b: number): Span => {
    let from = Math.min(a, b);
    let to = Math.max(a, b);
    if (to <= from) {
      if (from >= last) from = last - 1;
      to = from + 1;
    }
    return { from: Math.max(0, from), to: Math.min(last, to) };
  };
  const press = useRef<{ x: number; anchor: number; active: boolean } | null>(null);
  const edge = useRef<'l' | 'r' | null>(null);

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-h-6 items-center justify-between gap-1 px-3">
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
          {span ? (
            <>
              <BetweenHorizontalStartIcon className="size-3.5 shrink-0 text-primary" />
              <span className="truncate" aria-live="off">
                <b className="font-semibold text-foreground">
                  {span.from}–{span.to}
                </b>{' '}
                · {secs(span.from, tl.fps)}–{secs(span.to, tl.fps)} s · {((span.to - span.from + 1) / tl.fps).toFixed(2)} s
              </span>
              <Button variant="ghost" size="icon-xs" aria-label="Clear span" title="Clear span (Esc)" onClick={() => onSpan(null)}>
                <XIcon />
              </Button>
              <Button size="xs" onClick={onReviseSpan}>
                <PencilLineIcon /> Revise span
              </Button>
            </>
          ) : (
            <span className="truncate">{spanMode ? 'Drag on the timeline to select a span' : 'Drag to select a span · Shift+click extends from the playhead'}</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
        <Button variant="ghost" size="icon-xs" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z / 1.6))}>
          <ZoomOutIcon />
        </Button>
        <Button variant="ghost" size="xs" disabled={zoom === 1} onClick={() => setZoom(1)}>
          Fit
        </Button>
        <Button variant="ghost" size="icon-xs" aria-label="Zoom in" disabled={zoom >= maxZoom} onClick={() => setZoom((z) => Math.min(maxZoom, z * 1.6))}>
          <ZoomInIcon />
        </Button>
        </div>
      </div>
      <div ref={wrap} className="scroll-fade-x overflow-x-auto px-3 pb-2" onScroll={() => undefined}>
        <div
          ref={inner}
          className="relative cursor-pointer touch-none select-none"
          style={{ width }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            const f = frameAt(e);
            if (e.shiftKey) {
              onSpan(makeSpan(frame, snap(f, e)));
              return;
            }
            scrolling.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            press.current = { x: e.clientX, anchor: f, active: spanMode };
          }}
          onPointerMove={(e) => {
            const p = press.current;
            if (!p) return;
            if (!p.active && Math.abs(e.clientX - p.x) < DRAG_PX) return;
            p.active = true;
            onSpan(makeSpan(snap(p.anchor, e), snap(frameAt(e), e)));
          }}
          onPointerUp={(e) => {
            scrolling.current = false;
            if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
            const p = press.current;
            press.current = null;
            if (p && !p.active) onSeek(p.anchor);
          }}
          onPointerCancel={() => {
            scrolling.current = false;
            press.current = null;
          }}
        >
          <div className="relative h-5 border-b text-[10px] text-muted-foreground">
            {ticks.map((t) => (
              <span key={t} className="absolute top-0 h-full border-l pl-1 leading-5" style={{ left: t * tl.fps * ppf }}>
                {timecode(Math.round(t * tl.fps), tl.fps).replace(/^00:/, '').replace(/\.00$/, '')}
              </span>
            ))}
          </div>
          <div className="relative mt-1.5 h-14">
            {tl.segments.map((s, i) => (
              <Block key={i} seg={s} ppf={ppf} thumb={s.type === 'hold' ? (tl.slides.find((x) => x.slide === s.slide)?.thumbUrl ?? null) : null} />
            ))}
          </div>
          <div className="relative h-4">
            {markers.map((m, i) => m.toFrame != null ? (
              <button
                key={i}
                type="button"
                title={m.label}
                aria-label={m.label}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => onSeek(m.frame)}
                className={cn(
                  'absolute top-1 h-2 min-w-1.5 rounded-full opacity-70 outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  m.kind === 'attached' ? 'bg-primary' : 'bg-foreground/45',
                )}
                style={{ left: m.frame * ppf, width: (m.toFrame - m.frame + 1) * ppf }}
              />
            ) : (
              <button
                key={i}
                type="button"
                title={m.label}
                aria-label={m.label}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => onSeek(m.frame)}
                className={cn(
                  'absolute top-0.5 size-2.5 -translate-x-1/2 rounded-full outline-none ring-offset-1 focus-visible:ring-2 focus-visible:ring-ring',
                  m.kind === 'attached' ? 'bg-primary' : 'bg-foreground/45',
                )}
                style={{ left: (m.frame + 0.5) * ppf }}
              />
            ))}
          </div>
          {span && (
            <div
              className="pointer-events-none absolute inset-y-0 z-[5] border-x-2 border-primary bg-primary/15"
              style={{ left: span.from * ppf, width: (span.to - span.from + 1) * ppf }}
              data-testid="span-band"
            >
              {(['l', 'r'] as const).map((side) => (
                <span
                  key={side}
                  role="slider"
                  aria-label={side === 'l' ? 'Span start' : 'Span end'}
                  aria-valuenow={side === 'l' ? span.from : span.to}
                  data-span-handle={side}
                  className={cn(
                    'pointer-events-auto absolute inset-y-0 flex w-3 cursor-ew-resize items-center justify-center',
                    side === 'l' ? '-left-2' : '-right-2',
                  )}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    edge.current = side;
                  }}
                  onPointerMove={(e) => {
                    if (edge.current !== side) return;
                    const f = snap(frameAt(e), e);
                    onSpan(side === 'l' ? { from: Math.min(f, span.to - 1), to: span.to } : { from: span.from, to: Math.max(f, span.from + 1) });
                  }}
                  onPointerUp={(e) => {
                    edge.current = null;
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
                  }}
                >
                  <span className="h-6 w-1.5 rounded-full bg-primary shadow ring-1 ring-background" />
                </span>
              ))}
            </div>
          )}
          <div className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-primary" style={{ left: (frame + 0.5) * ppf }}>
            <span className="absolute -top-0.5 left-1/2 size-2.5 -translate-x-1/2 rounded-sm bg-primary" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function TimelineSkeleton() {
  return (
    <div className="space-y-2 px-3 py-3" aria-busy="true" aria-label="Loading timeline">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <SearchIcon className="size-3.5" /> Preparing thumbnails…
      </div>
      <div className="h-5 animate-pulse rounded bg-muted" />
      <div className="flex h-14 gap-1">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex-1 animate-pulse rounded-md bg-muted" style={{ animationDelay: `${i * 120}ms` }} />
        ))}
      </div>
    </div>
  );
}
