'use client';

import { BASE_PATH } from '@/lib/base-path';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { FolderXIcon, Loader2Icon, MessageSquareIcon, MonitorPlayIcon } from 'lucide-react';
import { toast } from '@/components/ui/toast';
import type { Annotation } from '@/lib/studio/types';
import { useProjectState } from '@/hooks/use-project-state';
import { useIsMobile } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Resizable, ResizableHandle, ResizablePanel } from '@/components/ui/resizable';
import { MainArea } from './MainArea';
import { Sidebar } from './Sidebar';
import { TAB_IDS, WorkspaceProvider, type BeatNote, type Highlight, type TabId, type WorkspaceCtx } from './context';

export function Workspace({
  projectId,
  initialVersion,
  initialTab,
}: {
  projectId: string;
  initialVersion: number | null;
  initialTab: string | null;
}) {
  const { state, error, notFound, refresh } = useProjectState(projectId);
  const [picked, setPicked] = useState<number | null>(initialVersion);
  const [tab, setTabState] = useState<TabId>(TAB_IDS.includes(initialTab as TabId) ? (initialTab as TabId) : 'preview');
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  const [beatMarks, setBeatMarks] = useState<BeatNote[]>([]);
  const [sbView, setSbView] = useState<{ storyboard: number | null; beat: number }>({ storyboard: null, beat: 1 });
  const knownLatest = useRef<number | null>(null);
  const mobile = useIsMobile();
  // on phones the workspace shows one pane at a time
  const [pane, setPane] = useState<'chat' | 'video'>('video');

  const latest = state?.versions[0]?.number ?? null;

  // Pick the newest rendered version at first; follow new versions when the user was on the newest.
  useEffect(() => {
    if (!state) return;
    const prev = knownLatest.current;
    knownLatest.current = latest;
    if (latest === null) return;
    setPicked((cur) => {
      if (cur === null || !state.versions.some((v) => v.number === cur)) {
        return (state.versions.find((v) => v.status === 'rendered') ?? state.versions[0]).number;
      }
      if (prev !== null && latest > prev && (cur === prev || state.running)) return latest;
      return cur;
    });
  }, [state, latest]);

  const version = picked;

  useEffect(() => {
    const q = new URLSearchParams();
    if (version) q.set('v', String(version));
    if (tab !== 'preview') q.set('tab', tab);
    const s = q.toString();
    window.history.replaceState(null, '', `${BASE_PATH}/projects/${projectId}${s ? `?${s}` : ''}`);
  }, [projectId, version, tab]);

  // a tab picked from the chat (a version card) brings the video pane forward on phones
  const setTab = useCallback((t: TabId) => {
    setTabState(t);
    setPane('video');
  }, []);
  const ctx = useMemo<WorkspaceCtx | null>(() => {
    if (!state) return null;
    return {
      projectId,
      state,
      version,
      selectVersion: setPicked,
      tab,
      setTab,
      annotations,
      addAnnotation: (a) => {
        setAnnotations((c) => [...c, a]);
        toast.success(a.toFrame != null ? (a.region ? 'Region and span attached to your message' : 'Span attached to your message') : a.region ? 'Region attached to your message' : 'Frame attached to your message');
      },
      removeAnnotation: (i) => setAnnotations((c) => c.filter((_, j) => j !== i)),
      clearAnnotations: () => setAnnotations([]),
      highlight,
      clearHighlight: () => setHighlight(null),
      beatMarks,
      addBeatMark: (m) => {
        setBeatMarks((c) => [...c, m]);
        toast.success(m.region ? `Region of beat ${m.beat} attached to your message` : `Beat ${m.beat} attached to your message`);
      },
      removeBeatMark: (i) => setBeatMarks((c) => c.filter((_, j) => j !== i)),
      clearBeatMarks: () => setBeatMarks([]),
      sbView,
      openStoryboard: (beat, storyboard) => {
        setSbView((v) => ({ storyboard: storyboard === undefined ? v.storyboard : storyboard, beat: beat ?? v.beat }));
        if (state.versions.length) setTabState('storyboard');
        setPane('video');
      },
      jumpTo: (a) => {
        setPicked(a.version);
        setTabState('editor');
        setPane('video');
        setHighlight((h) => ({ version: a.version, frame: a.frame, toFrame: a.toFrame, region: a.region, nonce: (h?.nonce ?? 0) + 1 }));
      },
      refresh,
    };
  }, [projectId, state, version, tab, setTab, annotations, highlight, beatMarks, sbView, refresh]);

  if (notFound) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-muted-foreground">
        <FolderXIcon className="size-8" />
        <p>This project does not exist.</p>
        <Link href="/" className={buttonVariants({ variant: 'outline' })}>
          Back to projects
        </Link>
      </div>
    );
  }
  if (!ctx) {
    return (
      <div className="flex h-full">
        <div className="w-full space-y-3 p-4 md:w-96 md:border-r">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-28 w-full" />
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <div className="hidden flex-1 p-4 md:block">
          <Skeleton className="aspect-video w-full max-w-3xl" />
        </div>
      </div>
    );
  }

  if (mobile) {
    const attached = annotations.length + beatMarks.length;
    const cell = 'flex flex-1 items-center justify-center gap-2 text-sm font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-selected:bg-muted aria-selected:text-foreground aria-selected:shadow-[inset_0_-2px_0_var(--primary)] [&_svg]:size-4';
    return (
      <WorkspaceProvider value={ctx}>
        <div className="flex h-full min-h-0 flex-col">
          <div role="tablist" aria-label="Pane" className="flex h-10 shrink-0 border-b">
            <button type="button" role="tab" aria-selected={pane === 'chat'} className={cn(cell, 'border-r')} onClick={() => setPane('chat')}>
              <MessageSquareIcon /> Chat
              {ctx.state.running ? (
                <Loader2Icon className="animate-spin text-primary" aria-label="Working" />
              ) : attached > 0 ? (
                <span className="min-w-5 bg-primary px-1 text-xs leading-5 text-primary-foreground" aria-label={`${attached} attached`}>
                  {attached}
                </span>
              ) : null}
            </button>
            <button type="button" role="tab" aria-selected={pane === 'video'} className={cell} onClick={() => setPane('video')}>
              <MonitorPlayIcon /> Video
            </button>
          </div>
          {/* both panes stay mounted so a draft, a selection or the playhead survive a switch */}
          <div className={cn('min-h-0 flex-1', pane !== 'chat' && 'hidden')}>
            <Sidebar />
          </div>
          <div className={cn('min-h-0 flex-1', pane !== 'video' && 'hidden')}>
            <MainArea />
          </div>
        </div>
      </WorkspaceProvider>
    );
  }

  return (
    <WorkspaceProvider value={ctx}>
      <Resizable orientation="horizontal" className="h-full">
        <ResizablePanel id="sidebar" defaultSize={30} minSize={22} maxSize={50} className="min-w-0">
          <Sidebar />
        </ResizablePanel>
        <ResizableHandle withHandle aria-label="Resize the chat" />
        <ResizablePanel id="main" minSize={40} className="min-w-0">
          <MainArea />
        </ResizablePanel>
      </Resizable>
    </WorkspaceProvider>
  );
}
