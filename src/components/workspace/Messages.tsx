'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertCircleIcon,
  ChevronRightIcon,
  FilePenIcon,
  FileTextIcon,
  FolderTreeIcon,
  ImagesIcon,
  LayoutGridIcon,
  ScanSearchIcon,
  ShieldCheckIcon,
  Trash2Icon,
  RotateCcwIcon,
  WrenchIcon,
  XCircleIcon,
  ClapperboardIcon,
  Loader2Icon,
  MessageSquareDashedIcon,
  PlayIcon,
  type LucideIcon,
  BetweenHorizontalStartIcon,
  InboxIcon,
  SendHorizontalIcon,
  XIcon,
} from 'lucide-react';
import { tierName, type AgentEvent, type MessageDTO, type ResolvedAnnotation } from '@/lib/studio/types';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Dialog, DialogContent, DialogTrigger, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Markdown } from '@/components/Markdown';
import { timecode } from '@/components/time';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { api, errMsg } from '@/hooks/api';
import { toast } from '@/components/ui/toast';
import { FrameThumb } from './FrameThumb';
import { StoryboardCard } from './StoryboardCard';
import { BeatThumb } from './BeatChip';
import { keyframeRange } from './editor/geometry';
import { useWorkspace } from './context';

function AnnotationChip({ a, fps }: { a: ResolvedAnnotation; fps: number | null }) {
  const { jumpTo, projectId } = useWorkspace();
  const span = a.toFrame != null;
  const range = span ? keyframeRange(a.covers) : '';
  return (
    <button
      type="button"
      onClick={() => jumpTo(a)}
      className="flex items-center gap-2 rounded-lg border bg-background py-1 pr-2.5 pl-1 text-left text-xs outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
    >
      {a.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={a.imageUrl} alt="" className={cn('size-9 rounded object-cover', span && 'object-left-top')} />
      ) : (
        <FrameThumb projectId={projectId} version={a.version} frame={a.frame} region={a.region} className="size-9" />
      )}
      <span className="leading-tight">
        <span className="block font-medium">
          {span ? (
            <>
              <BetweenHorizontalStartIcon className="mr-1 inline size-3 align-[-1px] text-primary" aria-label="Span" />v{a.version} · {a.time.toFixed(2)}–{(a.toTime ?? 0).toFixed(2)} s{range ? ` · ${range.replace('K', 'keyframe ').replace('→K', '→')}` : ''}
            </>
          ) : (
            <>v{a.version} · frame {a.frame}{a.slide ? ` · keyframe ${a.slide}` : ''}</>
          )}
        </span>
        <span className="text-muted-foreground">
          {span ? `frames ${a.frame}–${a.toFrame}` : fps ? timecode(a.frame, fps) : `f${a.frame}`} · {a.region ? (span ? 'region · span' : 'region') : span ? 'whole frame' : 'whole frame'}
        </span>
      </span>
    </button>
  );
}

const TOOL_ICONS: Record<string, LucideIcon> = {
  list_files: FolderTreeIcon,
  read_file: FileTextIcon,
  write_file: FilePenIcon,
  edit_file: FilePenIcon,
  delete_file: Trash2Icon,
  lint: ShieldCheckIcon,
  render: ClapperboardIcon,
  get_frames: ImagesIcon,
  contact_sheet: LayoutGridIcon,
  review: ScanSearchIcon,
};

function resultTone(detail: string, status: string): string {
  if (status === 'error') return 'text-destructive';
  if (/\b([1-9]\d*) errors?\b/.test(detail)) return 'text-destructive';
  if (/\b([1-9]\d*) (warnings?|hard)\b/.test(detail)) return 'text-amber-700 dark:text-amber-400';
  return 'text-muted-foreground';
}

function ToolRow({ e }: { e: Extract<AgentEvent, { t: 'tool' }> }) {
  const [open, setOpen] = useState(false);
  const Icon = e.status === 'running' ? Loader2Icon : e.status === 'error' ? XCircleIcon : (TOOL_ICONS[e.name] ?? WrenchIcon);
  const target = e.summary.startsWith(e.name) ? e.summary.slice(e.name.length).trim() : e.summary;
  const detail = e.detail?.trim() ?? '';
  const long = detail.length > 90 || detail.includes('\n');
  const tone = resultTone(detail, e.status);
  return (
    <div className="relative">
      <span className="absolute top-[3px] -left-[31px] flex size-4 items-center justify-center bg-background">
        <Icon className={cn('size-3.5', e.status === 'running' && 'animate-spin', e.status === 'error' ? 'text-destructive' : 'text-muted-foreground')} />
      </span>
      <div className="flex min-w-0 items-baseline gap-2 text-xs leading-5">
        <span className="shrink-0 font-mono text-foreground/90">{e.name}</span>
        {target && <span className="min-w-0 truncate font-mono text-muted-foreground">{target}</span>}
      </div>
      {e.imageUrl && (
        <Dialog>
          <DialogTrigger aria-label="Open the contact sheet full size" className="mt-1 block overflow-hidden rounded-md border outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={e.imageUrl} alt="Contact sheet" loading="lazy" className="max-h-16 w-auto max-w-[260px] object-contain" />
          </DialogTrigger>
          <DialogContent className="max-w-[min(96vw,1400px)] sm:max-w-[min(96vw,1400px)]">
            <DialogTitle className="sr-only">Contact sheet</DialogTitle>
            <DialogDescription className="sr-only">{e.summary}</DialogDescription>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={e.imageUrl} alt="Contact sheet" className="max-h-[85vh] w-full rounded-md object-contain" />
          </DialogContent>
        </Dialog>
      )}
      {detail && (
        <div className={cn('text-xs leading-5', tone)}>
          {long ? (
            <>
              <p className={cn('break-words whitespace-pre-wrap', !open && 'line-clamp-1')}>{detail}</p>
              <button type="button" onClick={() => setOpen((o) => !o)} className="rounded text-[11px] underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {open ? 'Show less' : 'Show more'}
              </button>
            </>
          ) : (
            <p className="break-words">{detail}</p>
          )}
        </div>
      )}
    </div>
  );
}

function PickupRow({ e }: { e: PickupEvent }) {
  return (
    <div className="relative">
      <span className="absolute top-[3px] -left-[31px] flex size-4 items-center justify-center bg-background">
        <InboxIcon className="size-3.5 text-primary" />
      </span>
      <p className="text-xs leading-5 text-foreground/90">Picked up {e.ids.length === 1 ? '1 new request' : `${e.ids.length} new requests`}</p>
    </div>
  );
}

function VersionCard({ e }: { e: Extract<AgentEvent, { t: 'version' }> }) {
  const { selectVersion, setTab, version } = useWorkspace();
  const ok = e.status === 'rendered';
  return (
    <div className="flex items-center gap-2 rounded-lg border bg-card p-2.5 text-sm">
      <span className={cn('flex size-8 items-center justify-center rounded-md', ok ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive')}>
        <ClapperboardIcon className="size-4" />
      </span>
      <span className="min-w-0 flex-1 font-medium">
        Version {e.number} {ok ? 'rendered' : 'failed'}
      </span>
      <Button
        size="sm"
        variant={version === e.number ? 'secondary' : 'outline'}
        onClick={() => {
          selectVersion(e.number);
          setTab('preview');
        }}
      >
        {version === e.number ? 'Viewing' : 'View'}
      </Button>
    </div>
  );
}

/** Consecutive text events are one stream: join them, then split paragraphs. */
function groupEvents(events: AgentEvent[]): Array<AgentEvent | { t: 'para'; text: string }> {
  const out: Array<AgentEvent | { t: 'para'; text: string }> = [];
  let buf = '';
  const flush = () => {
    if (!buf.trim()) {
      buf = '';
      return;
    }
    for (const p of buf.split(/\n{2,}/)) if (p.trim()) out.push({ t: 'para', text: p.trim() });
    buf = '';
  };
  for (const e of events) {
    if (e.t === 'text') buf += e.text;
    else {
      flush();
      out.push(e);
    }
  }
  flush();
  return out;
}

type Item = AgentEvent | { t: 'para'; text: string };

function Para({ text, muted }: { text: string; muted?: boolean }) {
  return <Markdown text={text} className={cn('text-sm leading-relaxed', muted && 'text-xs text-muted-foreground')} />;
}

type ToolEvent = Extract<AgentEvent, { t: 'tool' }>;
type PickupEvent = Extract<AgentEvent, { t: 'pickup' }>;
type StepRow = ToolEvent | PickupEvent;

/** Narration belongs to the tool calls that follow it. */
function groups(steps: Item[]): Array<{ caption: string | null; tools: StepRow[] }> {
  const out: Array<{ caption: string | null; tools: StepRow[] }> = [];
  let caption: string[] = [];
  for (const it of steps) {
    if (it.t === 'para') caption.push(it.text);
    else if (it.t === 'tool' || it.t === 'pickup') {
      const cur = out.at(-1);
      if (caption.length === 0 && cur) cur.tools.push(it);
      else out.push({ caption: caption.join(' ') || null, tools: [it] });
      caption = [];
    }
  }
  return out;
}

function duration(m: MessageDTO): string | null {
  if (!m.finishedAt) return null;
  const sec = Math.max(0, Math.round((Date.parse(m.finishedAt) - Date.parse(m.createdAt)) / 1000));
  if (sec < 60) return `${sec} s`;
  return `${Math.floor(sec / 60)} m ${String(sec % 60).padStart(2, '0')} s`;
}

function tokens(n: number): string {
  return n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n);
}

/** "1.2M tokens · $0.31" for the step label, plus a breakdown for its tooltip. */
function usageLabel(m: MessageDTO): { short: string; title: string } | null {
  const u = m.usage;
  if (!u) return null;
  const out = u.output + u.thoughts;
  const cost = u.costUsd !== null ? ` · $${u.costUsd.toFixed(u.costUsd < 1 ? 3 : 2)}` : '';
  return {
    short: `${tokens(u.input + out)} tokens${cost}`,
    title:
      `${tierName(u.tier) ?? 'Steer'}, ${u.calls} model call${u.calls === 1 ? '' : 's'}\n` +
      `input ${u.input.toLocaleString()} (cached ${u.cached.toLocaleString()})\n` +
      `output ${u.output.toLocaleString()} + thinking ${u.thoughts.toLocaleString()}` +
      (u.costUsd !== null ? `\ncost ≈ $${u.costUsd.toFixed(4)}` : '\nno prices for this model (LLM_PRICE_*)'),
  };
}

function Steps({ m, steps, count }: { m: MessageDTO; steps: Item[]; count: number }) {
  // Closed by default; whatever the user chooses is kept for this message across polls.
  const [override, setOverride] = useState<boolean | null>(null);
  const open = override ?? false;
  const running = m.status === 'running';
  const current = [...steps].reverse().find((i) => i.t === 'tool' && i.status === 'running');
  const label = running
    ? current && current.t === 'tool'
      ? current.summary
      : count === 0
        ? 'Starting…'
        : 'Working…'
    : `Worked through ${count} step${count === 1 ? '' : 's'}${duration(m) ? ` · ${duration(m)}` : ''}${usageLabel(m) ? ` · ${usageLabel(m)!.short}` : ''}`;
  return (
    <Collapsible open={open} onOpenChange={setOverride}>
      <CollapsibleTrigger className="group flex w-full items-center gap-2 rounded-md py-1 text-left text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        {running ? <Loader2Icon className="size-3.5 shrink-0 animate-spin" /> : <ChevronRightIcon className="size-3.5 shrink-0 transition-transform group-data-open:rotate-90" />}
        <span className="min-w-0 truncate" role={running ? 'status' : undefined} title={usageLabel(m)?.title}>{label}</span>
        {running && <ChevronRightIcon className="ml-auto size-3.5 shrink-0 transition-transform group-data-open:rotate-90" />}
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="mt-2.5 mb-1 ml-3 border-l border-foreground/20 pl-[22px] pt-px">
          {groups(steps).map((g, gi) => (
            <div key={gi} className={cn(gi > 0 && 'mt-3')}>
              {g.caption && <p className="mb-1 text-xs leading-5 text-muted-foreground first-letter:uppercase">{g.caption}</p>}
              <div className="space-y-1.5">
                {g.tools.map((t, ti) => (t.t === 'pickup' ? <PickupRow key={`p${gi}-${ti}`} e={t} /> : <ToolRow key={t.id} e={t} />))}
              </div>
            </div>
          ))}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

function useRetry(userId: number | null) {
  const { state, projectId, refresh } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const disabled = busy || state.running || !state.agent.available || userId === null;
  const retry = () => {
    if (userId === null) return;
    setBusy(true);
    api
      .runPending(projectId, userId)
      .then(() => refresh())
      .catch((e: unknown) => toast.error(errMsg(e)))
      .finally(() => setBusy(false));
  };
  return { disabled, retry, busy };
}

function RunError({ m, userId, canRetry }: { m: MessageDTO; userId: number | null; canRetry: boolean }) {
  const { disabled, retry } = useRetry(userId);
  const [full, setFull] = useState(false);
  const msg = m.error ?? 'The run failed.';
  const long = msg.length > 110 || msg.includes('\n');
  return (
    <Alert variant="destructive" className="my-1">
      <AlertCircleIcon />
      <AlertTitle>Run failed</AlertTitle>
      <AlertDescription>
        <p className={cn('break-words whitespace-pre-wrap', !full && 'line-clamp-2')}>{msg}</p>
        {long && (
          <button type="button" onClick={() => setFull((f) => !f)} className="mt-1 rounded text-xs underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {full ? 'Hide details' : 'Show details'}
          </button>
        )}
        {canRetry && (
          <div className="mt-2">
            <Button size="xs" variant="outline" disabled={disabled} onClick={retry}>
              <RotateCcwIcon /> Retry
            </Button>
          </div>
        )}
      </AlertDescription>
    </Alert>
  );
}

function AssistantMessage({ m, userId, canRetry, latestStoryboard }: { m: MessageDTO; userId: number | null; canRetry: boolean; latestStoryboard?: boolean }) {
  const { disabled, retry } = useRetry(userId);
  const items = groupEvents(m.events);
  const lastTool = items.map((i) => i.t).lastIndexOf('tool');
  const steps = lastTool >= 0 ? items.slice(0, lastTool + 1).filter((i) => i.t !== 'version') : [];
  const outside = items.filter((i, idx) => i.t === 'version' || idx > lastTool);
  const count = steps.filter((i) => i.t === 'tool').length;
  const hasText = items.some((i) => i.t === 'para');
  const showSteps = count > 0 || m.status === 'running';
  return (
    <div className="space-y-3">
      {showSteps && <Steps m={m} steps={steps} count={count} />}
      {outside.map((it, i) => (it.t === 'para' ? <Para key={i} text={it.text} /> : it.t === 'version' ? <VersionCard key={i} e={it} /> : null))}
      {!hasText && m.text && <Para text={m.text} />}
      {m.kind === 'storyboard' && m.storyboard && <StoryboardCard m={m} latest={!!latestStoryboard} />}
      {m.status === 'failed' && <RunError m={m} userId={userId} canRetry={canRetry} />}
      {m.status === 'cancelled' && <p className="text-xs text-muted-foreground">
          Stopped
          {canRetry && !disabled && (
            <>
              {' · '}
              <button type="button" onClick={retry} className="rounded underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                Retry
              </button>
            </>
          )}
        </p>}
    </div>
  );
}

const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10 < 4 ? n % 10 : 0]}`;

function RemoveButton({ onClick }: { onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button size="icon-xs" variant="ghost" aria-label="Remove" onClick={onClick}>
            <XIcon />
          </Button>
        }
      />
      <TooltipContent>Remove</TooltipContent>
    </Tooltip>
  );
}

function UserText({ text }: { text: string }) {
  const [more, setMore] = useState(false);
  const long = text.length > 280 || text.split('\n').length > 6;
  return (
    <div>
      <p className={cn('text-sm leading-relaxed whitespace-pre-wrap', long && !more && 'line-clamp-6')}>{text}</p>
      {long && (
        <button type="button" onClick={() => setMore((v) => !v)} className="mt-1 rounded text-xs text-muted-foreground underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {more ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  );
}

function UserMessage({ m, fps, position }: { m: MessageDTO; fps: number | null; position?: number }) {
  const { selectVersion, setTab, state, projectId, refresh, openStoryboard } = useWorkspace();
  const beatMarks = (m.options?.beats ?? []).flatMap((b) => {
    const url = state.messages.find((x) => x.id === b.storyboard)?.storyboard?.frames?.[b.beat - 1];
    return url ? [{ ...b, url }] : [];
  });
  const parked = !!m.error?.startsWith('parked');
  const canRun = state.agent.available && !state.running;
  const act = (f: () => Promise<unknown>) => f().then(() => refresh()).catch((e: unknown) => toast.error(errMsg(e)));
  if (m.kind === 'approve') {
    return (
      <p className="ml-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <ClapperboardIcon className="size-3.5 text-primary" /> Approved the storyboard: building the video
      </p>
    );
  }
  return (
    <div className="ml-auto w-full max-w-[85%] space-y-1">
      <div className="space-y-3 rounded-2xl rounded-tr-sm bg-muted px-4 py-3">
        {m.annotations && m.annotations.length > 0 && (
          <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(11rem,1fr))]">
            {m.annotations.map((a, i) => (
              <AnnotationChip key={i} a={a} fps={fps} />
            ))}
          </div>
        )}
        {beatMarks.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {beatMarks.map((b, i) => (
              <button key={i} type="button" onClick={() => openStoryboard(b.beat, b.storyboard)} className="flex items-center gap-2 border bg-background/60 py-1 pr-2 pl-1 text-xs outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-ring">
                <BeatThumb url={b.url} region={b.region} className="h-12 w-7" />
                <span>
                  Beat {b.beat}
                  <span className="block text-muted-foreground">{b.region ? 'region' : 'whole frame'}</span>
                </span>
              </button>
            ))}
          </div>
        )}
        <UserText text={m.text} />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1.5 pr-1 text-xs text-muted-foreground">
        {m.baseVersion !== null && <span>on v{m.baseVersion}</span>}
        {m.status === 'queued' && (
          <>
            <Badge variant="secondary">Queued{position ? ` · ${ordinal(position)}` : ''}</Badge>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button size="icon-xs" variant="ghost" aria-label="Send now" onClick={() => void act(() => api.sendNow(projectId, m.id))}>
                    <SendHorizontalIcon />
                  </Button>
                }
              />
              <TooltipContent>Send now: add to the current run</TooltipContent>
            </Tooltip>
            <RemoveButton onClick={() => void act(() => api.removeMessage(projectId, m.id))} />
          </>
        )}
        {m.status === 'steer' && (
          <>
            <Badge variant="secondary" className="bg-primary/10 text-primary">
              <Loader2Icon className="animate-spin" /> Sending to current run…
            </Badge>
            <RemoveButton onClick={() => void act(() => api.removeMessage(projectId, m.id))} />
          </>
        )}
        {m.pickedBy !== null && <span className="text-primary">Added to current run</span>}
        {m.target === 'mcp' && m.status === 'pending' && (
          <>
            <Tooltip>
              <TooltipTrigger
                render={
                  <span>
                    <Badge variant="secondary" className="bg-amber-500/15 text-amber-700 dark:text-amber-300">
                      {parked ? 'Saved · no model connected' : <><Loader2Icon className="animate-spin" /> Waiting for Claude chat</>}
                    </Badge>
                  </span>
                }
              />
              <TooltipContent className="max-w-64">
                {parked
                  ? 'No model key is set on this server, so the request was saved. A Claude chat connected over MCP can pick it up (list_edit_requests), or add a GEMINI_API_KEY / ANTHROPIC_API_KEY / OPENAI_API_KEY to edit in-app.'
                  : 'You sent this to a connected Claude chat. It picks the request up over MCP (list_edit_requests).'}
              </TooltipContent>
            </Tooltip>
            {canRun && (
              <Button
                size="xs"
                variant="outline"
                onClick={() =>
                  api
                    .runPending(projectId, m.id)
                    .then(() => refresh())
                    .catch((e) => toast.error(errMsg(e)))
                }
              >
                <PlayIcon /> Run now
              </Button>
            )}
          </>
        )}
        {m.target === 'mcp' && m.status === 'done' && m.versionNumbers.length > 0 && (
          <button
            type="button"
            className="rounded underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              selectVersion(m.versionNumbers[0]);
              setTab('preview');
            }}
          >
            handled in v{m.versionNumbers.join(', v')}
          </button>
        )}
      </div>
    </div>
  );
}

interface Turn {
  user: MessageDTO | null;
  assistant: MessageDTO | null;
  /** Requests added to the running job with "Send now", shown above the answer. */
  steered: MessageDTO[];
  /** For a retry: the user message whose earlier run failed or was stopped. */
  retryOf: MessageDTO | null;
}

/**
 * A user message plus the assistant message that answers it. A retry has no link field: an assistant message
 * that does not directly follow its user message is a retry of the latest unanswered failed or stopped turn.
 * Requests that are still waiting (queued / steer) are not part of any turn yet: they come last.
 */
function toTurns(messages: MessageDTO[]): { turns: Turn[]; waiting: MessageDTO[] } {
  const turns: Turn[] = [];
  const retried = new Set<number>();
  const waiting = messages.filter((m) => m.role === 'user' && (m.status === 'queued' || m.status === 'steer'));
  const steeredBy = new Map<number, MessageDTO[]>();
  for (const m of messages) if (m.role === 'user' && m.pickedBy !== null) steeredBy.set(m.pickedBy, [...(steeredBy.get(m.pickedBy) ?? []), m]);
  for (const m of messages) {
    if (m.role === 'user' && (m.status === 'queued' || m.status === 'steer' || m.pickedBy !== null)) continue;
    const last = turns.at(-1);
    if (m.role === 'user') turns.push({ user: m, assistant: null, steered: [], retryOf: null });
    else if (last && !last.assistant && last.user) {
      last.assistant = m;
      last.steered = steeredBy.get(m.id) ?? [];
    } else {
      const orig = [...turns].reverse().find((t) => t.user && !retried.has(t.user.id) && (t.assistant?.status === 'failed' || t.assistant?.status === 'cancelled'));
      if (orig?.user) retried.add(orig.user.id);
      turns.push({ user: null, assistant: m, steered: steeredBy.get(m.id) ?? [], retryOf: orig?.user ?? null });
    }
  }
  return { turns, waiting };
}

function RetryRef({ of }: { of: MessageDTO }) {
  const text = of.text.length > 60 ? `${of.text.slice(0, 60)}…` : of.text;
  return (
    <button
      type="button"
      onClick={() => document.getElementById(`msg-${of.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })}
      className="w-fit max-w-full truncate rounded text-left text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      Retry of: “{text}”
    </button>
  );
}

export function Messages({ messages, fps, origin }: { messages: MessageDTO[]; fps: number | null; origin: 'mcp' | 'studio' }) {
  const { turns, waiting } = toTurns(messages);
  const lastAssistantId = messages.filter((x) => x.role === 'assistant').at(-1)?.id ?? null;
  const latestStoryboardId = messages.filter((x) => x.kind === 'storyboard').at(-1)?.id ?? null;
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const signature = messages.map((m) => `${m.id}:${m.status}:${m.events.length}:${m.events.at(-1)?.t === 'text' ? (m.events.at(-1) as { text: string }).text.length : 0}`).join('|');

  useLayoutEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [signature]);
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  return (
    <div
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
      }}
      className="scroll-fade-y min-h-0 flex-1 overflow-y-auto px-4 py-6"
    >
      {messages.length === 0 && (
        <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-sm text-muted-foreground">
          <MessageSquareDashedIcon className="size-7" />
          {origin === 'mcp' ? (
            <>
              <p className="font-medium text-foreground">Made in a Claude chat</p>
              <p>This video was created over MCP, so there is no conversation here yet. You can edit it from this panel: describe a change, or pick a frame in the Editor and annotate it.</p>
            </>
          ) : (
            <p>No messages yet.</p>
          )}
        </div>
      )}
      <div className="flex flex-col gap-8">
        {turns.map((t) => (
          <section key={(t.user ?? t.assistant)!.id} id={t.user ? `msg-${t.user.id}` : undefined} className="flex flex-col gap-3">
            {t.retryOf && <RetryRef of={t.retryOf} />}
            {t.user && <UserMessage m={t.user} fps={fps} />}
            {t.steered.map((u) => (
              <UserMessage key={u.id} m={u} fps={fps} />
            ))}
            {t.assistant && (
              <AssistantMessage
                m={t.assistant}
                userId={t.user?.id ?? t.retryOf?.id ?? null}
                canRetry={t.assistant.id === lastAssistantId}
                latestStoryboard={t.assistant.id === latestStoryboardId}
              />
            )}
          </section>
        ))}
        {waiting.length > 0 && (
          <div className="flex flex-col gap-3">
            {waiting.map((u) => (
              <div key={u.id} id={`msg-${u.id}`}>
                <UserMessage m={u} fps={fps} position={u.status === 'queued' ? waiting.filter((w) => w.status === 'queued' && w.id <= u.id).length : undefined} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
