import type { MessageRow, StoredAnnotation, StoredEvent, StoredUsage } from '@/db/schema';
import { getObjectOrNull, keyOfPublicUrl } from '../storage';
import { annotationImages, cropRegion, describeAnnotations, outlineImage, spanLegend } from './annotations';
import type { LlmMessage, LlmPart } from './llm/types';
import { updateMessage } from './messages';
import type { BeatMark } from './types';

/**
 * Pieces shared by the two Studio run loops: the old agent (agent.ts, hand-made decks and free generators) and the
 * harness (harness/index.ts, videos made with the kv runtime). Events, history, annotations, steer pickup, marks.
 */

export const MAX_HISTORY_MESSAGES = 16;
export const MAX_HISTORY_CHARS = 2500;
const FLUSH_MS = 700;

export class AgentFailure extends Error {}

export function trunc(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

// ----------------------------------------------------------------- history
export function historyMessages(rows: MessageRow[], currentUserId: number, currentAssistantId: number): LlmMessage[] {
  const out: LlmMessage[] = [];
  const push = (role: 'user' | 'assistant', text: string) => {
    if (!text.trim()) return;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push({ type: 'text', text: `\n${text}` });
    else out.push({ role, content: [{ type: 'text', text }] });
  };
  // a steer message was added to a run after that run started: it reads before the run's answer
  const key = (r: MessageRow) => (r.role === 'user' && r.pickedBy != null ? r.pickedBy - 0.5 + r.id / 1e9 : r.id);
  const rel = rows
    .filter((r) => r.id !== currentUserId && r.id !== currentAssistantId && r.pickedBy !== currentAssistantId && !(r.role === 'user' && (r.target === 'mcp' || r.status === 'queued' || r.status === 'steer')) && r.status !== 'running')
    .sort((a, b) => key(a) - key(b));
  for (const r of rel.slice(-MAX_HISTORY_MESSAGES)) {
    if (r.role === 'user') {
      const ann = r.annotations?.length ? ` [with ${r.annotations.length} annotation(s)]` : '';
      push('user', trunc(r.text, MAX_HISTORY_CHARS) + ann);
    } else {
      const rendered = r.versionNumbers?.length ? ` (rendered ${r.versionNumbers.map((n) => `v${n}`).join(', ')})` : '';
      const failed = r.status === 'failed' ? ` (this run failed: ${r.error ?? 'error'})` : r.status === 'cancelled' ? ' (this run was cancelled)' : '';
      push('assistant', trunc(r.text || '(no message)', MAX_HISTORY_CHARS) + rendered + failed);
    }
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

const ANNOTATION_CLOSING = 'The regions mark WHAT the user is pointing at. Find the matching element(s) in the deck source for those slides, then do what the request says.';

/** Each annotation as text plus its images; `closing` is the line after them (default: find the element in the deck). */
export async function annotationParts(projectId: string, ann: StoredAnnotation[], closing = ANNOTATION_CLOSING): Promise<LlmPart[]> {
  const parts: LlmPart[] = [];
  const descriptions = await describeAnnotations(projectId, ann);
  for (let i = 0; i < ann.length; i++) {
    const a = ann[i];
    const span = a.toFrame != null;
    parts.push({
      type: 'text',
      text: `Annotation ${i + 1}: ${descriptions[i]} — ${span ? `a contact sheet of the span in the next image${a.region ? ' (region outlined on every tile)' : ''}` : a.region ? 'the outlined area in the next image' : 'the whole frame (next image)'}.${span ? `\n${(await spanLegend(projectId, a)) ?? ''}` : ''}`,
    });
    const imgs = await annotationImages(a);
    if (imgs.outlined) parts.push({ type: 'image', mediaType: 'image/png', data: imgs.outlined.toString('base64') });
    if (imgs.crop) {
      parts.push({ type: 'text', text: `Crop of the marked region${span ? ' (start frame of the span)' : ''} of annotation ${i + 1}:` });
      parts.push({ type: 'image', mediaType: 'image/png', data: imgs.crop.toString('base64') });
    }
  }
  if (ann.length) parts.push({ type: 'text', text: closing });
  return parts;
}

/** The user turn that adds steer messages to a running job. */
export async function pickupParts(projectId: string, rows: MessageRow[], closing?: string): Promise<LlmPart[]> {
  const parts: LlmPart[] = [
    { type: 'text', text: `The user added ${rows.length === 1 ? 'this' : 'these'} while you were working. Treat ${rows.length === 1 ? 'it' : 'them'} as ${rows.length === 1 ? 'an update' : 'updates'} to the current task, not a separate job: do ${rows.length === 1 ? 'it' : 'them'} too, keep everything already done, and finish with one render that includes all changes.` },
  ];
  for (let i = 0; i < rows.length; i++) {
    parts.push({ type: 'text', text: `Update ${i + 1}:\n${rows[i].text}` });
    parts.push(...(await annotationParts(projectId, rows[i].annotations ?? [], closing)));
  }
  return parts;
}

/** Add parts to the conversation as a user turn (into the last turn when that is a user turn: tool results come first). */
export function addUser(conversation: LlmMessage[], parts: LlmPart[]) {
  const last = conversation[conversation.length - 1];
  if (last && last.role === 'user') last.content.push(...parts);
  else conversation.push({ role: 'user', content: parts });
}

/**
 * Storyboard frames the user marked on a request: per mark a line (beat, what it shows, the region) and the frame with
 * the region outlined, plus a crop of the region. Every phase gets them.
 */
export async function beatMarkParts(rows: MessageRow[], marks: BeatMark[] | undefined): Promise<LlmPart[]> {
  if (!marks?.length) return [];
  const parts: LlmPart[] = [
    { type: 'text', text: `The user marked ${marks.length === 1 ? 'a storyboard frame' : `${marks.length} storyboard frames`} with this request. An outlined region shows WHAT they point at; the request says what to change there.` },
  ];
  for (const [i, m] of marks.entries()) {
    const sb = rows.find((r) => r.id === m.storyboard)?.storyboard;
    const beat = sb?.scenes.flatMap((sc) => sc.beats)[m.beat - 1];
    const url = sb?.frames?.[m.beat - 1];
    const r = m.region;
    const where = r ? `the region at ${Math.round(r.x * 100)}%, ${Math.round(r.y * 100)}% of the frame, ${Math.round(r.w * 100)}% wide and ${Math.round(r.h * 100)}% tall` : 'the whole frame';
    parts.push({ type: 'text', text: `Mark ${i + 1}: beat ${m.beat}${beat ? ` (picture: ${beat.picture}${beat.say ? `; says "${beat.say}"` : ''})` : ''}, ${where}.` });
    const key = url ? keyOfPublicUrl(url) : null;
    const png = key ? await getObjectOrNull(key) : null;
    if (!png) continue;
    parts.push({ type: 'image', mediaType: 'image/png', data: (await outlineImage(png, r)).toString('base64') });
    if (r) parts.push({ type: 'text', text: `Crop of mark ${i + 1}:` }, { type: 'image', mediaType: 'image/png', data: (await cropRegion(png, r)).toString('base64') });
  }
  return parts;
}

// ------------------------------------------------------------------ events
export class EventLog {
  events: StoredEvent[] = [];
  versions: number[] = [];
  private timer: NodeJS.Timeout | null = null;
  private dirty = false;
  private chain: Promise<void> = Promise.resolve();
  constructor(private messageId: number) {}

  appendText(delta: string) {
    const last = this.events[this.events.length - 1];
    if (last && last.t === 'text') last.text += delta;
    else this.events.push({ t: 'text', text: delta });
    this.schedule();
  }
  push(e: StoredEvent) {
    this.events.push(e);
    this.schedule();
  }
  private schedule() {
    this.dirty = true;
    if (!this.timer) this.timer = setTimeout(() => void this.flush(), FLUSH_MS);
  }
  usage: StoredUsage | null = null;
  flush(extra?: Partial<{ text: string; status: MessageRow['status']; error: string | null }>): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.dirty = false;
    const snapshot = structuredClone(this.events);
    const versions = [...this.versions];
    const usage = this.usage ? structuredClone(this.usage) : undefined;
    this.chain = this.chain
      .then(() => updateMessage(this.messageId, { events: snapshot, versionNumbers: versions, ...(usage ? { usage } : {}), ...extra }))
      .catch((e) => console.error('[studio] could not save events', e));
    return this.chain;
  }
}

// ------------------------------------------------------------------ images
const seenImages = (n: number, again: string) =>
  `[${n === 1 ? 'image' : `${n} images`} removed from the history: you already looked at ${n === 1 ? 'it' : 'them'}. ${again} if you need to see ${n === 1 ? 'it' : 'them'}.]`;

/**
 * Images returned by tools are sent once, with the result that returned them; before the next results go in, every
 * earlier tool image is replaced by a note. Images re-sent on every later call were most of a run's input tokens.
 * The request's own images (the current video's sheet, annotations) are not tool results and stay.
 * Done just before new results are added, so each call's cached prefix stays the same up to the latest results.
 */
export function dropSeenImages(conversation: LlmMessage[], again = 'Call contact_sheet or get_frames again'): void {
  for (const m of conversation) {
    if (m.role !== 'user') continue;
    for (const p of m.content) {
      if (p.type !== 'tool_result' || !p.content.some((c) => c.type === 'image')) continue;
      const n = p.content.filter((c) => c.type === 'image').length;
      p.content = [...p.content.filter((c) => c.type !== 'image'), { type: 'text', text: seenImages(n, again) }];
    }
  }
}

/** Provider SDKs often put a JSON blob in the message; show just its message. */
export function humanError(raw: string, depth = 0): string {
  const i = raw.indexOf('{');
  if (i >= 0) {
    try {
      const j = JSON.parse(raw.slice(i)) as { error?: { message?: string; status?: string; code?: number } | string };
      const e = j.error;
      if (typeof e === 'string') return e;
      if (e?.message) return depth < 3 && e.message.includes('{') ? humanError(e.message, depth + 1) : `${e.message.trim()}${e.status ? ` (${e.status})` : ''}`;
    } catch {
      /* not json */
    }
  }
  return raw;
}
