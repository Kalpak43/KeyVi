import { getProject } from '@/lib/projects';
import { fail, intParam, json } from '@/lib/studio/http';
import { deleteUpload } from '@/lib/studio/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string; uploadId: string }> }) {
  const { id, uploadId } = await ctx.params;
  if (!(await getProject(id))) return fail(404, 'Unknown project.');
  const n = intParam(uploadId);
  if (!n.success) return fail(400, 'Bad upload id.');
  if (!(await deleteUpload(id, n.data))) return fail(404, 'Unknown upload.');
  return json({ ok: true });
}
