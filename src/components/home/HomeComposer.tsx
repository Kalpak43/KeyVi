'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowUpIcon, Loader2Icon, PaperclipIcon } from 'lucide-react';
import { toast } from '@/components/ui/toast';
import { api, errMsg } from '@/hooks/api';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { FileChips, useFileDrop } from '@/components/FileChips';
import { RequestToggles, useRequestOptions } from '@/components/RequestToggles';
import { cn } from '@/lib/utils';

const SIZES = [
  { value: '1920x1080', label: '16:9 · 1920×1080' },
  { value: '1080x1920', label: '9:16 · 1080×1920' },
  { value: '1080x1080', label: '1:1 · 1080×1080' },
];

export function HomeComposer() {
  const router = useRouter();
  const [prompt, setPrompt] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [size, setSize] = useState('1920x1080');
  const [busy, setBusy] = useState(false);
  const [options, setOptions] = useRequestOptions();
  const input = useRef<HTMLInputElement>(null);
  const addFiles = (fs: File[]) => setFiles((cur) => [...cur, ...fs]);
  const drop = useFileDrop(addFiles);

  async function submit() {
    if (!prompt.trim() || busy) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.set('prompt', prompt.trim());
      form.set('size', size);
      form.set('narration', options.narration ? '1' : '0');
      form.set('sound', options.sound ? '1' : '0');
      form.set('plan', options.plan ? '1' : '0');
      for (const f of files) form.append('files', f);
      const { id } = await api.createProject(form);
      router.push(`/projects/${id}`);
    } catch (e) {
      toast.error(errMsg(e));
      setBusy(false);
    }
  }

  return (
    <div
      {...drop.props}
      className={cn(
        'rounded-2xl border bg-card p-3 shadow-sm transition-shadow focus-within:shadow-md focus-within:ring-3 focus-within:ring-ring/30',
        drop.over && 'border-primary ring-3 ring-primary/30',
      )}
    >
      <Textarea
        value={prompt}
        onValueChange={setPrompt}
        submitShortcut="mod+enter"
        onSubmit={() => void submit()}
        placeholder="Describe the video you want…"
        aria-label="Describe the video you want"
        rows={4}
        autoFocus
        className="min-h-28 resize-none border-0 bg-transparent px-2 text-base shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
      <div className="px-1 pb-2 empty:hidden">
        <FileChips files={files} onRemove={(i) => setFiles((c) => c.filter((_, j) => j !== i))} />
      </div>
      {drop.over && <p className="px-2 pb-2 text-sm text-primary">Drop to attach</p>}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            addFiles(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
        <Button type="button" variant="ghost" size="sm" aria-label="Attach assets" onClick={() => input.current?.click()}>
          <PaperclipIcon /> <span className="hidden sm:inline">Attach assets</span>
        </Button>
        <Select value={size} items={SIZES} onValueChange={(v) => v && setSize(v)}>
          <SelectTrigger size="sm" aria-label="Video size" className="min-w-0 sm:min-w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SIZES.map((s) => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <RequestToggles value={options} onChange={setOptions} />
        <span className="ml-auto hidden text-xs text-muted-foreground sm:block">⌘/Ctrl + Enter</span>
        {/* on phones the main action takes its own full-width row under the tools */}
        <Button onClick={() => void submit()} disabled={!prompt.trim() || busy} className="w-full sm:w-auto">
          {busy ? <Loader2Icon className="animate-spin" /> : <ArrowUpIcon />}
          {busy ? 'Starting…' : options.plan ? 'Plan video' : 'Create video'}
        </Button>
      </div>
    </div>
  );
}
