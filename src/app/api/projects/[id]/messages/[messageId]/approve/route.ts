import { getProject } from '@/lib/projects';
import { isRunning, NoProviderError, reconcileInterrupted, RunConflictError, startRun } from '@/lib/studio/agent';
import { configuredProvider } from '@/lib/studio/llm';
import { createUserMessage, getMessage, listMessages, messageDto, optionsOf } from '@/lib/studio/messages';
import { isTier } from '@/lib/studio/types';
import { errMessage, fail, json } from '@/lib/studio/http';
import { db } from '@/lib/db';
import { messages } from '@/db/schema';
import { eq } from 'drizzle-orm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Approve a storyboard: a user message (kind 'approve') records it and the builder starts from the storyboard. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string; messageId: string }> }) {
  const { id, messageId } = await ctx.params;
  const mid = Number(messageId);
  if (!Number.isInteger(mid)) return fail(400, 'Bad message id.');
  if (!(await getProject(id))) return fail(404, 'Unknown project.');
  if (!configuredProvider()) return fail(400, 'No LLM provider is configured on this server.');
  const sb = await getMessage(id, mid);
  if (!sb || sb.kind !== 'storyboard' || !sb.storyboard) return fail(404, 'No storyboard with that id.');
  const all = await listMessages(id);
  if (all.some((m) => m.kind === 'approve' && m.options?.approves === mid)) return fail(409, 'That storyboard is already approved.');
  if (all.some((m) => m.kind === 'storyboard' && m.id > mid)) return fail(409, 'There is a newer storyboard; approve that one.');
  await reconcileInterrupted(id);
  if (isRunning(id)) return fail(409, 'A job is already running for this project.');
  // the toggles of the request this storyboard answers
  const asked = all.filter((m) => m.role === 'user' && m.id < mid && m.kind !== 'approve').at(-1);
  // a tier sent with the approval (JSON { tier }) overrides the request's: the build may get a stronger model than the plan
  const body = (await req.json().catch(() => ({}))) as { tier?: unknown };
  if (body.tier !== undefined && !isTier(body.tier)) return fail(400, 'tier must be steer, cruise or autopilot.');
  const options = { ...optionsOf(asked), ...(isTier(body.tier) ? { tier: body.tier } : {}) };
  const approve = await createUserMessage({ projectId: id, text: 'Approved the storyboard.', annotations: null, baseVersion: null, target: 'studio', kind: 'approve', options: { ...options, approves: mid } });
  try {
    const assistant = await startRun({ projectId: id, userMessageId: approve.id, text: approve.text, annotations: null, baseVersion: null, mode: 'build', options });
    return json({ message: messageDto(assistant) }, 202);
  } catch (e) {
    await db().delete(messages).where(eq(messages.id, approve.id)).catch(() => {});
    if (e instanceof RunConflictError) return fail(409, e.message);
    if (e instanceof NoProviderError) return fail(400, e.message);
    return fail(500, errMessage(e));
  }
}
