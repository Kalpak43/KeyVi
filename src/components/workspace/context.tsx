'use client';

import { createContext, useContext } from 'react';
import type { Annotation, BeatMark, ProjectState } from '@/lib/studio/types';

export type TabId = 'preview' | 'editor' | 'storyboard' | 'source' | 'assets' | 'plan';
export const TAB_IDS: TabId[] = ['preview', 'editor', 'storyboard', 'source', 'assets', 'plan'];

/** A storyboard frame (or region) attached to the next message, with its frame image for the chip. */
export type BeatNote = BeatMark & { url: string };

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
  /** storyboard frames (or regions) attached to the next message */
  beatMarks: BeatNote[];
  addBeatMark: (m: BeatNote) => void;
  removeBeatMark: (i: number) => void;
  clearBeatMarks: () => void;
  /** what the storyboard panel shows: a storyboard (null = the latest) and a 1-based beat */
  sbView: { storyboard: number | null; beat: number };
  /** Show the storyboard panel on a beat (and a storyboard other than the latest). */
  openStoryboard: (beat?: number, storyboard?: number | null) => void;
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
