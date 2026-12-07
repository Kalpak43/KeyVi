'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { FolderXIcon } from 'lucide-react';
import { toast } from '@/components/ui/toast';
import type { Annotation } from '@/lib/studio/types';
import { useProjectState } from '@/hooks/use-project-state';
import { buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Resizable, ResizableHandle, ResizablePanel } from '@/components/ui/resizable';
import { MainArea } from './MainArea';
import { Sidebar } from './Sidebar';
import { TAB_IDS, WorkspaceProvider, type Highlight, type TabId, type WorkspaceCtx } from './context';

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
  const knownLatest = useRef<number | null>(null);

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
    window.history.replaceState(null, '', `/projects/${projectId}${s ? `?${s}` : ''}`);
  }, [projectId, version, tab]);

  const setTab = useCallback((t: TabId) => setTabState(t), []);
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
      jumpTo: (a) => {
        setPicked(a.version);
        setTabState('editor');
        setHighlight((h) => ({ version: a.version, frame: a.frame, toFrame: a.toFrame, region: a.region, nonce: (h?.nonce ?? 0) + 1 }));
      },
      refresh,
    };
  }, [projectId, state, version, tab, setTab, annotations, highlight, refresh]);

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
        <div className="w-96 space-y-3 border-r p-4">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-28 w-full" />
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <div className="flex-1 p-4">
          <Skeleton className="aspect-video w-full max-w-3xl" />
        </div>
      </div>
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
