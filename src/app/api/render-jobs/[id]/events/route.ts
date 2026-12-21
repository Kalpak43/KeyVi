import { handleEvent, type JobEvent } from '@/lib/render-queue';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Job events from the render gateway (docs/HOSTING.md): bearer = the job's callback token. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]?.trim() ?? '';
  if (!token) return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  let ev: JobEvent;
  try {
    ev = (await req.json()) as JobEvent;
  } catch {
    return Response.json({ ok: false, error: 'body must be JSON' }, { status: 400 });
  }
  if (!ev || typeof ev !== 'object') return Response.json({ ok: false, error: 'body must be a JSON object' }, { status: 400 });
  const r = await handleEvent(id, token, ev);
  return Response.json(r.body, { status: r.status });
}
