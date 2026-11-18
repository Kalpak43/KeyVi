import { getProject, latestVersion } from '@/lib/projects';
import { isRunning, NoProviderError, reconcileInterrupted, RunConflictError, startRun } from '@/lib/studio/agent';
import { configuredProvider } from '@/lib/studio/llm';
import { claimPending, getMessage, listMessages, messageDto } from '@/lib/studio/messages';
import { errMessage, fail, json } from '@/lib/studio/http';
import { db } from '@/lib/db';
import { messages } from '@/db/schema';
import { eq } from 'drizzle-orm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** "Run now": start an in-app run for a pending request that was saved for a Claude chat. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string; messageId: string }> }) {
  const { id, messageId } = await ctx.params;
  const mid = Number(messageId);
  if (!Number.isInteger(mid)) return fail(400, 'Bad message id.');
  if (!(await getProject(id))) return fail(404, 'Unknown project.');
  if (!configuredProvider()) return fail(400, 'No LLM provider is configured on this server.');
  await reconcileInterrupted(id);
  if (isRunning(id)) return fail(409, 'A job is already running for this project.');
  let row = await claimPending(id, mid);
  let retry = false;
  let extra: number[] = [];
  if (!row) {
    // retry: a user message whose latest answering assistant run failed or was cancelled (or that has none)
    const m = await getMessage(id, mid);
    if (!m || m.role !== 'user') return fail(404, 'No such request.');
    if (m.status === 'pending') return fail(404, 'No pending request with that id.');
    if (m.status === 'queued' || m.status === 'steer') return fail(400, 'That request is waiting in the queue; use Send now or Resume.');
    const all = await listMessages(id);
    const answer = all.find((r) => r.role === 'assistant' && (m.pickedBy != null ? r.id === m.pickedBy : r.id > m.id));
    if (answer && answer.status !== 'failed' && answer.status !== 'cancelled') return fail(400, 'That request already has an answer; send a new message instead.');
    // the run took more messages with Send now: they belong to the retry too
    extra = answer ? all.filter((r) => r.role === 'user' && r.pickedBy === answer.id).map((r) => r.id) : [];
    row = m.pickedBy != null ? (all.filter((r) => r.role === 'user' && r.pickedBy == null && r.id < answer!.id && r.status !== 'queued' && r.status !== 'steer').at(-1) ?? m) : m;
    extra = extra.filter((x) => x !== row!.id);
    retry = true;
  }
  try {
    const baseVersion = row.baseVersion ?? (await latestVersion(id, true))?.number ?? null;
    const assistant = await startRun({ projectId: id, userMessageId: row.id, text: row.text, annotations: row.annotations ?? null, baseVersion, extraMessageIds: extra });
    return json({ message: messageDto(assistant) }, 202);
  } catch (e) {
    // give a claimed request back to the pending list
    if (!retry) await db().update(messages).set({ target: 'mcp', status: 'pending' }).where(eq(messages.id, row.id)).catch(() => {});
    if (e instanceof RunConflictError) return fail(409, e.message);
    if (e instanceof NoProviderError) return fail(400, e.message);
    return fail(500, errMessage(e));
  }
}
