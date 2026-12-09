'use client';

import { ClapperboardIcon, CropIcon, DownloadIcon, FileCodeIcon, ImagesIcon, ListTreeIcon, MonitorPlayIcon } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTab } from '@/components/ui/tabs';
import { AssetsTab } from './AssetsTab';
import { EditorTab } from './editor/EditorTab';
import { GeneratingState } from './GeneratingState';
import { PlanTab } from './PlanTab';
import { PreviewTab } from './PreviewTab';
import { SourceTab } from './SourceTab';
import { StoryboardPanel } from './StoryboardPanel';
import { useWorkspace, type TabId } from './context';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

const SECONDARY: { id: TabId; label: string; icon: React.ReactNode }[] = [
  { id: 'source', label: 'Source', icon: <FileCodeIcon /> },
  { id: 'assets', label: 'Assets', icon: <ImagesIcon /> },
  { id: 'plan', label: 'Plan', icon: <ListTreeIcon /> },
];

const DOT: Record<string, string> = {
  rendered: 'bg-emerald-500',
  failed: 'bg-destructive',
  rendering: 'animate-pulse bg-amber-500',
};

function VersionLabel({ number, status, note }: { number: number; status: string; note?: string | null }) {
  return (
    <span className="flex items-center gap-1.5" title={note ?? undefined}>
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', DOT[status] ?? 'bg-muted-foreground')} />
      <span className="font-medium">v{number}</span>
      <span className="sr-only">{status}</span>
    </span>
  );
}

export function MainArea() {
  const { state, version, selectVersion, tab, setTab } = useWorkspace();
  const current = state.versions.find((v) => v.number === version);
  const items = state.versions.map((v) => ({ value: String(v.number), label: `v${v.number}` }));

  const hasStoryboard = state.messages.some((m) => m.kind === 'storyboard' && m.storyboard);
  if (state.versions.length === 0) {
    return hasStoryboard ? <StoryboardPanel /> : <GeneratingState />;
  }

  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="no-scrollbar flex h-12 shrink-0 items-stretch overflow-x-auto border-b">
        <Select value={version == null ? null : String(version)} items={items} onValueChange={(v) => v && selectVersion(Number(v))}>
          <SelectTrigger aria-label="Version" className="w-auto min-w-0 shrink-0 border-0 border-r border-border px-3 hover:bg-muted focus-visible:ring-inset data-[size=default]:h-full sm:px-4 dark:bg-transparent dark:hover:bg-muted">
            {current ? <VersionLabel number={current.number} status={current.status} note={current.note} /> : <SelectValue />}
          </SelectTrigger>
          <SelectContent className="w-auto min-w-0">
            {state.versions.map((v) => (
              <SelectItem key={v.number} value={String(v.number)} label={`v${v.number}`} title={v.note ?? undefined}>
                <VersionLabel number={v.number} status={v.status} note={v.note} />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Tabs value={tab} onValueChange={(t) => setTab(t as TabId)} className="shrink-0 data-[orientation=horizontal]:flex-row">
          <TabsList aria-label="View" className="bg-transparent p-0 data-[orientation=horizontal]:h-full">
            <TabsTab value="preview" className="h-full flex-none border-0 border-r border-border px-3 text-sm sm:px-4 focus-visible:ring-inset data-[selected]:bg-muted data-[selected]:shadow-[inset_0_-2px_0_var(--primary)] dark:data-[selected]:bg-muted" aria-label="Preview">
              <MonitorPlayIcon /> <span className="hidden sm:inline">Preview</span>
            </TabsTab>
            <TabsTab value="editor" className="h-full flex-none border-0 border-r border-border px-3 text-sm sm:px-4 focus-visible:ring-inset data-[selected]:bg-muted data-[selected]:shadow-[inset_0_-2px_0_var(--primary)] dark:data-[selected]:bg-muted" aria-label="Editor">
              <CropIcon /> <span className="hidden sm:inline">Editor</span>
            </TabsTab>
            {hasStoryboard && (
              <TabsTab value="storyboard" className="h-full flex-none border-0 border-r border-border px-3 text-sm sm:px-4 focus-visible:ring-inset data-[selected]:bg-muted data-[selected]:shadow-[inset_0_-2px_0_var(--primary)] dark:data-[selected]:bg-muted" aria-label="Storyboard">
                <ClapperboardIcon /> <span className="hidden sm:inline">Storyboard</span>
              </TabsTab>
            )}
          </TabsList>
        </Tabs>
        <div className="ml-auto flex shrink-0 items-stretch" role="group" aria-label="Project files and details">
          {SECONDARY.map((t) => (
            <Tooltip key={t.id}>
              <TooltipTrigger
                render={
                  <Button
                    variant={tab === t.id ? 'secondary' : 'ghost'}
                    size="sm"
                    aria-pressed={tab === t.id}
                    aria-label={t.label}
                    className={cn('h-full rounded-none border-0 shadow-none focus-visible:ring-inset border-l border-border px-3 text-muted-foreground', tab === t.id && 'bg-muted text-foreground shadow-[inset_0_-2px_0_var(--primary)]')}
                    onClick={() => setTab(t.id)}
                  >
                    {t.icon}
                    <span className="hidden 2xl:inline">{t.label}</span>
                  </Button>
                }
              />
              <TooltipContent>{t.label}</TooltipContent>
            </Tooltip>
          ))}
          {current?.videoUrl ? (
            <a
              href={current.videoUrl}
              download={`v${current.number}.mp4`}
              target="_blank"
              rel="noreferrer"
              aria-label="Download video"
              title="Download video"
              className={buttonVariants({ variant: 'outline', size: 'sm', className: 'h-full rounded-none border-0 shadow-none focus-visible:ring-inset border-l px-4' })}
            >
              <DownloadIcon /> <span className="hidden 2xl:inline">Download</span>
            </a>
          ) : (
            <Button variant="outline" size="sm" disabled aria-label="Download video" className="h-full rounded-none border-0 shadow-none focus-visible:ring-inset border-l px-4">
              <DownloadIcon /> <span className="hidden 2xl:inline">Download</span>
            </Button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1">
        {tab === 'storyboard' && hasStoryboard ? (
          <StoryboardPanel />
        ) : current ? (
          tab === 'preview' ? (
            <PreviewTab v={current} />
          ) : tab === 'editor' ? (
            <EditorTab v={current} />
          ) : tab === 'source' ? (
            <SourceTab v={current} />
          ) : tab === 'assets' ? (
            <AssetsTab v={current} />
          ) : (
            <PlanTab v={current} />
          )
        ) : null}
      </div>
    </div>
  );
}
