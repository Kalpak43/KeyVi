'use client';

import { createContext, useContext } from 'react';
import type { Annotation, ProjectState } from '@/lib/studio/types';

export type TabId = 'preview' | 'editor' | 'source' | 'assets' | 'plan';
export const TAB_IDS: TabId[] = ['preview', 'editor', 'source', 'assets', 'plan'];

/** A frame (and optional region) the editor should show, e.g. from a chip in the conversation. */
export interface Highlight {
  version: number;
  frame: number;
  toFrame?: number;
  region: Annotation['region'];
  nonce: number;
}

export interface WorkspaceCtx {
  projectId: string;
  state: ProjectState;
  version: number | null;
  selectVersion: (n: number) => void;
  tab: TabId;
  setTab: (t: TabId) => void;
  annotations: Annotation[];
  addAnnotation: (a: Annotation) => void;
  removeAnnotation: (i: number) => void;
  clearAnnotations: () => void;
  highlight: Highlight | null;
  clearHighlight: () => void;
  /** Open the editor on a version and frame. */
  jumpTo: (a: Pick<Annotation, 'version' | 'frame' | 'region' | 'toFrame'>) => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<WorkspaceCtx | null>(null);
export const WorkspaceProvider = Ctx.Provider;

export function useWorkspace(): WorkspaceCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useWorkspace outside WorkspaceProvider');
  return v;
}
