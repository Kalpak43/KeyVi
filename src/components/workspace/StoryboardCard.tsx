'use client';

import { useState } from 'react';
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, ClapperboardIcon, Loader2Icon, MicIcon, MusicIcon, VolumeXIcon } from 'lucide-react';
import type { MessageDTO, Storyboard, StoryboardBeat } from '@/lib/studio/types';
import { Button } from '@/components/ui/button';
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, CarouselViewport } from '@/components/ui/carousel';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/toast';
import { api, errMsg } from '@/hooks/api';
import { useWorkspace } from './context';

/** A planner's storyboard: what the video will show, beat by beat, with Approve & build on the latest one. */
export function StoryboardCard({ m, latest }: { m: MessageDTO; latest: boolean }) {
  const { projectId, state, refresh } = useWorkspace();
  const [busy, setBusy] = useState(false);
  // the frame viewer: the 1-based beat it shows, or null when closed
  const [view, setView] = useState<number | null>(null);
  const sb = m.storyboard as Storyboard;
  const beats = sb.scenes.reduce((n, s) => n + s.beats.length, 0);
  const canApprove = latest && !m.approved && state.agent.available && !state.running;

  async function approve() {
    setBusy(true);
    try {
      await api.approve(projectId, m.id);
      await refresh();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  // frames take the video's shape: tall for a Short, wide for a long video
  const dims = /(\d{3,4})\s*[x×]\s*(\d{3,4})/.exec(sb.format);
  const ratio = dims ? Number(dims[1]) / Number(dims[2]) : 16 / 9;
  const thumbW = ratio < 0.8 ? 72 : ratio > 1.2 ? 136 : 96;
  const drawing = !sb.frames && m.status === 'running';
  const flat = sb.scenes.flatMap((sc, si) => sc.beats.map((b) => ({ b, scene: `Scene ${si + 1} · ${sc.name}` }))).map((x, i) => ({ ...x, n: i + 1, frame: sb.frames?.[i] ?? null }));
  let n = 0;
  return (
    <div className="border bg-card">
      <div className="border-b px-4 py-3">
        <div className="flex items-center gap-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          <ClapperboardIcon className="size-3.5 text-primary" /> Storyboard
        </div>
        <h3 className="mt-1 text-base font-semibold">{sb.title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {sb.format} · about {Math.round(sb.seconds)} s · {sb.scenes.length} scenes, {beats} beats
        </p>
      </div>
      <dl className="grid gap-x-4 gap-y-1 border-b px-4 py-3 text-sm [grid-template-columns:auto_1fr]">
        <dt className="text-muted-foreground">Idea</dt>
        <dd>{sb.idea}</dd>
        <dt className="text-muted-foreground">Look</dt>
        <dd>{sb.look}</dd>
        <dt className="text-muted-foreground">Audio</dt>
        <dd className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1">{sb.narration ? <MicIcon className="size-3.5" /> : <VolumeXIcon className="size-3.5" />}{sb.narration ? 'Narration' : 'No narration'}</span>
          <span className="inline-flex items-center gap-1"><MusicIcon className="size-3.5" />{sb.music ? `Music: ${sb.music}` : 'No music'}{sb.sfx ? ', sound effects' : ''}</span>
        </dd>
      </dl>
      {sb.draftNote && <p className="border-b px-4 py-2 text-xs text-muted-foreground">{sb.draftNote}</p>}
      <ol className="divide-y">
        {sb.scenes.map((s, si) => (
          <li key={si}>
            <div className="bg-muted/50 px-4 py-1.5 text-xs font-medium">
              Scene {si + 1} · {s.name}
            </div>
            <ol className="divide-y">
              {s.beats.map((b, bi) => {
                n++;
                const frame = sb.frames?.[n - 1] ?? null;
                return (
                  <li key={bi} className="grid gap-x-3 px-4 py-2 text-sm" style={{ gridTemplateColumns: `1.25rem ${thumbW}px 1fr` }}>
                    <span className="pt-0.5 text-xs text-muted-foreground tabular-nums">{n}</span>
                    <BeatFrame url={frame} drawing={drawing} width={thumbW} ratio={ratio} label={`Beat ${n}: ${b.picture}`} onOpen={((k) => () => setView(k))(n)} />
                    <div className="space-y-0.5">
                      <p>{b.picture}</p>
                      <p className="text-muted-foreground">→ {b.motion}</p>
                      {b.say && <p className="italic">“{b.say}”</p>}
                      {(b.words || b.sfx) && (
                        <p className="text-xs text-muted-foreground">
                          {b.words ? `On screen: ${b.words}` : ''}
                          {b.words && b.sfx ? ' · ' : ''}
                          {b.sfx ? `Sound: ${b.sfx}` : ''}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3 border-t px-4 py-3">
        {m.approved ? (
          <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <CheckIcon className="size-4 text-primary" /> Approved
          </span>
        ) : latest ? (
          <>
            <Button size="sm" disabled={!canApprove || busy} onClick={() => void approve()}>
              {busy ? <Loader2Icon className="animate-spin" /> : <CheckIcon />} Approve &amp; build
            </Button>
            <span className="text-xs text-muted-foreground">or reply below with what to change</span>
          </>
        ) : (
          <span className="text-xs text-muted-foreground">Replaced by a newer storyboard</span>
        )}
      </div>
      {sb.frames && <FrameViewer beats={flat} view={view} setView={setView} ratio={ratio} />}
    </div>
  );
}

type FlatBeat = { b: StoryboardBeat; scene: string; n: number; frame: string | null };

/** All frames of a storyboard in one viewer: Previous / Next, arrow keys, swipes, and a filmstrip to jump to a beat. */
function FrameViewer({ beats, view, setView, ratio }: { beats: FlatBeat[]; view: number | null; setView: (n: number | null) => void; ratio: number }) {
  const cur = beats[(view ?? 1) - 1];
  const stripW = ratio < 0.8 ? 40 : 72;
  return (
    <Dialog open={view !== null} onOpenChange={(o: boolean) => !o && setView(null)}>
      <DialogContent
        className="flex max-h-[96vh] max-w-[min(96vw,1000px)] flex-col gap-0 p-0 sm:max-w-[min(96vw,1000px)]"
        onKeyDown={(e: React.KeyboardEvent) => {
          if (view === null) return;
          if (e.key === 'ArrowRight' && view < beats.length) setView(view + 1);
          else if (e.key === 'ArrowLeft' && view > 1) setView(view - 1);
          else return;
          e.preventDefault();
        }}
      >
        <DialogTitle className="border-b px-4 py-3 pr-12 text-sm font-medium">
          <span className="tabular-nums">
            {view} / {beats.length}
          </span>
          <span className="ml-2 font-normal text-muted-foreground">{cur?.scene}</span>
        </DialogTitle>
        <Carousel aria-label="Storyboard frames" page={view ?? 1} onPageChange={(p: number) => setView(p)} className="flex min-h-0 items-center border-b">
          <CarouselPrevious aria-label="Previous beat">
            <ChevronLeftIcon />
          </CarouselPrevious>
          <CarouselViewport>
            <CarouselContent>
              {beats.map((x) => (
                <CarouselItem key={x.n} className="flex items-center justify-center py-3">
                  {x.frame ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={x.frame} alt={`Beat ${x.n}: ${x.b.picture}`} className="max-h-[58vh] w-auto border object-contain" />
                  ) : (
                    <div className="flex aspect-[9/16] h-[40vh] items-center justify-center border border-dashed text-xs text-muted-foreground">No frame</div>
                  )}
                </CarouselItem>
              ))}
            </CarouselContent>
          </CarouselViewport>
          <CarouselNext aria-label="Next beat">
            <ChevronRightIcon />
          </CarouselNext>
        </Carousel>
        {cur && (
          <DialogDescription render={<div />} className="space-y-0.5 border-b px-4 py-3 text-sm text-foreground">
            <p>{cur.b.picture}</p>
            <p className="text-muted-foreground">→ {cur.b.motion}</p>
            {cur.b.say && <p className="italic">“{cur.b.say}”</p>}
            {(cur.b.words || cur.b.sfx) && (
              <p className="text-xs text-muted-foreground">
                {cur.b.words ? `On screen: ${cur.b.words}` : ''}
                {cur.b.words && cur.b.sfx ? ' · ' : ''}
                {cur.b.sfx ? `Sound: ${cur.b.sfx}` : ''}
              </p>
            )}
          </DialogDescription>
        )}
        <div className="flex gap-px overflow-x-auto bg-border" role="group" aria-label="All beats">
          {beats.map((x) => (
            <button
              key={x.n}
              type="button"
              aria-label={`Beat ${x.n}`}
              aria-current={x.n === view ? 'true' : undefined}
              onClick={() => setView(x.n)}
              className={cn('relative shrink-0 bg-card outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset', x.n === view ? 'shadow-[inset_0_-2px_0_var(--primary)]' : 'opacity-60 hover:opacity-100')}
              style={{ width: stripW, height: Math.round(stripW / ratio) }}
            >
              {x.frame && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={x.frame} alt="" loading="lazy" className="size-full object-cover" />
              )}
              <span className="absolute top-0.5 left-1 text-[10px] text-white tabular-nums [text-shadow:0_0_3px_black]">{x.n}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** One beat's frame from the silent draft (or a placeholder while it is drawn); a click opens the viewer there. */
function BeatFrame({ url, drawing, width, ratio, label, onOpen }: { url: string | null; drawing: boolean; width: number; ratio: number; label: string; onOpen: () => void }) {
  const box = { width, height: Math.round(width / ratio) };
  if (!url) {
    return <div style={box} className={drawing ? 'animate-pulse border bg-muted' : 'border border-dashed bg-muted/40'} aria-label={drawing ? 'Drawing the frame' : 'No frame'} />;
  }
  return (
    <button type="button" aria-label={`Open the frame of ${label}`} onClick={onOpen} className="block border outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring" style={box}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" loading="lazy" className="size-full object-cover" />
    </button>
  );
}
