'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, ClapperboardIcon, Loader2Icon, MicIcon, MusicIcon, SquareDashedMousePointerIcon, VolumeXIcon, ZoomInIcon, ZoomOutIcon } from 'lucide-react';
import type { MessageDTO, Storyboard } from '@/lib/studio/types';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useWorkspace } from './context';
import { SelectionOverlay, type Marked } from './editor/SelectionOverlay';
import type { Region } from './editor/geometry';
import { useApprove } from './StoryboardCard';

const ZOOM_MIN = 0.25;
const ZOOM_MAX = 6;
const cell = 'h-full rounded-none border-0 border-r border-border shadow-none focus-visible:ring-inset';

/** Flattened beats with their 1-based number, scene name and frame. */
export function beatsOf(sb: Storyboard) {
  return sb.scenes
    .flatMap((sc, si) => sc.beats.map((b) => ({ b, scene: `Scene ${si + 1} · ${sc.name}` })))
    .map((x, i) => ({ ...x, n: i + 1, frame: sb.frames?.[i] ?? null }));
}

/** The storyboard in the right panel: one frame at a time, zoomable, with region marking for revisions. */
export function StoryboardPanel() {
  const { state, sbView, openStoryboard, beatMarks, addBeatMark } = useWorkspace();
  const boards = state.messages.filter((m) => m.kind === 'storyboard' && m.storyboard);
  const latest = boards.at(-1);
  const msg = boards.find((m) => m.id === sbView.storyboard) ?? latest;
  if (!msg?.storyboard) return null;
  return <Panel key={msg.id} m={msg} sb={msg.storyboard} isLatest={msg.id === latest?.id} beat={sbView.beat} setBeat={(n) => openStoryboard(n)} beatMarks={beatMarks} addBeatMark={addBeatMark} showLatest={() => openStoryboard(1, null)} />;
}

function Panel({
  m,
  sb,
  isLatest,
  beat,
  setBeat,
  beatMarks,
  addBeatMark,
  showLatest,
}: {
  m: MessageDTO;
  sb: Storyboard;
  isLatest: boolean;
  beat: number;
  setBeat: (n: number) => void;
  beatMarks: ReturnType<typeof useWorkspace>['beatMarks'];
  addBeatMark: ReturnType<typeof useWorkspace>['addBeatMark'];
  showLatest: () => void;
}) {
  const beats = beatsOf(sb);
  const n = Math.min(Math.max(1, beat), beats.length);
  const cur = beats[n - 1];
  const { canApprove, busy, approve } = useApprove(m, isLatest);
  const drawing = !sb.frames && m.status === 'running';

  // zoom: 'fit' scales the frame to the stage; a number is a factor of the frame's own pixels
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const stageRef = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<Region | null>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setStage({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = natural && stage.w ? Math.max(ZOOM_MIN, Math.min((stage.w - 48) / natural.w, (stage.h - 48) / natural.h)) : 1;
  const scale = zoom === 'fit' ? fit : zoom;
  const zoomBy = (f: number) => setZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(scale * f * 100) / 100)));
  const go = (k: number) => {
    setSel(null);
    setBeat(Math.min(beats.length, Math.max(1, k)));
  };

  // keys: arrows step through beats, + / - / 0 zoom (not while typing in the composer)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input, textarea, [contenteditable=true], [role=dialog], [role=menu]') || e.metaKey || e.ctrlKey || e.altKey)) return;
      if (e.key === 'ArrowRight') go(n + 1);
      else if (e.key === 'ArrowLeft') go(n - 1);
      else if (e.key === '+' || e.key === '=') zoomBy(1.25);
      else if (e.key === '-') zoomBy(0.8);
      else if (e.key === '0') setZoom('fit');
      else if (e.key === 'Escape') setSel(null);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const marked: Marked[] = beatMarks.map((b, i) => ({ ...b, i })).filter((b) => b.storyboard === m.id && b.beat === n).map((b) => ({ n: b.i + 1, region: b.region }));
  const markedBeats = new Set(beatMarks.filter((b) => b.storyboard === m.id).map((b) => b.beat));
  const w = natural ? Math.round(natural.w * scale) : undefined;
  const h = natural ? Math.round(natural.h * scale) : undefined;

  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="no-scrollbar flex h-12 shrink-0 items-stretch overflow-x-auto border-b *:shrink-0">
        <div className="hidden min-w-0 shrink items-center gap-2 border-r px-4 text-sm md:flex">
          <ClapperboardIcon className="size-4 shrink-0 text-primary" />
          <span className="truncate font-medium">{sb.title}</span>
        </div>
        <Button variant="ghost" size="icon" aria-label="Previous beat" className={cn(cell, 'w-10')} disabled={n <= 1} onClick={() => go(n - 1)}>
          <ChevronLeftIcon />
        </Button>
        <span className="flex items-center border-r px-3 text-sm tabular-nums" aria-live="polite">
          {n} / {beats.length}
        </span>
        <Button variant="ghost" size="icon" aria-label="Next beat" className={cn(cell, 'w-10')} disabled={n >= beats.length} onClick={() => go(n + 1)}>
          <ChevronRightIcon />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Zoom out" className={cn(cell, 'w-10 max-sm:hidden')} disabled={!natural || scale <= ZOOM_MIN} onClick={() => zoomBy(0.8)}>
          <ZoomOutIcon />
        </Button>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="ghost" size="sm" aria-label={zoom === 'fit' ? 'Fitted to the panel: show at 100%' : 'Fit to the panel'} className={cn(cell, 'w-16 px-0 tabular-nums max-sm:hidden', zoom === 'fit' && 'bg-muted shadow-[inset_0_-2px_0_var(--primary)]')} disabled={!natural} onClick={() => setZoom(zoom === 'fit' ? 1 : 'fit')}>
                {zoom === 'fit' ? 'Fit' : `${Math.round(scale * 100)}%`}
              </Button>
            }
          />
          <TooltipContent>{zoom === 'fit' ? 'Show at 100% (0 fits again)' : 'Fit to the panel (0)'}</TooltipContent>
        </Tooltip>
        <Button variant="ghost" size="icon" aria-label="Zoom in" className={cn(cell, 'w-10 max-sm:hidden')} disabled={!natural || scale >= ZOOM_MAX} onClick={() => zoomBy(1.25)}>
          <ZoomInIcon />
        </Button>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="ghost" size="sm" className={cn(cell, 'px-3')} disabled={!cur?.frame} onClick={() => cur?.frame && addBeatMark({ storyboard: m.id, beat: n, region: null, url: cur.frame })}>
                <SquareDashedMousePointerIcon /> <span className="hidden xl:inline">Mark frame</span>
              </Button>
            }
          />
          <TooltipContent>Attach this whole frame to your message (or drag a box on it to mark a region)</TooltipContent>
        </Tooltip>
        <div className="ml-auto flex items-center gap-3 border-l px-3 whitespace-nowrap">
          {!isLatest ? (
            <button type="button" onClick={showLatest} className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
              Older storyboard · show the latest
            </button>
          ) : m.approved ? (
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <CheckIcon className="size-4 text-primary" /> Approved
            </span>
          ) : drawing ? (
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" /> Drawing frames…
            </span>
          ) : (
            <Button size="sm" disabled={!canApprove || busy} onClick={() => void approve()}>
              {busy ? <Loader2Icon className="animate-spin" /> : <CheckIcon />} Approve<span className="hidden sm:inline"> &amp; build</span>
            </Button>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div
          ref={stageRef}
          className="relative min-h-0 min-w-0 flex-1 overflow-auto bg-muted/40"
          onWheel={(e) => {
            if (!(e.ctrlKey || e.metaKey) || !natural) return;
            e.preventDefault();
            zoomBy(e.deltaY < 0 ? 1.1 : 0.9);
          }}
        >
          <div className="flex min-h-full min-w-full items-center justify-center p-6" style={w && h ? { width: Math.max(stage.w, w + 48), height: Math.max(stage.h, h + 48) } : undefined}>
            {cur?.frame ? (
              <div className="relative shrink-0 border shadow-lg" style={w && h ? { width: w, height: h } : undefined}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  key={cur.frame}
                  src={cur.frame}
                  alt={`Beat ${n}: ${cur.b.picture}`}
                  draggable={false}
                  onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                  className={cn('block select-none', w ? 'size-full' : 'max-h-[60vh]')}
                />
                <SelectionOverlay
                  mode="region"
                  sel={sel}
                  onSel={setSel}
                  onAdd={(region) => {
                    addBeatMark({ storyboard: m.id, beat: n, region, url: cur.frame! });
                    setSel(null);
                  }}
                  marked={marked}
                  highlight={undefined}
                />
              </div>
            ) : (
              <div className={cn('flex aspect-[9/16] h-[60%] items-center justify-center border text-sm text-muted-foreground', drawing ? 'animate-pulse bg-muted' : 'border-dashed')}>
                {drawing ? 'Drawing the frame…' : 'No frame for this beat'}
              </div>
            )}
          </div>
        </div>

        <aside className="scroll-fade-y max-h-[40%] w-full shrink-0 overflow-y-auto border-t text-sm md:max-h-none md:w-72 md:border-t-0 md:border-l xl:w-80">
          <div className="space-y-1 border-b px-4 py-3">
            <p className="text-xs text-muted-foreground">
              Beat {n} · {cur?.scene}
            </p>
            {cur && (
              <>
                <p>{cur.b.picture}</p>
                <p className="text-muted-foreground">→ {cur.b.motion}</p>
                {cur.b.say && <p className="italic">“{cur.b.say}”</p>}
                {cur.b.words && <p className="text-xs text-muted-foreground">On screen: {cur.b.words}</p>}
                {cur.b.sfx && <p className="text-xs text-muted-foreground">Sound: {cur.b.sfx}</p>}
              </>
            )}
          </div>
          <dl className="space-y-2 px-4 py-3">
            <div>
              <dt className="text-xs text-muted-foreground">Idea</dt>
              <dd>{sb.idea}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Look</dt>
              <dd>{sb.look}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Format</dt>
              <dd>
                {sb.format} · about {Math.round(sb.seconds)} s · {sb.scenes.length} scenes, {beats.length} beats
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Audio</dt>
              <dd className="flex flex-wrap gap-x-3">
                <span className="inline-flex items-center gap-1">{sb.narration ? <MicIcon className="size-3.5" /> : <VolumeXIcon className="size-3.5" />}{sb.narration ? 'Narration' : 'No narration'}</span>
                <span className="inline-flex items-center gap-1"><MusicIcon className="size-3.5" />{sb.music ? `Music: ${sb.music}` : 'No music'}{sb.sfx ? ', effects' : ''}</span>
              </dd>
            </div>
            {sb.draftNote && <p className="text-xs text-muted-foreground">{sb.draftNote}</p>}
          </dl>
          <p className="border-t px-4 py-3 text-xs text-muted-foreground">
            Drag a box on the frame and press Revise, or Mark frame, then say what to change in the message box. ← → step through beats; + − 0 zoom (Ctrl/⌘ + scroll too).
          </p>
        </aside>
      </div>

      <div className="scroll-fade-x flex shrink-0 gap-px overflow-x-auto border-t bg-border" role="group" aria-label="All beats">
        {beats.map((x) => (
          <button
            key={x.n}
            type="button"
            aria-label={`Beat ${x.n}`}
            aria-current={x.n === n ? 'true' : undefined}
            onClick={() => go(x.n)}
            className={cn('relative h-24 shrink-0 bg-card outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset', x.n === n ? 'shadow-[inset_0_-3px_0_var(--primary)]' : 'opacity-60 hover:opacity-100')}
            style={{ aspectRatio: natural ? `${natural.w} / ${natural.h}` : '9 / 16' }}
          >
            {x.frame ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={x.frame} alt="" loading="lazy" className="size-full object-cover" />
            ) : (
              <span className={cn('block size-full', drawing && 'animate-pulse bg-muted')} />
            )}
            <span className="absolute top-0.5 left-1 text-[10px] text-white tabular-nums [text-shadow:0_0_3px_black]">{x.n}</span>
            {markedBeats.has(x.n) && <span aria-label="marked" className="absolute top-1 right-1 size-2 bg-primary" />}
          </button>
        ))}
        <span className="min-w-4 flex-1 bg-card" />
      </div>
    </div>
  );
}
