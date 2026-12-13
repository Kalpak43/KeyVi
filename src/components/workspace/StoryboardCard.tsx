'use client';

import { useState } from 'react';
import { CheckIcon, ClapperboardIcon, Loader2Icon, PanelRightOpenIcon } from 'lucide-react';
import type { MessageDTO, Storyboard } from '@/lib/studio/types';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { api, errMsg } from '@/hooks/api';
import { cn } from '@/lib/utils';
import { useWorkspace } from './context';
import { useRequestOptions } from '@/components/RequestToggles';

/** Approving a storyboard (the latest one, once, while nothing runs). */
export function useApprove(m: MessageDTO, latest: boolean) {
  const { projectId, state, refresh } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [options] = useRequestOptions();
  const canApprove = latest && !m.approved && state.agent.available && !state.running;
  async function approve() {
    setBusy(true);
    try {
      await api.approve(projectId, m.id, options.tier);
      await refresh();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return { canApprove, busy, approve };
}

/** A planner's storyboard in the conversation: a summary and its frames; the storyboard itself opens in the right panel. */
export function StoryboardCard({ m, latest }: { m: MessageDTO; latest: boolean }) {
  const { openStoryboard } = useWorkspace();
  const { canApprove, busy, approve } = useApprove(m, latest);
  const sb = m.storyboard as Storyboard;
  const beats = sb.scenes.reduce((n, s) => n + s.beats.length, 0);
  const drawing = !sb.frames && m.status === 'running';
  const dims = /(\d{3,4})\s*[x×]\s*(\d{3,4})/.exec(sb.format);
  const aspect = dims ? `${dims[1]} / ${dims[2]}` : '16 / 9';
  const open = (beat = 1) => openStoryboard(beat, latest ? null : m.id);
  return (
    <div className="border bg-card">
      <button type="button" onClick={() => open()} className="block w-full border-b px-4 py-3 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <span className="flex items-center gap-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          <ClapperboardIcon className="size-3.5 text-primary" /> Storyboard
        </span>
        <span className="mt-1 block text-base font-semibold">{sb.title}</span>
        <span className="mt-0.5 block text-sm text-muted-foreground">
          {sb.format} · about {Math.round(sb.seconds)} s · {sb.scenes.length} scenes, {beats} beats
        </span>
        <span className="mt-1 line-clamp-2 block text-sm">{sb.idea}</span>
      </button>
      <div className="scroll-fade-x flex gap-px overflow-x-auto border-b bg-border" role="group" aria-label="Storyboard frames">
        {Array.from({ length: beats }, (_, i) => {
          const url = sb.frames?.[i] ?? null;
          return (
            <button key={i} type="button" aria-label={`Open beat ${i + 1}`} onClick={() => open(i + 1)} className="relative h-20 shrink-0 bg-card outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset" style={{ aspectRatio: aspect }}>
              {url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt="" loading="lazy" className="size-full object-cover" />
              ) : (
                <span className={cn('block size-full', drawing && 'animate-pulse bg-muted')} />
              )}
              <span className="absolute top-0.5 left-1 text-[10px] text-white tabular-nums [text-shadow:0_0_3px_black]">{i + 1}</span>
            </button>
          );
        })}
      </div>
      {sb.draftNote && <p className="border-b px-4 py-2 text-xs text-muted-foreground">{sb.draftNote}</p>}
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <Button size="sm" variant="outline" onClick={() => open()}>
          <PanelRightOpenIcon /> Open storyboard
        </Button>
        {m.approved ? (
          <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <CheckIcon className="size-4 text-primary" /> Approved
          </span>
        ) : latest ? (
          <Button size="sm" disabled={!canApprove || busy || drawing} onClick={() => void approve()}>
            {busy ? <Loader2Icon className="animate-spin" /> : <CheckIcon />} Approve &amp; build
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">Replaced by a newer storyboard</span>
        )}
      </div>
    </div>
  );
}
