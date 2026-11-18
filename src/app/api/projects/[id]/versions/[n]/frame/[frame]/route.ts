import { getVersion } from '@/lib/projects';
import { errMessage, fail, intParam } from '@/lib/studio/http';
import { frameImage, loadPlan } from '@/lib/studio/timeline';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(req: Request, ctx: { params: Promise<{ id: string; n: string; frame: string }> }) {
  const { id, n, frame } = await ctx.params;
  const num = intParam(n);
  const fr = intParam(frame);
  if (!num.success || !fr.success || fr.data < 0) return fail(400, 'Bad version or frame.');
  const wParam = new URL(req.url).searchParams.get('w');
  const w = wParam ? Math.round(Number(wParam)) : 960;
  if (!Number.isFinite(w) || w < 16 || w > 3840) return fail(400, 'w must be 16..3840.');
  const v = await getVersion(id, num.data);
  if (!v || v.status !== 'rendered') return fail(404, 'No such rendered version.');
  try {
    const plan = await loadPlan(v);
    if (plan && fr.data >= plan.totalFrames) return fail(404, `Frame out of range (0..${plan.totalFrames - 1}).`);
    const png = await frameImage(id, v, fr.data, w);
    if (!png) return fail(404, 'Could not read that frame.');
    return new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' } });
  } catch (e) {
    return fail(500, errMessage(e));
  }
}
