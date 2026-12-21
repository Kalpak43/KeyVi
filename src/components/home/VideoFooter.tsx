'use client';

import { PauseIcon, PlayIcon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { KeyViMark } from '@/components/KeyViMark';
import { withBase } from '@/lib/base-path';

const LAUNCH_VIDEO = 'https://kalpak-project-bucket.s3.eu-north-1.amazonaws.com/keyvi.mp4';

/** Footer over a faded, silent loop cut from the launch video; the button plays the whole thing with sound. */
export function VideoFooter() {
  const loop = useRef<HTMLVideoElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);

  // only load and play the loop while the footer is on screen, and never for reduced motion
  useEffect(() => {
    const v = loop.current;
    if (!v || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) void v.play().catch(() => {});
      else v.pause();
    });
    io.observe(v);
    return () => io.disconnect();
  }, []);

  // however the player closes (Esc, backdrop, the X), stop the sound
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    const stop = () => player.current?.pause();
    d.addEventListener('close', stop);
    return () => d.removeEventListener('close', stop);
  }, []);

  const open = () => {
    dialog.current?.showModal();
    void player.current?.play().catch(() => {});
  };
  const close = () => {
    player.current?.pause();
    dialog.current?.close();
  };

  return (
    <footer className="relative isolate overflow-hidden">
      <video
        ref={loop}
        src={withBase('/media/keyvi-loop.mp4')}
        poster={withBase('/media/keyvi-loop.jpg')}
        muted
        loop
        playsInline
        preload="none"
        aria-hidden="true"
        className="absolute inset-0 -z-10 size-full object-cover opacity-[0.14] grayscale [mask-image:linear-gradient(to_bottom,transparent,black_30%,black_65%,transparent),linear-gradient(to_right,transparent,black_25%,black_75%,transparent)] [mask-composite:intersect] dark:opacity-[0.18]"
      />
      {/* the mask fades the loop out on all four sides; no overlays */}

      <div className="mx-auto flex max-w-6xl flex-col items-center px-4 pt-28 pb-10 text-center sm:px-6">
        <KeyViMark className="size-12 shadow-sm" />
        <p className="mt-6 text-4xl font-semibold tracking-tight sm:text-5xl">Made with KeyVi.</p>
        <p className="mt-3 text-muted-foreground">Even our launch video.</p>
        <button
          type="button"
          onClick={open}
          className="group mt-8 inline-flex h-11 items-center gap-3 border bg-background/70 pr-5 pl-1.5 text-sm font-medium backdrop-blur transition-colors hover:bg-background"
        >
          <span className="flex size-8 items-center justify-center bg-primary text-primary-foreground transition-transform group-hover:scale-105">
            <PlayIcon className="size-3.5 fill-current" />
          </span>
          Watch it
          <span className="font-mono text-xs text-muted-foreground">0:59</span>
        </button>

        <div className="mt-24 flex w-full items-center justify-between border-t pt-5 text-xs text-muted-foreground">
          <span>KeyVi</span>
          <a href="https://kalpak.fyi" className="transition-colors hover:text-foreground">
            kalpak.fyi
          </a>
        </div>
      </div>

      <dialog
        ref={dialog}
        onClick={(e) => e.target === e.currentTarget && close()}
        aria-label="KeyVi launch video"
        className="m-auto w-[min(92vw,1100px)] overflow-visible bg-transparent p-0 backdrop:bg-black/80 backdrop:backdrop-blur-sm"
      >
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className="absolute -top-11 right-0 flex size-9 items-center justify-center text-white/80 transition-colors hover:text-white"
        >
          <XIcon className="size-5" />
        </button>
        {/* muted, with no volume control: play/pause on click and a seekable progress bar */}
        <div className="group relative bg-black">
          <video
            ref={player}
            src={LAUNCH_VIDEO}
            muted
            playsInline
            preload="none"
            onClick={() => {
              const v = player.current;
              if (v) void (v.paused ? v.play().catch(() => {}) : v.pause());
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onTimeUpdate={(e) => setProgress(e.currentTarget.currentTime / (e.currentTarget.duration || 1))}
            className="aspect-video w-full cursor-pointer"
          />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            {!playing && (
              <span className="flex size-14 items-center justify-center bg-primary text-primary-foreground">
                <PlayIcon className="size-5 fill-current" />
              </span>
            )}
          </div>
          <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-black/70 to-transparent px-3 pt-6 pb-2.5 opacity-0 transition-opacity group-hover:opacity-100">
            <button
              type="button"
              aria-label={playing ? 'Pause' : 'Play'}
              onClick={() => {
                const v = player.current;
                if (v) void (v.paused ? v.play().catch(() => {}) : v.pause());
              }}
              className="text-white"
            >
              {playing ? <PauseIcon className="size-4 fill-current" /> : <PlayIcon className="size-4 fill-current" />}
            </button>
            <div
              role="slider"
              aria-label="Seek"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
              tabIndex={0}
              onClick={(e) => {
                const v = player.current;
                const r = e.currentTarget.getBoundingClientRect();
                if (v && v.duration) v.currentTime = ((e.clientX - r.left) / r.width) * v.duration;
              }}
              onKeyDown={(e) => {
                const v = player.current;
                if (!v) return;
                if (e.key === 'ArrowRight') v.currentTime += 5;
                if (e.key === 'ArrowLeft') v.currentTime -= 5;
              }}
              className="relative h-1.5 flex-1 cursor-pointer bg-white/25"
            >
              <div className="absolute inset-y-0 left-0 bg-primary" style={{ width: `${progress * 100}%` }} />
            </div>
          </div>
        </div>
      </dialog>
    </footer>
  );
}
