import { getProject } from '@/lib/projects';
import { buildState } from '@/lib/studio/state';
import { fail, json } from '@/lib/studio/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const p = await getProject(id);
  if (!p) return fail(404, 'Unknown project.');
  return json(await buildState(p));
}
