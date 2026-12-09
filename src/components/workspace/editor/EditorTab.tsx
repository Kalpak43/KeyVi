'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircleIcon, BetweenHorizontalStartIcon, FilmIcon, BoxSelectIcon, GanttChartIcon, LayoutGridIcon, Loader2Icon, MaximizeIcon, RefreshCwIcon } from 'lucide-react';
import type { Timeline, VersionDTO } from '@/lib/studio/types';
import { api, errMsg } from '@/hooks/api';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Toggle, ToggleGroup } from '@/components/ui/toggle';
import { timecode } from '@/components/time';
import { Empty } from '../Empty';
import { useWorkspace } from '../context';
import { fitRect, currentSlide, slideLabel, type Region, type Span } from './geometry';
import { SelectionOverlay, type Marked } from './SelectionOverlay';
import { useApplyVolume, useVolume, VolumeControl } from './volume';
import { SlideStrip } from './SlideStrip';
import { TimelineSkeleton, TimelineTrack, type Marker } from './Timeline';
import { Transport } from './Transport';
import { useElementSize, usePlayer } from './usePlayer';

export function useTimeline(projectId: string, number: number, enabled: boolean) {
  const [res, setRes] = useState<{ key: string; tl: Timeline | null; error: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = `${number}:${attempt}`;
  useEffect(() => {
    if (!enabled) return;
    const ac = new AbortController();
    api
      .timeline(projectId, number, ac.signal)
      .then((tl) => setRes({ key, tl, error: null }))
      .catch((e: unknown) => !ac.signal.aborted && setRes({ key, tl: null, error: errMsg(e) }));
    return () => ac.abort();
  }, [projectId, number, enabled, key]);
  const fresh = res?.key === key ? res : null;
  return { tl: fresh?.tl ?? null, error: fresh?.error ?? null, retry: () => setAttempt((a) => a + 1) };
}

export function EditorTab({ v }: { v: VersionDTO }) {
  if (v.status !== 'rendered' || !v.videoUrl || !v.result) {
    return (
      <Empty icon={v.status === 'rendering' ? <Loader2Icon className="size-6 animate-spin" /> : <FilmIcon className="size-6" />}>
        {v.status === 'rendering' ? 'This version is still rendering.' : 'Only rendered versions can be edited frame by frame.'}
      </Empty>
    );
  }
  return <Editor key={v.number} v={v} videoUrl={v.videoUrl} result={v.result} />;
}

function Editor({ v, videoUrl, result }: { v: VersionDTO; videoUrl: string; result: NonNullable<VersionDTO['result']> }) {
  const { projectId, state, annotations, addAnnotation, highlight, clearHighlight } = useWorkspace();
  const { tl, error, retry } = useTimeline(projectId, v.number, true);
  const fps = tl?.fps ?? result.fps;
  const total = tl?.totalFrames ?? result.frames;
  const width = tl?.width ?? result.width;
  const height = tl?.height ?? result.height;

  const { video, frame, playing, seek, toggle } = usePlayer(fps, total);
  const [vol, setVol] = useVolume();
  useApplyVolume(video, vol);
  const [mode, setMode] = useState<'frame' | 'region'>('region');
  const [sel, setSel] = useState<Region | null>(null);
  const [spanMode, setSpanMode] = useState(false);
  const [span, setSpan] = useState<Span | null>(null);
  const [view, setView] = useState<'timeline' | 'slides'>('timeline');
  const [videoError, setVideoError] = useState(false);
  const [stageRef, stageSize] = useElementSize<HTMLDivElement>();
  const box = fitRect(stageSize.width, stageSize.height, width, height);

  // open on the frame a chip in the conversation points at
  const myHighlight = highlight && highlight.version === v.number ? highlight : null;
  // a span chip re-shows its span (and region) on the timeline
  const [seenNonce, setSeenNonce] = useState<number | null>(null);
  if (myHighlight && myHighlight.nonce !== seenNonce) {
    setSeenNonce(myHighlight.nonce);
    setSpan(myHighlight.toFrame != null ? { from: myHighlight.frame, to: myHighlight.toFrame } : null);
  }
  const seekRef = useRef(seek);
  useEffect(() => {
    seekRef.current = seek;
  }, [seek]);
  useEffect(() => {
    if (!myHighlight) return;
    const go = () => seekRef.current(myHighlight.frame);
    const el = video.current;
    if (el && el.readyState >= 1) go();
    else el?.addEventListener('loadedmetadata', go, { once: true });
    return () => el?.removeEventListener('loadedmetadata', go);
  }, [myHighlight?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const highlightFrame = useRef<number | null>(null);
  const hf = myHighlight?.frame ?? null;
  const reached = useRef(false);
  useEffect(() => {
    highlightFrame.current = hf;
    reached.current = false;
  }, [hf, myHighlight?.nonce]);
  useEffect(() => {
    if (highlightFrame.current === null || myHighlight?.toFrame != null) return;
    if (frame === highlightFrame.current) reached.current = true;
    else if (reached.current) clearHighlight();
  }, [frame, clearHighlight]); // eslint-disable-line react-hooks/exhaustive-deps

  const step = useCallback((d: number) => seek(frame + d), [seek, frame]);
  const jumpSlide = useCallback(
    (dir: -1 | 1) => {
      if (!tl) return;
      const starts = tl.slides.map((s) => s.holdStart);
      const target = dir === 1 ? starts.find((s) => s > frame) : [...starts].reverse().find((s) => s < frame);
      seek(target ?? (dir === 1 ? total - 1 : 0));
    },
    [tl, frame, seek, total],
  );

  const add = (region: Region | null) => {
    addAnnotation({ version: v.number, frame, region });
    setSel(null);
  };

  const reviseSpan = () => {
    if (!span) return;
    addAnnotation({ version: v.number, frame: span.from, toFrame: span.to, region: sel });
    setSel(null);
    setSpan(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable || t.closest('[role="listbox"],[role="menu"],[role="dialog"]'))) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowLeft') seek(frame - (e.shiftKey ? 10 : 1));
      else if (e.key === 'ArrowRight') seek(frame + (e.shiftKey ? 10 : 1));
      else if (e.key === ' ') toggle();
      else if (e.key === 'Escape') {
        setSel(null);
        setSpan(null);
        clearHighlight();
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [frame, seek, toggle, clearHighlight]);

  const marked: Marked[] = useMemo(
    () => annotations.flatMap((a, i) => (a.version === v.number && frame >= a.frame && frame <= (a.toFrame ?? a.frame) ? [{ n: i + 1, region: a.region }] : [])),
    [annotations, v.number, frame],
  );
  const markers: Marker[] = useMemo(() => {
    const out: Marker[] = [];
    annotations.forEach((a, i) => a.version === v.number && out.push({ frame: a.frame, toFrame: a.toFrame, kind: 'attached', label: a.toFrame != null ? `Annotation ${i + 1} (span ${a.frame}–${a.toFrame})` : `Annotation ${i + 1} (frame ${a.frame})` }));
    for (const m of state.messages)
      for (const a of m.annotations ?? []) if (a.version === v.number) out.push({ frame: a.frame, toFrame: a.toFrame, kind: 'past', label: `Earlier request: ${m.text.slice(0, 60)}` });
    return out;
  }, [annotations, state.messages, v.number]);

  const showHighlight = myHighlight && frame >= myHighlight.frame && frame <= (myHighlight.toFrame ?? myHighlight.frame) ? myHighlight.region : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="no-scrollbar flex h-11 shrink-0 items-stretch justify-between overflow-x-auto border-b">
        <div className="flex shrink-0 items-stretch">
        <ToggleGroup
          size="sm"
          joined
          className="items-stretch"
          deselectable={false}
          value={[mode]}
          onValueChange={(vals) => {
            const next = vals[0];
            if (next === 'frame' || next === 'region') setMode(next);
          }}
          aria-label="Selection mode"
        >
          <Toggle value="frame" className="h-full rounded-none border-0 border-r border-border px-3 focus-visible:ring-inset sm:px-4 data-pressed:text-foreground data-pressed:shadow-[inset_0_-2px_0_var(--primary)]"><MaximizeIcon aria-hidden /> <span className="hidden sm:inline">Whole frame</span><span className="sm:hidden">Frame</span></Toggle>
          <Toggle value="region" className="h-full rounded-none border-0 border-r border-border px-3 focus-visible:ring-inset sm:px-4 data-pressed:text-foreground data-pressed:shadow-[inset_0_-2px_0_var(--primary)]"><BoxSelectIcon aria-hidden /> Region</Toggle>
        </ToggleGroup>
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={spanMode}
          title="Span mode: drag anywhere on the timeline to select a stretch of time"
          onClick={() => setSpanMode((m) => !m)}
          className={cn('h-full rounded-none border-0 border-r border-border px-3 focus-visible:ring-inset sm:px-4', spanMode && 'bg-muted text-foreground shadow-[inset_0_-2px_0_var(--primary)]')}
        >
          <BetweenHorizontalStartIcon /> Span
        </Button>
        </div>
        <div className="flex shrink-0 items-center gap-3 px-3 text-xs whitespace-nowrap text-muted-foreground tabular-nums sm:px-4" aria-live="off">
          <span>
            Frame <b className="font-semibold text-foreground">{frame}</b> / {total - 1}
          </span>
          <span className="hidden sm:inline">{timecode(frame, fps)}</span>
          {tl && <span className="hidden min-w-24 text-foreground lg:inline">{slideLabel(tl, frame)}</span>}
        </div>
      </div>

      <div ref={stageRef} className="relative min-h-0 flex-1 bg-muted/40">
        <div className="absolute overflow-hidden rounded-md bg-black shadow-sm ring-1 ring-foreground/10" style={box}>
          <video
            ref={video}
            src={videoUrl}
            playsInline
            preload="auto"
            onError={() => setVideoError(true)}
            className="h-full w-full"
            onLoadedMetadata={(e) => {
              e.currentTarget.currentTime = 0.5 / fps;
            }}
          />
          {!videoError && (
            <SelectionOverlay mode={mode} sel={sel} onSel={setSel} onAdd={add} marked={marked} highlight={showHighlight} />
          )}
          {videoError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-white/80">
              <AlertCircleIcon className="size-5" /> Could not load the video.
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 border-t bg-background">
        <div className="no-scrollbar flex h-11 items-stretch justify-between overflow-x-auto border-b">
          <Transport playing={playing} onToggle={toggle} onStep={step} onSlide={jumpSlide} />
          <VolumeControl value={vol} onChange={setVol} />
          <ToggleGroup
            size="sm"
            joined
            className="shrink-0 items-stretch"
            deselectable={false}
            value={[view]}
            onValueChange={(vals) => {
              const next = vals[0];
              if (next === 'timeline' || next === 'slides') setView(next);
            }}
            aria-label="Timeline view"
          >
            <Toggle value="timeline" className="h-full rounded-none border-0 border-l border-border px-3 focus-visible:ring-inset sm:px-4 data-pressed:text-foreground data-pressed:shadow-[inset_0_-2px_0_var(--primary)]"><GanttChartIcon aria-hidden /> <span className="hidden sm:inline">Timeline</span></Toggle>
            <Toggle value="slides" className="h-full rounded-none border-0 border-l border-border px-3 focus-visible:ring-inset sm:px-4 data-pressed:text-foreground data-pressed:shadow-[inset_0_-2px_0_var(--primary)]"><LayoutGridIcon aria-hidden /> <span className="hidden sm:inline">Keyframes</span></Toggle>
          </ToggleGroup>
        </div>
        {error ? (
          <div className="flex items-center gap-3 px-4 py-6 text-sm text-muted-foreground">
            <AlertCircleIcon className="size-4 text-destructive" /> Could not load the timeline: {error}
            <Button size="sm" variant="outline" onClick={retry}>
              <RefreshCwIcon /> Retry
            </Button>
          </div>
        ) : !tl ? (
          <TimelineSkeleton />
        ) : view === 'timeline' ? (
          <TimelineTrack tl={tl} frame={frame} onSeek={seek} markers={markers} span={span} onSpan={setSpan} spanMode={spanMode} onReviseSpan={reviseSpan} />
        ) : (
          <SlideStrip tl={tl} current={currentSlide(tl, frame)} onSeek={seek} />
        )}
      </div>
    </div>
  );
}
