'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DownloadIcon, GaugeIcon, MaximizeIcon, MinimizeIcon, PauseIcon, PlayIcon, Repeat1Icon, RepeatIcon } from 'lucide-react';
import type { Timeline } from '@/lib/studio/types';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { timecode } from '@/components/time';
import { cn } from '@/lib/utils';
import { fitRect } from './editor/geometry';
import { useElementSize, usePlayer } from './editor/usePlayer';
import { useApplyVolume, useVolume, VolumeControl } from './editor/volume';

const SPEEDS = [0.25, 0.5, 1, 1.5, 2];

function Tip({ label, children }: { label: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Themed player with frame-accurate seeking (shares usePlayer with the editor). Fits its box, letterboxed. */
export function VideoPlayer({
  src,
  fps,
  frames,
  width,
  height,
  downloadName,
  timeline,
  className,
}: {
  src: string;
  fps: number;
  frames: number;
  width: number;
  height: number;
  downloadName: string;
  timeline?: Timeline | null;
  className?: string;
}) {
  const { video, frame, playing, seek, toggle } = usePlayer(fps, frames);
  const [areaRef, area] = useElementSize<HTMLDivElement>();
  const root = useRef<HTMLDivElement | null>(null);
  const [loop, setLoop] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [full, setFull] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const box = fitRect(area.width, area.height, width, height);
  const [vol, setVol] = useVolume();
  useApplyVolume(video, vol);

  useEffect(() => {
    const el = root.current?.querySelector('video');
    if (el) el.playbackRate = speed;
  }, [speed]);
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === root.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const toggleFull = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen?.();
  }, []);

  const atEdge = !playing && (frame === 0 || frame >= frames - 1);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === ' ' || k === 'k') toggle();
    else if (e.key === 'ArrowLeft') seek(frame - (e.shiftKey ? 10 : 1));
    else if (e.key === 'ArrowRight') seek(frame + (e.shiftKey ? 10 : 1));
    else if (k === 'f') toggleFull();
    else if (k === 'l') setLoop((l) => !l);
    else if (k === 'm') setVol({ ...vol, muted: !(vol.muted || vol.volume === 0), volume: vol.volume || 1 });
    else return;
    e.preventDefault();
  }

  const ticks = timeline?.slides.map((s) => s.clipStart).filter((f) => f > 0 && f < frames) ?? [];
  const last = Math.max(1, frames - 1);

  return (
    <div
      ref={root}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className={cn('group/player relative flex min-h-0 flex-col overflow-hidden bg-black outline-none focus-visible:ring-3 focus-visible:ring-ring/50', full ? 'h-screen w-screen' : 'border-b', className)}
    >
      <div
        ref={areaRef}
        className="relative min-h-0 flex-1"
        style={full ? undefined : { aspectRatio: `${width} / ${height}`, maxHeight: 'calc(100vh - 21rem)', minHeight: 200 }}
      >
        <div className="absolute overflow-hidden" style={box}>
          <video
            ref={video}
            src={src}
            loop={loop}
            playsInline
            preload="auto"
            className="h-full w-full cursor-pointer"
            onClick={toggle}
            onError={() => setFailed(true)}
            onLoadedMetadata={(e) => {
              e.currentTarget.currentTime = 0.5 / fps;
              setReady(true);
            }}
          />
          {failed && <div className="absolute inset-0 flex items-center justify-center text-sm text-white/80">Could not load the video.</div>}
          {atEdge && ready && !failed && (
            <button
              type="button"
              aria-label="Play"
              onClick={toggle}
              className="absolute top-1/2 left-1/2 flex size-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-background/80 text-foreground shadow-lg ring-1 ring-foreground/10 backdrop-blur transition-transform hover:scale-105"
            >
              <PlayIcon className="size-7 translate-x-0.5" />
            </button>
          )}
        </div>
      </div>

      <div
        className={cn(
          'flex shrink-0 flex-col gap-1 border-t border-foreground/10 bg-background px-3 pt-2 pb-1.5 text-foreground transition-opacity',
          playing && 'opacity-0 group-hover/player:opacity-100 group-focus-within/player:opacity-100',
          full && 'absolute inset-x-0 bottom-0 border-0 bg-background/85 backdrop-blur',
        )}
      >
        <div className="relative flex h-4 items-center">
          {ticks.map((f) => (
            <span key={f} aria-hidden className="pointer-events-none absolute top-1/2 z-10 h-2.5 w-px -translate-y-1/2 bg-foreground/50" style={{ left: `calc(${(f / last) * 100}% )` }} />
          ))}
          <Slider
            aria-label="Seek"
            min={0}
            max={last}
            step={1}
            value={Math.min(frame, last)}
            onValueChange={(v) => seek(Array.isArray(v) ? v[0] : v)}
          />
        </div>
        <div className="flex items-center gap-1">
          <Tip label={playing ? 'Pause (Space)' : 'Play (Space)'}>
            <Button size="icon-sm" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
              {playing ? <PauseIcon /> : <PlayIcon />}
            </Button>
          </Tip>
          <span className="ml-1 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
            <b className="font-medium text-foreground">{timecode(frame, fps)}</b> / {timecode(frames, fps)}
            <span className="mx-1.5">·</span>
            frame <b className="font-medium text-foreground">{frame}</b> / {frames - 1}
          </span>
          <div className="ml-auto flex items-center gap-0.5">
            <VolumeControl value={vol} onChange={setVol} />
            <Tip label={loop ? 'Loop on (L)' : 'Loop (L)'}>
              <Button variant={loop ? 'secondary' : 'ghost'} size="icon-sm" aria-label="Loop" aria-pressed={loop} onClick={() => setLoop((l) => !l)}>
                {loop ? <Repeat1Icon /> : <RepeatIcon />}
              </Button>
            </Tip>
            <div className="relative">
              <Tip label="Playback speed">
                <Button variant="ghost" size="sm" aria-label="Playback speed" aria-haspopup="menu" aria-expanded={speedOpen} onClick={() => setSpeedOpen((o) => !o)} className="px-1.5 tabular-nums">
                  <GaugeIcon /> {speed}×
                </Button>
              </Tip>
              {speedOpen && (
                <ul role="menu" className="absolute right-0 bottom-full z-20 mb-1 min-w-20 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
                  {SPEEDS.map((s) => (
                    <li key={s} role="none">
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={s === speed}
                        onClick={() => (setSpeed(s), setSpeedOpen(false))}
                        className={cn('w-full rounded-md px-2 py-1 text-left text-sm tabular-nums hover:bg-accent', s === speed && 'font-semibold text-primary')}
                      >
                        {s}×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Tip label="Download">
              <a
                href={src}
                download={downloadName}
                target="_blank"
                rel="noreferrer"
                aria-label="Download video"
                className="inline-flex size-7 items-center justify-center rounded-lg text-foreground hover:bg-muted"
              >
                <DownloadIcon className="size-4" />
              </a>
            </Tip>
            <Tip label={full ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}>
              <Button variant="ghost" size="icon-sm" aria-label={full ? 'Exit fullscreen' : 'Fullscreen'} onClick={toggleFull}>
                {full ? <MinimizeIcon /> : <MaximizeIcon />}
              </Button>
            </Tip>
          </div>
        </div>
      </div>
    </div>
  );
}
