import { getProject } from '@/lib/projects';
import { errMessage, fail, json } from '@/lib/studio/http';
import { MAX_UPLOAD_BYTES, saveUpload, uploadDto } from '@/lib/studio/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!(await getProject(id))) return fail(404, 'Unknown project.');
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail(400, 'Expected a multipart form.');
  }
  const files = form.getAll('files').filter((f): f is File => typeof f !== 'string' && f.size > 0);
  if (!files.length) return fail(400, 'No files.');
  for (const f of files) if (f.size > MAX_UPLOAD_BYTES) return fail(400, `${f.name} is larger than 25 MB.`);
  try {
    const out = [];
    for (const f of files) out.push(uploadDto(await saveUpload(id, f.name, Buffer.from(await f.arrayBuffer()), f.type)));
    return json({ uploads: out });
  } catch (e) {
    return fail(500, errMessage(e));
  }
}
