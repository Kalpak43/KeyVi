import { getProject } from '@/lib/projects';
import { NoProviderError, reconcileInterrupted, RunConflictError, startNext } from '@/lib/studio/agent';
import { messageDto } from '@/lib/studio/messages';
import { errMessage, fail, json } from '@/lib/studio/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Resume a paused queue (after Stop or a failed run): start the oldest queued request. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!(await getProject(id))) return fail(404, 'Unknown project.');
  await reconcileInterrupted(id);
  try {
    const assistant = await startNext(id);
    if (!assistant) return fail(404, 'Nothing is waiting in the queue.');
    return json({ message: messageDto(assistant) }, 202);
  } catch (e) {
    if (e instanceof RunConflictError) return fail(409, e.message);
    if (e instanceof NoProviderError) return fail(400, e.message);
    return fail(500, errMessage(e));
  }
}
