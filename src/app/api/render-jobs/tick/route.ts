import { timingSafeEqual } from 'node:crypto';
import { env } from '@/lib/env';
import { tick } from '@/lib/render-queue';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Reconcile + dispatch the render queue (cron, docs/HOSTING.md). Bearer CRON_SECRET; without one only in development. */
async function handle(req: Request) {
  const secret = env.cronSecret;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') return Response.json({ ok: false, error: 'CRON_SECRET is not set' }, { status: 503 });
  } else {
    const token = Buffer.from(/^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]?.trim() ?? '');
    const want = Buffer.from(secret);
    if (token.length !== want.length || !timingSafeEqual(token, want)) return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  try {
    return Response.json({ ok: true, ...(await tick()) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
