'use client';

import { ClapperboardIcon, Loader2Icon, SparklesIcon } from 'lucide-react';
import { useWorkspace } from './context';

/** Shown while a brand-new project has no version yet. */
export function GeneratingState() {
  const { state } = useWorkspace();
  const last = state.messages.at(-1);
  const events = last?.role === 'assistant' ? last.events : [];
  const line = [...events].reverse().find((e) => e.t === 'tool' || e.t === 'text');
  const activity = !line ? null : line.t === 'tool' ? line.summary : line.t === 'text' ? line.text.trim().split('\n').at(-1) : null;
  const pendingMsg = state.messages.find((m) => m.role === 'user' && m.status === 'pending');
  const pending = !!pendingMsg;
  const parked = !!pendingMsg?.error?.startsWith('parked');
  const failed = last?.role === 'assistant' && last.status === 'failed';
  // a finished planner run: the storyboard waits for the user's approval in the conversation
  const planning = last?.role === 'assistant' && last.status === 'running' && !last.storyboard && state.messages.some((m) => m.role === 'user' && m.options?.plan) && !state.messages.some((m) => m.kind === 'approve');
  const drawing = last?.role === 'assistant' && last.status === 'running' && last.kind === 'storyboard';
  const review = last?.role === 'assistant' && last.kind === 'storyboard' && last.status === 'done' && !last.approved;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 p-8 text-center">
      <div className="relative aspect-video w-full max-w-md overflow-hidden rounded-xl border bg-muted">
        {!pending && !failed && !review && <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-primary/10 via-transparent to-primary/10" />}
        <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
          {review ? <ClapperboardIcon className="size-8 text-primary" /> : pending ? <SparklesIcon className="size-8" /> : <Loader2Icon className={failed ? 'hidden' : 'size-8 animate-spin'} />}
        </div>
      </div>
      {review ? (
        <div className="max-w-md space-y-1">
          <p className="font-medium">Storyboard ready</p>
          <p className="text-sm text-muted-foreground">Look it over in the conversation: approve it to build the video, or reply with what to change.</p>
        </div>
      ) : pending ? (
        <div className="max-w-md space-y-1">
          <p className="font-medium">{parked ? 'Saved · no model connected' : 'Waiting for a Claude chat'}</p>
          <p className="text-sm text-muted-foreground">
            {state.agent.available
              ? 'Use "Run now" on your request in the conversation to generate it here.'
              : parked
                ? 'Your request is saved. A Claude chat connected to this server picks it up with list_edit_requests, or add a model key (GEMINI_API_KEY, ANTHROPIC_API_KEY or OPENAI_API_KEY) to generate in-app.'
                : 'Your request is saved. The Claude chat you sent it to picks it up with list_edit_requests and renders the first version.'}
          </p>
        </div>
      ) : failed ? (
        <div className="max-w-md space-y-1">
          <p className="font-medium text-destructive">Generation failed</p>
          <p className="text-sm text-muted-foreground">{last?.error ?? 'See the conversation for details.'}</p>
        </div>
      ) : (
        <div className="max-w-md space-y-1">
          <p className="font-medium">{drawing ? 'Saving the storyboard…' : planning ? 'Planning your video…' : 'Making your video…'}</p>
          <p className="line-clamp-2 min-h-5 text-sm text-muted-foreground">{activity ?? 'Starting'}</p>
        </div>
      )}
    </div>
  );
}
