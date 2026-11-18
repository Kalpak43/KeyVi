'use server';

import type { Diagnostic } from '@/db/schema';
import { getProject, getVersion, versionArtifacts, versionFiles } from '@/lib/projects';
import { getObject, publicUrl } from '@/lib/storage';

/** Read-only helpers for the workspace tabs (source, assets, plan, diagnostics). */

export interface VersionFileInfo {
  path: string;
  kind: 'source' | 'asset';
  size: number;
  contentType: string;
  url: string;
}

export interface VersionData {
  files: VersionFileInfo[];
  diagnostics: Diagnostic[];
  report: string | null;
  plan: { url: string; size: number } | null;
}

const MAX_LINES = 3000;

export async function getVersionData(projectId: string, number: number): Promise<VersionData | null> {
  if (!(await getProject(projectId))) return null;
  const version = await getVersion(projectId, number);
  if (!version) return null;
  const [files, artifacts] = await Promise.all([versionFiles(version.id), versionArtifacts(version.id)]);
  const plan = artifacts.find((a) => a.kind === 'plan');
  return {
    files: files.map((f) => ({ path: f.path, kind: f.kind, size: f.size, contentType: f.contentType, url: publicUrl(f.key) })),
    diagnostics: version.lint?.diagnostics ?? [],
    report: version.lint?.report ?? null,
    plan: plan ? { url: publicUrl(plan.key), size: plan.size } : null,
  };
}

export interface TextResult {
  text: string;
  truncated: boolean;
  error?: string;
}

function clip(body: string): TextResult {
  const lines = body.split('\n');
  if (lines.length <= MAX_LINES) return { text: body, truncated: false };
  return { text: lines.slice(0, MAX_LINES).join('\n'), truncated: true };
}

export async function getSourceText(projectId: string, number: number, path: string): Promise<TextResult> {
  const version = await getVersion(projectId, number);
  if (!version) return { text: '', truncated: false, error: 'Version not found.' };
  const file = (await versionFiles(version.id)).find((f) => f.path === path && f.kind === 'source');
  if (!file) return { text: '', truncated: false, error: 'File not found.' };
  try {
    return clip((await getObject(file.key)).toString('utf8'));
  } catch {
    return { text: '', truncated: false, error: 'Could not load this file from the bucket.' };
  }
}

export async function getPlanText(projectId: string, number: number): Promise<TextResult> {
  const version = await getVersion(projectId, number);
  if (!version) return { text: '', truncated: false, error: 'Version not found.' };
  const plan = (await versionArtifacts(version.id)).find((a) => a.kind === 'plan');
  if (!plan) return { text: '', truncated: false, error: 'No plan: the deck was not planned (the render failed before planning).' };
  try {
    return clip((await getObject(plan.key)).toString('utf8'));
  } catch {
    return { text: '', truncated: false, error: 'Could not load plan.json from the bucket.' };
  }
}
