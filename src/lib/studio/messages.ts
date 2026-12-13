import { and, asc, eq, inArray } from 'drizzle-orm';
import { messages } from '@/db/schema';
import type { MessageRow, StoredAnnotation, StoredEvent, StoredOptions, StoredStoryboard, StoredUsage } from '@/db/schema';
import { db } from '../db';
import { publicUrl } from '../storage';
import { DEFAULT_OPTIONS, isTier, type MessageDTO, type RequestOptions, type ResolvedAnnotation } from './types';

export function annotationDto(a: StoredAnnotation): ResolvedAnnotation {
  return {
    version: a.version,
    frame: a.frame,
    region: a.region,
    ...(a.note ? { note: a.note } : {}),
    ...(a.toFrame != null ? { toFrame: a.toFrame, toTime: a.toTime, covers: a.covers } : {}),
    time: a.time,
    slide: a.slide,
    segment: a.segment,
    imageUrl: a.imageKey ? publicUrl(a.imageKey) : a.imageUrl,
  };
}

/** A request's toggles with the defaults filled in. */
export function optionsOf(m: Pick<MessageRow, 'options'> | null | undefined): RequestOptions {
  const o = m?.options ?? {};
  return {
    ...DEFAULT_OPTIONS,
    ...Object.fromEntries(Object.entries(o).filter(([k, v]) => k in DEFAULT_OPTIONS && typeof v === 'boolean')),
    tier: isTier(o.tier) ? o.tier : DEFAULT_OPTIONS.tier,
  };
}

/** `approvedIds`: storyboard messages that an 'approve' message points at (the state passes them). */
export function messageDto(m: MessageRow, approvedIds?: Set<number>): MessageDTO {
  return {
    id: m.id,
    role: m.role,
    text: m.text,
    annotations: m.annotations ? m.annotations.map(annotationDto) : null,
    baseVersion: m.baseVersion,
    target: m.target,
    status: m.status,
    pickedBy: m.pickedBy,
    events: m.events ?? [],
    versionNumbers: m.versionNumbers ?? [],
    usage: m.usage ?? null,
    kind: m.kind ?? null,
    options: m.options ?? null,
    storyboard: m.storyboard ?? null,
    ...(m.kind === 'storyboard' ? { approved: approvedIds?.has(m.id) ?? false } : {}),
    error: m.error,
    createdAt: m.createdAt.toISOString(),
    // assistant rows are written last when a run ends, so updated_at is the end time
    finishedAt: m.role === 'assistant' && m.status !== 'running' && m.status !== 'pending' ? m.updatedAt.toISOString() : null,
  };
}

export async function listMessages(projectId: string): Promise<MessageRow[]> {
  return db().select().from(messages).where(eq(messages.projectId, projectId)).orderBy(asc(messages.id));
}

export async function getMessage(projectId: string, id: number): Promise<MessageRow | undefined> {
  const [row] = await db()
    .select()
    .from(messages)
    .where(and(eq(messages.projectId, projectId), eq(messages.id, id)));
  return row;
}

export async function createUserMessage(input: {
  /** 'queued' / 'steer': sent while a run is going (default: done, or pending for MCP) */
  status?: 'queued' | 'steer';
  projectId: string;
  text: string;
  annotations: StoredAnnotation[] | null;
  baseVersion: number | null;
  target: 'studio' | 'mcp';
  /** 'parked' marker: a request stored only because no model was configured (see PARKED) */
  error?: string | null;
  options?: StoredOptions | null;
  kind?: 'approve' | null;
}): Promise<MessageRow> {
  const [row] = await db()
    .insert(messages)
    .values({
      projectId: input.projectId,
      role: 'user',
      text: input.text,
      annotations: input.annotations && input.annotations.length ? input.annotations : null,
      baseVersion: input.baseVersion,
      target: input.target,
      status: input.status ?? (input.target === 'mcp' ? 'pending' : 'done'),
      error: input.error ?? null,
      options: input.options ?? null,
      kind: input.kind ?? null,
    })
    .returning();
  return row;
}

export async function createAssistantMessage(projectId: string): Promise<MessageRow> {
  const [row] = await db()
    .insert(messages)
    .values({ projectId, role: 'assistant', text: '', status: 'running', events: [], versionNumbers: [] })
    .returning();
  return row;
}

export async function updateMessage(
  id: number,
  patch: Partial<{
    text: string;
    status: MessageRow['status'];
    events: StoredEvent[];
    versionNumbers: number[];
    usage: StoredUsage;
    error: string | null;
    kind: 'storyboard';
    storyboard: StoredStoryboard;
  }>,
): Promise<void> {
  await db()
    .update(messages)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(messages.id, id));
}

export async function pendingMcpRequests(projectId: string): Promise<MessageRow[]> {
  return db()
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.projectId, projectId),
        eq(messages.role, 'user'),
        eq(messages.target, 'mcp'),
        eq(messages.status, 'pending'),
      ),
    )
    .orderBy(asc(messages.id));
}

/** Mark pending MCP requests of a project done with the version they produced. */
export async function resolveRequests(projectId: string, ids: number[], versionNumber: number): Promise<number[]> {
  if (!ids.length) return [];
  const rows = await db()
    .update(messages)
    .set({ status: 'done', versionNumbers: [versionNumber], updatedAt: new Date() })
    .where(
      and(
        eq(messages.projectId, projectId),
        inArray(messages.id, ids),
        eq(messages.target, 'mcp'),
        eq(messages.status, 'pending'),
      ),
    )
    .returning({ id: messages.id });
  return rows.map((r) => r.id);
}

/** Stored in `error` of a user message that was parked because no model key is configured (not explicitly sent to MCP). */
export const PARKED = 'parked: no model connected';

/** A parked / pending MCP request, switched to an in-app run. */
export async function claimPending(projectId: string, id: number): Promise<MessageRow | undefined> {
  const [row] = await db()
    .update(messages)
    .set({ target: 'studio', status: 'done', error: null, updatedAt: new Date() })
    .where(and(eq(messages.projectId, projectId), eq(messages.id, id), eq(messages.role, 'user'), eq(messages.target, 'mcp'), eq(messages.status, 'pending')))
    .returning();
  return row;
}

const open = (projectId: string, statuses: Array<'queued' | 'steer'>) =>
  and(eq(messages.projectId, projectId), eq(messages.role, 'user'), inArray(messages.status, statuses));

/** Take every `steer` message of a project for a run (atomic: nothing is taken twice), in id order. */
export async function takeSteer(projectId: string, assistantId: number): Promise<MessageRow[]> {
  const rows = await db()
    .update(messages)
    .set({ status: 'done', pickedBy: assistantId, updatedAt: new Date() })
    .where(open(projectId, ['steer']))
    .returning();
  return rows.sort((a, b) => a.id - b.id);
}

/** Claim for a run of its own: one message by id, else every steer message, else the oldest queued one. */
export async function claimForRun(projectId: string, id?: number): Promise<{ main: MessageRow; extra: MessageRow[] } | null> {
  if (id === undefined) {
    const steers = await db().update(messages).set({ status: 'done', updatedAt: new Date() }).where(open(projectId, ['steer'])).returning();
    if (steers.length) {
      steers.sort((a, b) => a.id - b.id);
      return { main: steers[0], extra: steers.slice(1) };
    }
  }
  const [oldest] = id !== undefined ? [{ id }] : await db().select({ id: messages.id }).from(messages).where(open(projectId, ['queued'])).orderBy(asc(messages.id)).limit(1);
  if (!oldest) return null;
  const [row] = await db()
    .update(messages)
    .set({ status: 'done', updatedAt: new Date() })
    .where(and(open(projectId, ['queued', 'steer']), eq(messages.id, oldest.id)))
    .returning();
  return row ? { main: row, extra: [] } : null;
}

/** Put claimed messages back in the queue (a run could not start). */
export async function requeue(ids: number[]): Promise<void> {
  if (ids.length) await db().update(messages).set({ status: 'queued', pickedBy: null }).where(inArray(messages.id, ids));
}

/** Steer messages nobody took go back to the queue. */
export async function steerToQueue(projectId: string): Promise<void> {
  await db().update(messages).set({ status: 'queued' }).where(open(projectId, ['steer']));
}

export async function setSteer(projectId: string, id: number): Promise<MessageRow | undefined> {
  const [row] = await db().update(messages).set({ status: 'steer', updatedAt: new Date() }).where(and(open(projectId, ['queued']), eq(messages.id, id))).returning();
  return row;
}

export async function deleteWaiting(projectId: string, id: number): Promise<MessageRow | undefined> {
  const [row] = await db().delete(messages).where(and(open(projectId, ['queued', 'steer']), eq(messages.id, id))).returning();
  return row;
}

export async function hasQueued(projectId: string): Promise<boolean> {
  const [r] = await db().select({ id: messages.id }).from(messages).where(open(projectId, ['queued', 'steer'])).limit(1);
  return !!r;
}

export async function setPickedVersions(assistantId: number, versions: number[]): Promise<void> {
  await db().update(messages).set({ versionNumbers: versions }).where(eq(messages.pickedBy, assistantId));
}
