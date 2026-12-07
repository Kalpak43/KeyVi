import { eq, inArray } from 'drizzle-orm';
import { artifacts } from '@/db/schema';
import type { Project } from '@/db/schema';
import { db } from '../db';
import { configuredProvider } from './llm';
import { listVersions } from '../projects';
import { publicUrl } from '../storage';
import { isRunning, reconcileInterrupted } from './agent';
import { listMessages, messageDto } from './messages';
import type { ProjectState, VersionDTO } from './types';
import { listUploads, uploadDto } from './uploads';

export const agentAvailable = () => configuredProvider() !== null;

export async function buildState(project: Project): Promise<ProjectState> {
  await reconcileInterrupted(project.id);
  const [vs, msgs, ups] = await Promise.all([listVersions(project.id), listMessages(project.id), listUploads(project.id)]);
  const arts = vs.length
    ? await db()
        .select()
        .from(artifacts)
        .where(inArray(artifacts.versionId, vs.map((v) => v.id)))
    : [];
  const byVersion = new Map<number, Map<string, string>>();
  const ids = new Set(vs.map((v) => v.id));
  for (const a of arts) {
    if (!ids.has(a.versionId)) continue;
    if (!byVersion.has(a.versionId)) byVersion.set(a.versionId, new Map());
    byVersion.get(a.versionId)!.set(a.kind, a.key);
  }
  const versions: VersionDTO[] = vs.map((v) => {
    const m = byVersion.get(v.id);
    const video = m?.get('video');
    const sheet = m?.get('sheet');
    return {
      number: v.number,
      status: v.status,
      note: v.note,
      entry: v.entry,
      createdAt: v.createdAt.toISOString(),
      error: v.error,
      result: v.result
        ? { frames: v.result.frames, width: v.result.width, height: v.result.height, fps: v.result.fps, seconds: v.result.seconds, size: v.result.size }
        : null,
      warnings: v.lint?.warnings ?? 0,
      errors: v.lint?.errors ?? 0,
      videoUrl: video ? publicUrl(video) : null,
      sheetUrl: sheet ? publicUrl(sheet) : null,
    };
  });
  const cfg = configuredProvider();
  const available = cfg !== null;
  const approved = new Set(msgs.flatMap((m) => (m.kind === 'approve' && m.options?.approves ? [m.options.approves] : [])));
  return {
    project: { id: project.id, title: project.title, origin: project.origin, chatUrl: project.chatUrl },
    agent: { available, provider: cfg?.id ?? null, model: cfg?.model ?? null },
    running: msgs.some((m) => m.role === 'assistant' && m.status === 'running'),
    versions,
    messages: msgs.map((m) => messageDto(m, approved)),
    uploads: ups.map(uploadDto),
  };
}

export { isRunning, eq };
