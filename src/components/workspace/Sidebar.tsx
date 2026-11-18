'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckIcon, CopyIcon, ExternalLinkIcon, LinkIcon, MoreHorizontalIcon, PencilIcon } from 'lucide-react';
import { toast } from 'sonner';
import { api, errMsg } from '@/hooks/api';
import { OriginBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Composer } from './Composer';
import { Messages } from './Messages';
import { useWorkspace } from './context';

function ChatLinkDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { projectId, state, refresh } = useWorkspace();
  const [value, setValue] = useState(state.project.chatUrl ?? '');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api.patch(projectId, { chatUrl: value.trim() === '' ? null : value.trim() });
      await refresh();
      onOpenChange(false);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Chat link</DialogTitle>
          <DialogDescription>The Claude chat that works on this project. Requests saved for Claude are picked up there.</DialogDescription>
        </DialogHeader>
        <Input type="url" value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://claude.ai/chat/…" aria-label="Chat link" />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Title() {
  const { projectId, state, refresh } = useWorkspace();
  const title = state.project.title;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  async function commit() {
    setEditing(false);
    const next = draft.trim();
    if (!next || next === title) return;
    try {
      await api.patch(projectId, { title: next });
      await refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }
  if (editing)
    return (
      <Input
        ref={input}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void commit();
          if (e.key === 'Escape') setEditing(false);
        }}
        aria-label="Project title"
        className="h-7 text-sm font-semibold"
      />
    );
  return (
    <button
      type="button"
      onClick={() => {
        setDraft(title);
        setEditing(true);
      }}
      title="Rename"
      className="group flex min-w-0 items-center gap-1.5 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="truncate text-sm font-semibold">{title}</span>
      <PencilIcon className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
    </button>
  );
}

function Header() {
  const { projectId, state } = useWorkspace();
  const [dialog, setDialog] = useState(false);
  const [copied, setCopied] = useState(false);
  const chat = state.project.chatUrl;
  return (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
      <Title />
      <OriginBadge origin={state.project.origin} />
      <div className="ml-auto flex items-center">
        {chat && (
          <a href={chat} target="_blank" rel="noreferrer" aria-label="Open the Claude chat" className="rounded p-1.5 text-muted-foreground hover:text-foreground">
            <ExternalLinkIcon className="size-4" />
          </a>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Project menu" />}>
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onClick={() => setDialog(true)}>
              <LinkIcon /> {chat ? 'Edit chat link…' : 'Add chat link…'}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(projectId).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                });
              }}
            >
              {copied ? <CheckIcon /> : <CopyIcon />} {copied ? 'Copied' : 'Copy project id'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {dialog && <ChatLinkDialog open onOpenChange={setDialog} />}
    </div>
  );
}

export function Sidebar() {
  const { state, version } = useWorkspace();
  const fps = state.versions.find((v) => v.number === version)?.result?.fps ?? state.versions.find((v) => v.result)?.result?.fps ?? null;
  return (
    <aside className="flex h-full min-w-0 flex-col bg-background">
      <Header />
      <Messages messages={state.messages} fps={fps} origin={state.project.origin} />
      <Composer />
    </aside>
  );
}
