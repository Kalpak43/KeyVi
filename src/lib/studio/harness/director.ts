import type { LlmMessage, LlmPart, LlmTool } from '../llm/types';
import { listMessages, updateMessage } from '../messages';
import { applyOptions, parseStoryboard, storyboardText, SUBMIT_STORYBOARD } from '../storyboard';
import type { RequestOptions, Storyboard } from '../types';
import type { Workspace } from '../workspace';

/**
 * The director: one call that turns the request into a treatment (the existing Storyboard type, so the storyboard
 * card and panel keep working), with the tool `submit_treatment`.
 */
const beatProps = {
  picture: { type: 'string', description: 'The concrete things on screen and where they sit (big; the frame stays full).' },
  motion: { type: 'string', description: 'What changes, in the runtime\'s verbs: show/draw/travel/count/split/copy/focus/move/camera push or pull, a scene change (zoom-through)…' },
  say: { type: 'string', description: 'The spoken line for this beat (narration on): 3-14 words.' },
  words: { type: 'string', description: 'On-screen words, if any: a name or a number (0-3 words).' },
  sfx: { type: 'string', description: 'A sound effect where something lands (pop, whoosh, click, ding, success, error, rise, drop, snap, swoosh-soft).' },
};

export const SUBMIT_TREATMENT: LlmTool = {
  name: 'submit_treatment',
  description: 'Submit the whole treatment once. The builder makes the video from it beat by beat (beat n is one v.beat); with plan-first on, the user approves it first.',
  inputSchema: (() => {
    const s = structuredClone(SUBMIT_STORYBOARD.inputSchema) as { properties: Record<string, Record<string, unknown>> };
    s.properties.idea = { type: 'string', description: 'The ONE visual world of the film (the things in it and how it transforms), in one or two sentences.' };
    s.properties.look = { type: 'string', description: 'Palette roles with hex colours (bg, ink, muted, accent, accent2) and the fonts, chosen for THIS topic.' };
    s.properties.format = { type: 'string', description: 'The kind of video, then the shape and size, e.g. "Explainer · Short 1080x1920", "Promo · Long 1920x1080", "Data story · Square 1080x1080". Kinds: explainer, promo (ads, launches, kinetic type), announcement, data story, tutorial, other.' };
    s.properties.seconds = { type: 'number', description: 'Length in seconds (narration: spoken words / 165 * 60, plus silent holds).' };
    const beats = (((s.properties.scenes.items as Record<string, unknown>).properties as Record<string, Record<string, unknown>>).beats.items as Record<string, unknown>);
    beats.properties = beatProps;
    return s;
  })(),
};

/** The director's user turn: the request, the toggles, the uploads, and the treatment it revises (if any). */
export async function directTurn(projectId: string, text: string, ws: Workspace, o: RequestOptions, marks: LlmPart[]): Promise<LlmMessage> {
  const uploads = ws.list().filter((f) => f.path.startsWith('assets/'));
  const rows = await listMessages(projectId);
  const last = rows.filter((r) => r.kind === 'storyboard' && r.storyboard).at(-1);
  const lines = [
    `User request:\n${text}`,
    '',
    `Audio settings (the user's toggles, follow them exactly): narration ${o.narration ? 'ON' : 'OFF'}; music and sound effects ${o.sound ? 'ON' : 'OFF'}.`,
    `User uploads (${uploads.length}):`,
    uploads.length ? uploads.map((f) => `- ${f.path} (${f.size} bytes)`).join('\n') : '(none)',
  ];
  if (last?.storyboard) {
    lines.push('', 'Your latest treatment (the request above is the user\'s feedback on it: revise it and submit the whole treatment again):', '', storyboardText(last.storyboard));
  }
  return { role: 'user', content: [{ type: 'text', text: lines.join('\n') }, ...marks] };
}

/**
 * Validate and store a treatment. Plan-first: the assistant message becomes a storyboard card for approval. Otherwise
 * the treatment is kept on the message (no card: the build follows in the same run).
 */
export async function submitTreatment(messageId: number, input: unknown, o: RequestOptions, forApproval: boolean): Promise<{ ok: true; storyboard: Storyboard; detail: string } | { ok: false; error: string }> {
  const r = parseStoryboard(input);
  if (!r.ok) return { ok: false, error: r.error };
  const sb = applyOptions(r.storyboard, o);
  await updateMessage(messageId, forApproval ? { kind: 'storyboard', storyboard: sb } : { storyboard: sb });
  const beats = sb.scenes.reduce((n, s) => n + s.beats.length, 0);
  return { ok: true, storyboard: sb, detail: `${sb.scenes.length} scenes, ${beats} beats, ~${Math.round(sb.seconds)} s` };
}
