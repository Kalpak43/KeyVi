import { z } from 'zod';
import { getProject, latestVersion } from '@/lib/projects';
import { isRunning, NoProviderError, reconcileInterrupted, RunConflictError, startNext, startRun } from '@/lib/studio/agent';
import { AnnotationError, resolveAnnotations } from '@/lib/studio/annotations';
import { configuredProvider } from '@/lib/studio/llm';
import { createUserMessage, listMessages, messageDto, PARKED } from '@/lib/studio/messages';
import { errMessage, fail, json } from '@/lib/studio/http';
import { db } from '@/lib/db';
import { messages } from '@/db/schema';
import { eq } from 'drizzle-orm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const region = z.object({ x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive() });
const body = z.object({
  text: z.string().trim().min(1).max(20000),
  annotations: z
    .array(
      z.object({
        version: z.number().int().positive(),
        frame: z.number().int().min(0),
        toFrame: z.number().int().min(1).optional(),
        region: region.nullable(),
        note: z.string().max(1000).optional(),
      }),
    )
    .max(12)
    .optional(),
  baseVersion: z.number().int().positive().optional(),
  target: z.enum(['studio', 'mcp']).optional(),
  /** while a job is running: 'queue' (default) waits for its own run, 'now' is added to the running job */
  mode: z.enum(['queue', 'now']).optional(),
  /** composer toggles (missing = on) */
  options: z.object({ narration: z.boolean().optional(), sound: z.boolean().optional(), plan: z.boolean().optional(), tier: z.enum(['steer', 'cruise', 'autopilot']).optional() }).optional(),
  /** storyboard frames (or regions of them) the request points at */
  beats: z.array(z.object({ storyboard: z.number().int().positive(), beat: z.number().int().positive(), region: region.nullable() })).max(12).optional(),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const project = await getProject(id);
  if (!project) return fail(404, 'Unknown project.');
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  const b = parsed.data;

  const available = configuredProvider() !== null;
  const target = b.target ?? (available ? 'studio' : 'mcp');
  if (target === 'studio') {
    if (!available) return fail(400, 'No LLM provider is configured on this server; send the request to a Claude chat (target "mcp") instead.');
    await reconcileInterrupted(id);
  }
  const waiting = target === 'studio' && isRunning(id);

  let stored;
  try {
    stored = b.annotations?.length ? await resolveAnnotations(id, b.annotations) : null;
  } catch (e) {
    if (e instanceof AnnotationError) return fail(400, e.message);
    return fail(500, `Could not make the annotation images: ${errMessage(e)}`);
  }
  if (b.beats?.length) {
    const all = await listMessages(id);
    for (const m of b.beats) {
      const sb = all.find((r) => r.id === m.storyboard && r.kind === 'storyboard')?.storyboard;
      if (!sb) return fail(400, `beats: no storyboard ${m.storyboard} in this project.`);
      if (!sb.frames?.[m.beat - 1]) return fail(400, `beats: storyboard ${m.storyboard} has no frame for beat ${m.beat}.`);
    }
  }
  const baseVersion = b.baseVersion ?? b.annotations?.[0]?.version ?? (await latestVersion(id, true))?.number ?? null;
  const userMsg = await createUserMessage({ projectId: id, text: b.text, annotations: stored, baseVersion, target, error: target === 'mcp' && !b.target && !available ? PARKED : null, status: waiting ? (b.mode === 'now' ? 'steer' : 'queued') : undefined, options: b.options || b.beats?.length ? { ...b.options, ...(b.beats?.length ? { beats: b.beats } : {}) } : null });
  if (target === 'mcp') return json({ message: messageDto(userMsg) }, 202);

  if (waiting) {
    // the run may have ended since the check: then the queue must not be left waiting (unless it was stopped or failed)
    if (!isRunning(id)) {
      const last = (await listMessages(id)).filter((m) => m.role === 'assistant').at(-1);
      if (!last || last.status === 'done') await startNext(id).catch((e) => console.error('[studio] could not start the queue', e));
    }
    return json({ message: messageDto(userMsg) }, 202);
  }
  try {
    const assistant = await startRun({ projectId: id, userMessageId: userMsg.id, text: b.text, annotations: stored, baseVersion });
    return json({ message: messageDto(assistant) }, 202);
  } catch (e) {
    await db().delete(messages).where(eq(messages.id, userMsg.id)).catch(() => {});
    if (e instanceof RunConflictError) return fail(409, e.message);
    if (e instanceof NoProviderError) return fail(400, e.message);
    return fail(500, errMessage(e));
  }
}
