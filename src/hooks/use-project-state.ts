'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectState } from '@/lib/studio/types';
import { api, ApiError, errMsg } from './api';

const FAST_MS = 1500;
const SLOW_MS = 8000;

/** Polls the project state: fast while a job runs, slowly otherwise, not at all while the tab is hidden. */
export function useProjectState(id: string) {
  const [state, setState] = useState<ProjectState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const runningRef = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inflight = useRef<AbortController | null>(null);
  const tickRef = useRef<() => Promise<void>>(async () => {});

  const refresh = useCallback(() => {
    clearTimeout(timer.current);
    return tickRef.current();
  }, []);

  useEffect(() => {
    let dead = false;
    const schedule = () => {
      clearTimeout(timer.current);
      if (dead) return;
      timer.current = setTimeout(() => void tickRef.current(), runningRef.current ? FAST_MS : SLOW_MS);
    };
    tickRef.current = async () => {
      if (dead) return;
      if (document.hidden) return schedule();
      inflight.current?.abort();
      const ac = new AbortController();
      inflight.current = ac;
      try {
        const next = await api.state(id, ac.signal);
        if (dead) return;
        runningRef.current = next.running;
        setState(next);
        setError(null);
      } catch (e) {
        if (dead || ac.signal.aborted) return;
        if (e instanceof ApiError && e.status === 404) setNotFound(true);
        else setError(errMsg(e));
      }
      schedule();
    };
    const onVisible = () => {
      if (!document.hidden) {
        clearTimeout(timer.current);
        void tickRef.current();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    void tickRef.current();
    return () => {
      dead = true;
      clearTimeout(timer.current);
      inflight.current?.abort();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [id]);

  return { state, error, notFound, refresh };
}
