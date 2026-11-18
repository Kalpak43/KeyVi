import { getProject } from '@/lib/projects';
import { cancelRun } from '@/lib/studio/agent';
import { fail, json } from '@/lib/studio/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!(await getProject(id))) return fail(404, 'Unknown project.');
  await cancelRun(id);
  return json({ ok: true });
}
