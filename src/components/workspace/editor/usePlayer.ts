'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** Frame-accurate control of a paused <video>: seeks to the middle of a frame. */
export function usePlayer(fps: number, total: number) {
  const video = useRef<HTMLVideoElement | null>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const frameRef = useRef(0);

  const seek = useCallback(
    (f: number) => {
      const n = Math.min(Math.max(0, Math.round(f)), Math.max(0, total - 1));
      const v = video.current;
      if (v) {
        v.pause();
        v.currentTime = (n + 0.5) / fps;
      }
      frameRef.current = n;
      setFrame(n);
      setPlaying(false);
    },
    [fps, total],
  );

  const toggle = useCallback(() => {
    const v = video.current;
    if (!v) return;
    if (!v.paused) {
      v.pause();
      return;
    }
    if (frameRef.current >= total - 1) v.currentTime = 0.5 / fps;
    void v.play().catch(() => setPlaying(false));
  }, [fps, total]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    v.addEventListener('ended', onPause);
    return () => {
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
      v.removeEventListener('ended', onPause);
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = video.current;
      if (v) {
        const f = Math.min(total - 1, Math.floor(v.currentTime * fps));
        if (f !== frameRef.current) {
          frameRef.current = f;
          setFrame(f);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, fps, total]);

  return { video, frame, playing, seek, toggle };
}

export function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}
