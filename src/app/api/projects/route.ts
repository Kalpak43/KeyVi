import { z } from 'zod';
import { createProject, setTitle } from '@/lib/projects';
import { configuredProvider } from '@/lib/studio/llm';
import { startRun } from '@/lib/studio/agent';
import { createUserMessage, PARKED } from '@/lib/studio/messages';
import { saveUpload, MAX_UPLOAD_BYTES } from '@/lib/studio/uploads';
import { errMessage, fail, json, titleFromPrompt } from '@/lib/studio/http';
import { DEFAULT_OPTIONS, isTier, type Tier } from '@/lib/studio/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const sizeRe = /^\d{2,4}x\d{2,4}$/;

export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail(400, 'Expected a multipart form.');
  }
  const prompt = String(form.get('prompt') ?? '').trim();
  if (!prompt) return fail(400, 'prompt is required.');
  const size = form.get('size') ? String(form.get('size')) : undefined;
  const fpsRaw = form.get('fps') ? String(form.get('fps')) : undefined;
  if (size && !sizeRe.test(size)) return fail(400, 'size must look like 1920x1080.');
  const fps = fpsRaw ? z.coerce.number().int().safeParse(fpsRaw) : undefined;
  if (fps && (!fps.success || ![24, 25, 30, 60].includes(fps.data))) return fail(400, 'fps must be 24, 25, 30 or 60.');

  // composer toggles: "0" turns one off (missing = on)
  const flag = (k: string) => form.get(k) !== '0';
  const tierRaw = form.get('tier');
  if (tierRaw !== null && !isTier(String(tierRaw))) return fail(400, 'tier must be steer, cruise or autopilot.');
  const options = { narration: flag('narration'), sound: flag('sound'), plan: flag('plan'), tier: tierRaw !== null && isTier(String(tierRaw)) ? (String(tierRaw) as Tier) : DEFAULT_OPTIONS.tier };

  const files = form.getAll('files').filter((f): f is File => typeof f !== 'string' && f.size > 0);
  for (const f of files) if (f.size > MAX_UPLOAD_BYTES) return fail(400, `${f.name} is larger than 25 MB.`);

  const project = await createProject(titleFromPrompt(prompt), 'studio');
  try {
    for (const f of files) await saveUpload(project.id, f.name, Buffer.from(await f.arrayBuffer()), f.type);
  } catch (e) {
    return fail(500, `Could not store the uploads: ${errMessage(e)}`);
  }
  const canvasNote = [size ? `canvas ${size}` : '', fps?.success ? `${fps.data} fps` : ''].filter(Boolean).join(', ');
  const available = configuredProvider() !== null;
  const msg = await createUserMessage({ projectId: project.id, text: available || !canvasNote ? prompt : `${prompt}\n\n(Use ${canvasNote}.)`, annotations: null, baseVersion: null, target: available ? 'studio' : 'mcp', error: available ? null : PARKED, options });
  void setTitle;
  if (available) {
    try {
      await startRun({
        projectId: project.id,
        userMessageId: msg.id,
        text: canvasNote ? `${prompt}\n\n(Use ${canvasNote}.)` : prompt,
        annotations: null,
        baseVersion: null,
        options,
      });
    } catch (e) {
      console.error('[studio] could not start generation', e);
    }
  }
  return json({ id: project.id }, 201);
}
