import { z } from 'zod';
import { db } from '@/lib/db';
import { projects } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { getProject } from '@/lib/projects';
import { fail, json } from '@/lib/studio/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const body = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  chatUrl: z.union([z.string().trim().url().max(2000).refine((u) => /^https?:\/\//i.test(u), 'chatUrl must be an http(s) URL'), z.literal(''), z.null()]).optional(),
});

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!(await getProject(id))) return fail(404, 'Unknown project.');
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.data.title !== undefined) set.title = parsed.data.title;
  if (parsed.data.chatUrl !== undefined) set.chatUrl = parsed.data.chatUrl || null;
  await db().update(projects).set(set).where(eq(projects.id, id));
  return json({ ok: true });
}
