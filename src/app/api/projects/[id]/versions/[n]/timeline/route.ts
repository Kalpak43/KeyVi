import { getVersion } from '@/lib/projects';
import { errMessage, fail, intParam, json } from '@/lib/studio/http';
import { buildTimeline } from '@/lib/studio/timeline';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string; n: string }> }) {
  const { id, n } = await ctx.params;
  const num = intParam(n);
  if (!num.success) return fail(400, 'Bad version number.');
  const v = await getVersion(id, num.data);
  if (!v || v.status !== 'rendered') return fail(404, 'No such rendered version.');
  try {
    const t = await buildTimeline(id, v);
    if (!t) return fail(404, 'This version has no plan or video.');
    return json(t);
  } catch (e) {
    return fail(500, errMessage(e));
  }
}
