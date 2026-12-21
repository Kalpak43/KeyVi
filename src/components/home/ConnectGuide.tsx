'use client';

import { CheckIcon, ChevronRightIcon, CopyIcon, TerminalIcon } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';

function CopyButton({ text, label = 'Copy', iconOnly }: { text: string; label?: string; iconOnly?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
      className={cn(
        'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 border bg-background text-xs font-medium transition-colors hover:bg-muted',
        iconOnly ? 'w-8' : 'w-[5.5rem]'
      )}
      aria-label={`${label}: ${text}`}
      title={done ? 'Copied' : label}
    >
      {done ? <CheckIcon className="size-3.5 text-emerald-600" /> : <CopyIcon className="size-3.5" />}
      {!iconOnly && (done ? 'Copied' : label)}
    </button>
  );
}

const PROMPTS = ['explain how HTTPS works in 30s', 'turn my release notes into a teaser', 'animate our signup funnel, 9:16'];

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex min-w-0 flex-col border bg-card p-6 pt-5">
      <span className="font-mono text-5xl leading-none font-semibold text-primary/25 select-none">0{n}</span>
      <h3 className="mt-5 mb-4 text-lg font-semibold tracking-tight">{title}</h3>
      {/* every step ends in one box of the same height, so the three cards line up */}
      <div className="flex h-11 min-w-0 items-center gap-2 overflow-hidden border bg-background pr-1.5 pl-3 text-[13px]">{children}</div>
    </li>
  );
}

export function ConnectGuide({ url }: { url: string }) {
  const cli = `claude mcp add --transport http keyvi ${url}`;
  return (
    <section id="connect" className="scroll-mt-4 border-t py-20">
      <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Connect in a minute.</h2>
      <p className="mt-3 text-muted-foreground">No account, no API key.</p>

      <ol className="mt-10 grid gap-4 lg:grid-cols-3">
        <Step n={1} title="Copy the URL">
          <code className="min-w-0 flex-1 truncate font-mono" title={url}>
            {url}
          </code>
          <CopyButton text={url} label="Copy URL" iconOnly />
        </Step>

        <Step n={2} title="Add it in Claude">
          <span className="flex min-w-0 items-center gap-0.5 text-xs whitespace-nowrap">
            Settings
            <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground" />
            Connectors
            <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground" />
            <span className="font-medium text-primary">Add custom connector</span>
          </span>
        </Step>

        <Step n={3} title="Ask for a video">
          <span className="grid min-w-0 flex-1">
            {PROMPTS.map((p) => (
              <span key={p} className="kv-step-prompt truncate">
                <span className="text-muted-foreground">“</span>
                {p}
                <span className="text-muted-foreground">”</span>
              </span>
            ))}
          </span>
        </Step>
      </ol>

      <div className="mt-4 flex flex-col gap-3 border border-dashed p-4 sm:flex-row sm:items-center">
        <span className="flex shrink-0 items-center gap-2 text-sm font-medium">
          <TerminalIcon className="size-4 text-primary" />
          Claude Code
        </span>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <code className="min-w-0 flex-1 truncate font-mono text-[13px] text-muted-foreground">{cli}</code>
          <CopyButton text={cli} />
        </div>
      </div>
    </section>
  );
}
