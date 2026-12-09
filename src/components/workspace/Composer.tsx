'use client';

import { useRef, useState } from 'react';
import { BetweenHorizontalStartIcon, ChevronDownIcon, ListPlusIcon, Loader2Icon, PaperclipIcon, PlayIcon, SendIcon, SquareIcon, XIcon } from 'lucide-react';
import { toast } from '@/components/ui/toast';
import { api, errMsg } from '@/hooks/api';
import { Button, buttonVariants } from '@/components/ui/button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Textarea } from '@/components/ui/textarea';
import { useFileDrop } from '@/components/FileChips';
import { RequestToggles, useRequestOptions } from '@/components/RequestToggles';
import { timecode } from '@/components/time';
import { cn } from '@/lib/utils';
import { FrameThumb } from './FrameThumb';
import { BeatThumb } from './BeatChip';
import { useWorkspace } from './context';
import { useTimeline } from './editor/EditorTab';
import { coversIn, keyframeRange, secs } from './editor/geometry';
import type { Annotation } from '@/lib/studio/types';

/** Chip text of an attached span: "v3 · 2.10–4.50 s · K2→K3" (the keyframes come from the version's timeline). */
function SpanLabel({ a, fps }: { a: Annotation; fps: number }) {
  const { projectId } = useWorkspace();
  const to = a.toFrame ?? a.frame;
  const { tl } = useTimeline(projectId, a.version, true);
  const range = tl ? keyframeRange(coversIn(tl, a.frame, to)) : '';
  return (
    <span className="text-muted-foreground">
      <BetweenHorizontalStartIcon className="mr-1 inline size-3 align-[-1px] text-primary" aria-label="Span" />v{a.version} · {secs(a.frame, fps)}–{secs(to, fps)} s{range ? ` · ${range}` : ''}
      {a.region ? ' · region' : ''}
    </span>
  );
}

const PROVIDERS = { gemini: 'Gemini', anthropic: 'Claude', openai: 'GPT', fake: 'Fake (dev)' } as const;

export function Composer() {
  const { projectId, state, version, annotations, removeAnnotation, clearAnnotations, refresh, beatMarks, removeBeatMark, clearBeatMarks, openStoryboard } = useWorkspace();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [options, setOptions] = useRequestOptions();
  // planning is for a video that does not exist yet (a new one, or feedback on its storyboard)
  const hasVideo = state.versions.some((v) => v.status === 'rendered');
  const reviewing = !hasVideo && state.messages.some((m) => m.kind === 'storyboard' && !m.approved);
  const input = useRef<HTMLInputElement>(null);
  const { agent, running } = state;
  const disabled = busy;
  // While a run is going the action slot is Stop until there is text to queue.
  const showStop = running && !text.trim();
  const waiting = state.messages.filter((m) => m.role === 'user' && m.status === 'queued').length;
  const fpsOf = (v: number) => state.versions.find((x) => x.number === v)?.result?.fps ?? 30;

  async function upload(files: File[]) {
    if (files.length === 0) return;
    setUploading(true);
    try {
      const { uploads } = await api.upload(projectId, files);
      toast.success(`Uploaded ${uploads.map((u) => u.path).join(', ')}`);
      await refresh();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setUploading(false);
    }
  }
  const drop = useFileDrop((f) => void upload(f));

  async function send(target: 'studio' | 'mcp', mode?: 'queue' | 'now') {
    if (!text.trim() || disabled) return;
    setBusy(true);
    try {
      await api.sendMessage(projectId, {
        text: text.trim(),
        annotations: annotations.length ? annotations : undefined,
        baseVersion: version ?? undefined,
        target,
        options: { ...options, plan: options.plan && !hasVideo },
        ...(beatMarks.length ? { beats: beatMarks.map(({ storyboard, beat, region }) => ({ storyboard, beat, region })) } : {}),
        ...(running && target === 'studio' ? { mode: mode ?? 'queue' } : {}),
      });
      setText('');
      clearAnnotations();
      clearBeatMarks();
      if (target === 'mcp') toast.success('Saved for the Claude chat');
      else if (running) toast.success(mode === 'now' ? 'Sent to the running job' : 'Queued');
      await refresh();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const primary: 'studio' | 'mcp' = agent.available ? 'studio' : 'mcp';
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(primary, e.altKey && running ? 'now' : 'queue');
    }
  };

  return (
    <div {...drop.props} className={cn('shrink-0 border-t bg-card', drop.over && 'bg-primary/5')}>
      {!agent.available && (
        <p className="border-b px-3 py-2 text-xs leading-snug text-muted-foreground">
          In-app generation needs a model API key on the server (<code>GEMINI_API_KEY</code>, <code>ANTHROPIC_API_KEY</code> or{' '}
          <code>OPENAI_API_KEY</code>). Until then, requests are saved for a connected Claude chat, which picks them up with{' '}
          <code>list_edit_requests</code>.
        </p>
      )}
      {!running && waiting > 0 && agent.available && (
        <div className="flex items-center gap-2 border-b bg-muted/50 px-3 py-1.5 text-xs">
          <span className="text-muted-foreground">
            Queue paused · {waiting} waiting
          </span>
          <Button
            size="xs"
            variant="outline"
            className="ml-auto"
            onClick={() =>
              void api
                .resumeQueue(projectId)
                .then(refresh)
                .catch((e: unknown) => toast.error(errMsg(e)))
            }
          >
            <PlayIcon /> Resume
          </Button>
        </div>
      )}
      <div className="focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring/40">
        {beatMarks.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 px-4 pt-3" aria-label="Marked storyboard frames">
            {beatMarks.map((b, i) => (
              <li key={i} className="flex items-center gap-1.5 border bg-muted/50 py-0.5 pr-1 pl-0.5 text-xs">
                <button type="button" onClick={() => openStoryboard(b.beat, b.storyboard)} className="flex items-center gap-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Show beat ${b.beat}`}>
                  <BeatThumb url={b.url} region={b.region} className="h-9 w-6" />
                  <span className="text-muted-foreground">
                    Beat {b.beat} · {b.region ? 'region' : 'frame'}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Remove the mark on beat ${b.beat}`}
                  onClick={() => removeBeatMark(i)}
                  className="rounded p-0.5 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <XIcon className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {annotations.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 px-4 pt-3">
            {annotations.map((a, i) => (
              <li key={i} className="flex items-center gap-1.5 rounded-lg border bg-muted/50 py-0.5 pr-1 pl-0.5 text-xs">
                <FrameThumb projectId={projectId} version={a.version} frame={a.frame} region={a.region} className="size-7" />
                <span className="font-medium">{i + 1}</span>
                {a.toFrame != null ? (
                  <SpanLabel a={a} fps={fpsOf(a.version)} />
                ) : (
                  <span className="text-muted-foreground">
                    v{a.version} · {timecode(a.frame, fpsOf(a.version))} · {a.region ? 'region' : 'frame'}
                  </span>
                )}
                <button
                  type="button"
                  aria-label={`Remove annotation ${i + 1}`}
                  onClick={() => removeAnnotation(i)}
                  className="rounded p-0.5 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <XIcon className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <Textarea
          value={text}
          onValueChange={setText}
          onKeyDown={onKey}
          rows={3}
          disabled={disabled}
          placeholder={running ? 'Add a change while it works…' : annotations.length || beatMarks.length ? 'What should change here?' : reviewing ? 'What should change in the storyboard?' : 'Describe a change…'}
          aria-label="Message"
          className="min-h-16 resize-none border-0 bg-transparent px-4 pt-3 pb-2 shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        <div className="flex items-center gap-1 px-3 pt-1 pb-3">
          <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              void upload(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
          <Button variant="ghost" size="icon-sm" aria-label="Attach assets" onClick={() => input.current?.click()} disabled={uploading}>
            {uploading ? <Loader2Icon className="animate-spin" /> : <PaperclipIcon />}
          </Button>
          {agent.available && <RequestToggles value={options} onChange={setOptions} plan={!hasVideo} />}
          {agent.available && agent.provider && (
            <span className="truncate text-[11px] text-muted-foreground">
              {PROVIDERS[agent.provider]}
              {agent.model ? ` · ${agent.model}` : ''}
            </span>
          )}
          <div className="ml-auto flex h-8 items-center">
            {showStop ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      size="icon-sm"
                      variant="outline"
                      aria-label="Stop"
                      className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() =>
                        api
                          .cancel(projectId)
                          .then(refresh)
                          .catch((e: unknown) => toast.error(errMsg(e)))
                      }
                    />
                  }
                >
                  <SquareIcon className="fill-current" />
                </TooltipTrigger>
                <TooltipContent>Stop</TooltipContent>
              </Tooltip>
            ) : (
              <div className="flex items-center animate-in fade-in zoom-in-95 duration-150">
                <Button
                  size="sm"
                  disabled={!text.trim() || busy}
                  onClick={() => void send(primary, 'queue')}
                  className={agent.available ? 'rounded-r-none' : undefined}
                >
                  {busy ? <Loader2Icon className="animate-spin" /> : running && agent.available ? <ListPlusIcon /> : <SendIcon />}
                  {agent.available ? (running ? 'Queue' : 'Send') : 'Save for Claude chat'}
                </Button>
                {agent.available && (
                  <Menu onAction={(value) => void (value === 'now' ? send('studio', 'now') : send('mcp'))}>
                    <MenuTrigger
                      aria-label="More send options"
                      disabled={!text.trim() || busy}
                      className={buttonVariants({ size: 'sm', className: 'rounded-l-none border-l border-l-primary-foreground/30 px-1.5' })}
                    >
                      <ChevronDownIcon />
                    </MenuTrigger>
                    <MenuContent align="end" className="w-64">
                      {running && <MenuItem value="now">Send now — add to the current run (Alt+Enter)</MenuItem>}
                      <MenuItem value="mcp">Send to Claude chat (MCP)</MenuItem>
                    </MenuContent>
                  </Menu>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
