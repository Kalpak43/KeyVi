import { getProject } from '@/lib/projects';
import { deleteWaiting, getMessage } from '@/lib/studio/messages';
import { errMessage, fail, json } from '@/lib/studio/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Remove a request that is still waiting (queued, or sent with "Send now" and not yet taken). */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string; messageId: string }> }) {
  const { id, messageId } = await ctx.params;
  const mid = Number(messageId);
  if (!Number.isInteger(mid)) return fail(400, 'Bad message id.');
  if (!(await getProject(id))) return fail(404, 'Unknown project.');
  try {
    if (await deleteWaiting(id, mid)) return json({ ok: true });
    const m = await getMessage(id, mid);
    if (!m || m.role !== 'user') return fail(404, 'No such request.');
    return fail(409, 'That request has already been taken by a job.');
  } catch (e) {
    return fail(500, errMessage(e));
  }
}
