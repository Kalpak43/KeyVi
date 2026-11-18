import { and, eq, inArray } from 'drizzle-orm';
import { messages } from '@/db/schema';
import type { MessageRow, StoredAnnotation, StoredEvent, StoredUsage } from '@/db/schema';
import { db } from '../db';
import * as s2v from '../s2v';
import { annotationImages, describeAnnotations, spanLegend } from './annotations';
import { buildContactSheet, sheetLegend } from './sheet';
import { getVersion, latestVersion } from '../projects';
import { getProvider, type LlmProvider } from './llm';
import type { LlmMessage, LlmPart, LlmToolResultPart } from './llm/types';
import { claimForRun, createAssistantMessage, listMessages, requeue, setPickedVersions, steerToQueue, takeSteer, updateMessage } from './messages';
import { executeTool, summarise, TOOLS } from './tools';
import { addUsage, emptyUsage } from './usage';
import { Workspace } from './workspace';

const MAX_TURNS = 40;
const MAX_HISTORY_MESSAGES = 16;
const MAX_HISTORY_CHARS = 2500;
const FLUSH_MS = 700;

// ---------------------------------------------------------------- registry
interface LiveRun {
  controller: AbortController;
  messageId: number;
}
const g = globalThis as unknown as { __s2vStudioRuns?: Map<string, LiveRun> };
const runs = (): Map<string, LiveRun> => (g.__s2vStudioRuns ??= new Map());

export const isRunning = (projectId: string) => runs().has(projectId);

export class RunConflictError extends Error {}
export class NoProviderError extends Error {}

/** Assistant messages still `running` with no live run (server restarted or hot-reloaded) are marked failed. */
export async function reconcileInterrupted(projectId: string): Promise<void> {
  if (runs().has(projectId)) return;
  await steerToQueue(projectId);
  await db()
    .update(messages)
    .set({ status: 'failed', error: 'interrupted by a server restart', updatedAt: new Date() })
    .where(and(eq(messages.projectId, projectId), eq(messages.role, 'assistant'), eq(messages.status, 'running')));
}

export async function cancelRun(projectId: string): Promise<boolean> {
  const live = runs().get(projectId);
  if (!live) {
    await reconcileInterrupted(projectId);
    return false;
  }
  live.controller.abort();
  await updateMessage(live.messageId, { status: 'cancelled', error: 'cancelled by the user' });
  return true;
}

// ------------------------------------------------------------------ prompt
const PREAMBLE = `You are the video author inside s2v Studio, a web editor where a user makes and edits videos by prompting. You turn HTML slide decks into MP4 videos with the s2v tool: you write keyframe slides and the tool makes the in-betweens (the guide below describes the tool).

You work on a WORKSPACE of files with these tools: list_files, read_file, write_file, edit_file, delete_file, lint, render, contact_sheet, get_frames. Workflow:
1. LOOK first. For an edit you are given the current video as a contact sheet (one labelled tile per keyframe and transition) before the annotations: study it before reading source. Map each annotation to the keyframe it sits on (its slide number and time). Use contact_sheet (mode "range" for one transition or hold) or get_frames for more detail. Then read the relevant files (list_files, read_file) before changing anything.
2. Write or edit the deck with the file tools. For change requests make TARGETED edits (edit_file) and leave everything else exactly as it is: same text, timings, colours, ids and layout unless the user asked to change them. Do not rewrite the deck from scratch for a small change.
3. Run lint and fix errors (warnings too where they matter).
4. render. Every render becomes a new immutable version and returns its contact sheet (and, for annotated requests, each annotated frame again after your change). Compare it with the request and the before images; when it does not match, fix and render again (use contact_sheet range or get_frames to inspect a transition, small text or the area the user pointed at). Never finish without having looked at the latest render.
5. Finish with a short plain-language message for the user: what you made or changed, in a few sentences, no code, no file names unless useful. ALWAYS end with a successful render: edits you do not render are lost.

Rules:
- User uploads (images, logos, files) are in the workspace under assets/... Reference them by that path (e.g. <img src="assets/logo.png">) and never overwrite them.
- Fonts: never write font files. Pass Google Fonts in the \`fonts\` input of lint/render (list every family the deck uses on each call) and link fonts/fonts.css from the deck. Files fonts/*.ttf and fonts/fonts.css that already exist in the workspace come from earlier renders.
- Annotations: when the user marks a frame, the outlined rectangle shows WHAT they are pointing at (the picture after the text; a crop of the area may follow). It is not an instruction by itself: find the element or elements in the deck source that draw that area on that slide (use the slide number, time and the position of the region), and apply the user's request to them. If the frame is a transition, the marked thing belongs to the outgoing slide or to the elements that morph.
- Spans: an annotation that is a span ("span frames A–B") points at a stretch of time, shown as a contact sheet of that stretch. The request may be about timing (hold lengths via data-duration, transition kind/length/ease, when elements enter or exit, morph delays) as much as about content: map the span to the slides and transitions it lists.
- The entry file of this project is given in each request. Keep it unless the user asks otherwise.
- Be economical: do not render again without a reason, and do not repeat tool calls.

---

`;

let guideCache: { at: number; text: string } | null = null;
async function systemPrompt(): Promise<string> {
  if (!guideCache || Date.now() - guideCache.at > 10 * 60_000) {
    guideCache = { at: Date.now(), text: await s2v.guide() };
  }
  return PREAMBLE + guideCache.text;
}

// ----------------------------------------------------------------- history
function trunc(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

function historyMessages(rows: MessageRow[], currentUserId: number, currentAssistantId: number): LlmMessage[] {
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

async function annotationParts(projectId: string, ann: StoredAnnotation[]): Promise<LlmPart[]> {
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
  if (ann.length) {
    parts.push({ type: 'text', text: 'The regions mark WHAT the user is pointing at. Find the matching element(s) in the deck source for those slides, then do what the request says.' });
  }
  return parts;
}

/** The user turn that adds steer messages to a running job. */
async function pickupParts(projectId: string, rows: MessageRow[]): Promise<LlmPart[]> {
  const parts: LlmPart[] = [
    { type: 'text', text: `The user added ${rows.length === 1 ? 'this' : 'these'} while you were working. Treat ${rows.length === 1 ? 'it' : 'them'} as ${rows.length === 1 ? 'an update' : 'updates'} to the current task, not a separate job: do ${rows.length === 1 ? 'it' : 'them'} too, keep everything already done, and finish with one render that includes all changes.` },
  ];
  for (let i = 0; i < rows.length; i++) {
    parts.push({ type: 'text', text: `Update ${i + 1}:\n${rows[i].text}` });
    parts.push(...(await annotationParts(projectId, rows[i].annotations ?? [])));
  }
  return parts;
}

/** Add parts to the conversation as a user turn (into the last turn when that is a user turn: tool results come first). */
function addUser(conversation: LlmMessage[], parts: LlmPart[]) {
  const last = conversation[conversation.length - 1];
  if (last && last.role === 'user') last.content.push(...parts);
  else conversation.push({ role: 'user', content: parts });
}

async function currentTurn(opts: {
  projectId: string;
  text: string;
  ws: Workspace;
  annotations: StoredAnnotation[] | null;
}): Promise<LlmMessage> {
  const parts: LlmPart[] = [];
  const files = opts.ws.list();
  parts.push({
    type: 'text',
    text: [
      `User request:\n${opts.text}`,
      '',
      opts.ws.baseVersion ? `This request is about version v${opts.ws.baseVersion}. The workspace holds that version's files (plus the user's uploads).` : 'This is a new video: the workspace holds only the user\'s uploads (if any).',
      `Entry file: ${opts.ws.entry}`,
      `Workspace files (${files.length}):`,
      files.length ? files.map((f) => `- ${f.path} (${f.size} bytes)`).join('\n') : '(empty)',
    ].join('\n'),
  });
  if (opts.ws.baseVersion) {
    try {
      const bv = await getVersion(opts.projectId, opts.ws.baseVersion);
      if (bv?.status === 'rendered') {
        const sheet = await buildContactSheet({ projectId: opts.projectId, version: bv.number, mode: 'keyframes', width: 400 });
        parts.push({ type: 'text', text: `This is the current video (v${bv.number}). ${sheetLegend(sheet, 4)}` });
        parts.push({ type: 'image', mediaType: 'image/png', data: sheet.png.toString('base64') });
      }
    } catch (e) {
      console.warn('[studio] could not attach the current video sheet:', e instanceof Error ? e.message : e);
    }
  }
  parts.push(...(await annotationParts(opts.projectId, opts.annotations ?? [])));
  return { role: 'user', content: parts };
}

// ------------------------------------------------------------------ events
class EventLog {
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

// ------------------------------------------------------------------- run
export interface StartRunInput {
  projectId: string;
  userMessageId: number;
  text: string;
  annotations: StoredAnnotation[] | null;
  baseVersion: number | null;
  /** more user messages that belong to this run from its start (a retry of a run that took steer messages) */
  extraMessageIds?: number[];
}

/** Start a run in the background. Returns the (running) assistant message row. */
export async function startRun(input: StartRunInput): Promise<MessageRow> {
  const provider = getProvider();
  if (!provider) throw new NoProviderError('No LLM provider is configured (set GEMINI_API_KEY, ANTHROPIC_API_KEY or OPENAI_API_KEY).');
  if (runs().has(input.projectId)) throw new RunConflictError('A job is already running for this project.');
  // register before the first await so a concurrent request / state poll cannot slip in
  const controller = new AbortController();
  const live: LiveRun = { controller, messageId: 0 };
  runs().set(input.projectId, live);
  let assistant: MessageRow;
  try {
    assistant = await createAssistantMessage(input.projectId);
  } catch (e) {
    runs().delete(input.projectId);
    throw e;
  }
  live.messageId = assistant.id;
  let ok = false;
  void runAgent(provider, input, assistant.id, controller)
    .then((o) => void (ok = o === 'done'))
    .catch((e) => console.error('[studio] run crashed', e))
    .finally(async () => {
      if (runs().get(input.projectId) === live) runs().delete(input.projectId);
      try {
        // done: steer messages nobody took run next (together), then the queue goes on. Otherwise the queue is paused.
        if (ok) await startNext(input.projectId);
        else await steerToQueue(input.projectId);
      } catch (e) {
        console.error('[studio] could not continue the queue', e);
      }
    });
  return assistant;
}

/**
 * Start a run for the waiting messages of a project: all `steer` ones together, else the oldest `queued` one.
 * Returns null when nothing waits. Throws RunConflictError while a run is going.
 */
export async function startNext(projectId: string, onlyId?: number): Promise<MessageRow | null> {
  if (runs().has(projectId)) throw new RunConflictError('A job is already running for this project.');
  const claim = await claimForRun(projectId, onlyId);
  if (!claim) return null;
  const all = [claim.main, ...claim.extra];
  try {
    return await startRun({
      projectId,
      userMessageId: claim.main.id,
      text: claim.main.text,
      annotations: claim.main.annotations ?? null,
      baseVersion: claim.main.baseVersion ?? (await latestVersion(projectId, true))?.number ?? null,
      extraMessageIds: claim.extra.map((m) => m.id),
    });
  } catch (e) {
    await requeue(all.map((m) => m.id));
    throw e;
  }
}

async function runAgent(provider: LlmProvider, input: StartRunInput, messageId: number, controller: AbortController): Promise<'done' | 'failed'> {
  const log = new EventLog(messageId);
  const signal = controller.signal;
  let finalText = '';
  try {
    const ws = await Workspace.create(input.projectId, input.baseVersion);
    // messages that belong to this run from the start (retry of a run that had taken steer messages)
    let extra: MessageRow[] = [];
    if (input.extraMessageIds?.length) {
      extra = await db().update(messages).set({ status: 'done', pickedBy: messageId }).where(and(eq(messages.projectId, input.projectId), inArray(messages.id, input.extraMessageIds))).returning();
      extra.sort((a, b) => a.id - b.id);
    }
    const rows = await listMessages(input.projectId);
    const history = historyMessages(rows, input.userMessageId, messageId);
    const turn = await currentTurn({ projectId: input.projectId, text: input.text, ws, annotations: input.annotations });
    if (extra.length) {
      turn.content.push(...(await pickupParts(input.projectId, extra)));
      log.push({ t: 'pickup', ids: extra.map((m) => m.id) });
    }
    const conversation: LlmMessage[] = [...history];
    // history never ends with a user turn that would merge with the request: merge explicitly
    const lastH = conversation[conversation.length - 1];
    if (lastH && lastH.role === 'user') lastH.content.push(...turn.content);
    else conversation.push(turn);
    const system = await systemPrompt();

    let nudges = 0;
    let pickNudges = 0;
    let cutoffs = 0;
    // steer messages taken after the last good render: the run may not finish before it renders again
    let unrendered: MessageRow[] = extra;
    const pickup = async (): Promise<boolean> => {
      const got = await takeSteer(input.projectId, messageId);
      if (!got.length) return false;
      unrendered = [...unrendered, ...got];
      log.push({ t: 'pickup', ids: got.map((m) => m.id) });
      await log.flush();
      addUser(conversation, await pickupParts(input.projectId, got));
      return true;
    };
    for (let i = 0; i < MAX_TURNS; i++) {
      if (signal.aborted) throw new DOMException('aborted', 'AbortError');
      if (i > 0) await pickup();
      const r = await provider.runTurn({ system, messages: conversation, tools: TOOLS, signal, onText: (d) => log.appendText(d) });
      if (r.usage) {
        log.usage ??= emptyUsage(provider.id, provider.model);
        addUsage(log.usage, r.usage);
        const u = r.usage;
        const t = log.usage;
        console.log(
          `[studio] msg ${messageId} call ${t.calls} (${provider.id}/${provider.model}): in ${u.input} (cached ${u.cached}) out ${u.output} thoughts ${u.thoughts}` +
            ` | run: in ${t.input} out ${t.output + t.thoughts}${t.costUsd !== null ? ` $${t.costUsd.toFixed(4)}` : ''}`,
        );
      }
      conversation.push({ role: 'assistant', content: r.content });
      const turnText = r.content.filter((p) => p.type === 'text').map((p) => (p as { text: string }).text).join('').trim();
      if (turnText) finalText = turnText;
      if (r.stop === 'refusal') throw new AgentFailure(`The model declined to continue${r.detail ? ` (${r.detail})` : ''}.`);
      if (r.stop === 'other') throw new AgentFailure(`The model stopped unexpectedly${r.detail ? ` (${r.detail})` : ''}.`);

      const calls = r.content.filter((p) => p.type === 'tool_call');
      if (r.stop === 'max_tokens' && calls.length === 0) {
        if (++cutoffs > 3) throw new AgentFailure('The model kept running out of output space.');
        conversation.push({ role: 'user', content: [{ type: 'text', text: 'Your last message was cut off because it hit the output limit. Continue with smaller steps (for example write the deck in several files, or use edit_file).' }] });
        continue;
      }
      if (calls.length === 0) {
        // finished talking: take what the user added meanwhile (and go on), but never leave edits unrendered
        if (await pickup()) continue;
        if (ws.dirty && nudges < 1 && !signal.aborted) {
          nudges++;
          conversation.push({ role: 'user', content: [{ type: 'text', text: 'You changed files after the last render; render and check the result before finishing.' }] });
          continue;
        }
        if (unrendered.length && pickNudges < 2 && !signal.aborted) {
          pickNudges++;
          const names = unrendered.map((m, k) => `${k + 1}. ${trunc(m.text.replace(/\s+/g, ' '), 100)}`).join('\n');
          conversation.push({ role: 'user', content: [{ type: 'text', text: `You took these user updates after your last render, so the result does not include them yet. Make sure they are done, then render and check before finishing:\n${names}` }] });
          continue;
        }
        break;
      }
      if (r.stop === 'max_tokens') {
        // a truncated tool call cannot be trusted: answer every call with an error
        const results: LlmToolResultPart[] = calls.map((c) => {
          const tc = c as Extract<LlmPart, { type: 'tool_call' }>;
          return { type: 'tool_result', id: tc.id, name: tc.name, isError: true, content: [{ type: 'text', text: 'Your output was cut off before this call finished, so it was not run. Use smaller steps.' }] };
        });
        conversation.push({ role: 'user', content: results });
        if (++cutoffs > 3) throw new AgentFailure('The model kept running out of output space.');
        continue;
      }

      const results: LlmToolResultPart[] = [];
      for (const c of calls) {
        const tc = c as Extract<LlmPart, { type: 'tool_call' }>;
        if (signal.aborted) throw new DOMException('aborted', 'AbortError');
        const ev: Extract<StoredEvent, { t: 'tool' }> = { t: 'tool', id: tc.id, name: tc.name, summary: summarise(tc.name, tc.input), status: 'running' };
        log.push(ev);
        await log.flush();
        const out = await executeTool(tc.name, tc.input, { projectId: input.projectId, ws, signal, annotations: input.annotations });
        ev.status = out.isError ? 'error' : 'ok';
        if (out.detail) ev.detail = out.detail.slice(0, 300);
        if (out.imageUrl) ev.imageUrl = out.imageUrl;
        if (out.version) {
          if (out.version.status === 'rendered') unrendered = [];
          log.versions.push(out.version.number);
          log.push({ t: 'version', number: out.version.number, status: out.version.status });
        }
        await log.flush();
        results.push({
          type: 'tool_result',
          id: tc.id,
          name: tc.name,
          isError: out.isError,
          content: out.parts.map((p) => (p.type === 'text' ? { type: 'text' as const, text: p.text } : p)),
        });
      }
      conversation.push({ role: 'user', content: results });
      if (i === MAX_TURNS - 1) throw new AgentFailure(`Stopped after ${MAX_TURNS} model turns.`);
    }
    if (signal.aborted) throw new DOMException('aborted', 'AbortError');
    await log.flush({ text: finalText, status: 'done', error: null });
    await setPickedVersions(messageId, log.versions);
    return 'done';
  } catch (e) {
    const aborted = signal.aborted || (e instanceof Error && e.name === 'AbortError');
    const msg = humanError(e instanceof Error ? e.message : String(e));
    if (!aborted) console.error('[studio] run failed:', e);
    await log.flush({ text: finalText, status: aborted ? 'cancelled' : 'failed', error: aborted ? 'cancelled by the user' : trunc(msg, 1000) });
    await setPickedVersions(messageId, log.versions).catch(() => {});
    return 'failed';
  }
}

class AgentFailure extends Error {}

/** Provider SDKs often put a JSON blob in the message; show just its message. */
function humanError(raw: string, depth = 0): string {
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

/** Test hook: run the loop with a given provider (no registry, no new assistant row). */
export const __runAgentForTest = runAgent;
