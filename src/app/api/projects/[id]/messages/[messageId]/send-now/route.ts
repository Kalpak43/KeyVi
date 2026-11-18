import { getProject } from '@/lib/projects';
import { isRunning, NoProviderError, reconcileInterrupted, RunConflictError, startNext } from '@/lib/studio/agent';
import { getMessage, messageDto, setSteer } from '@/lib/studio/messages';
import { errMessage, fail, json } from '@/lib/studio/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** "Send now" on a queued request: add it to the running job (steer), or start it at once when nothing is running. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string; messageId: string }> }) {
  const { id, messageId } = await ctx.params;
  const mid = Number(messageId);
  if (!Number.isInteger(mid)) return fail(400, 'Bad message id.');
  if (!(await getProject(id))) return fail(404, 'Unknown project.');
  await reconcileInterrupted(id);
  const m = await getMessage(id, mid);
  if (!m || m.role !== 'user') return fail(404, 'No such request.');
  if (m.status === 'steer') return json({ message: messageDto(m) }, 202);
  if (m.status !== 'queued') return fail(409, 'That request is no longer waiting.');
  try {
    if (isRunning(id)) {
      const row = await setSteer(id, mid);
      if (row) {
        // the job may have ended right now: then it starts as a run of its own
        if (!isRunning(id)) await startNext(id).catch(() => {});
        return json({ message: messageDto(row) }, 202);
      }
      return fail(409, 'That request is no longer waiting.');
    }
    const assistant = await startNext(id, mid);
    if (!assistant) return fail(409, 'That request is no longer waiting.');
    return json({ message: messageDto(assistant) }, 202);
  } catch (e) {
    if (e instanceof RunConflictError) return fail(409, e.message);
    if (e instanceof NoProviderError) return fail(400, e.message);
    return fail(500, errMessage(e));
  }
}
