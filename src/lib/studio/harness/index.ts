import { and, eq, inArray } from 'drizzle-orm';
import { messages } from '@/db/schema';
import type { MessageRow, StoredEvent } from '@/db/schema';
import { db } from '../../db';
import { importsKv } from '../../kv';
import { getVersion } from '../../projects';
import type { StartRunInput } from '../agent';
import type { LlmMessage, LlmPart, LlmProvider, LlmToolResultPart, LlmUsage } from '../llm/types';
import { listMessages, optionsOf, setPickedVersions, takeSteer } from '../messages';
import { addUser, AgentFailure, annotationParts, beatMarkParts, dropSeenImages, EventLog, historyMessages, humanError, pickupParts, trunc } from '../run-shared';
import { storyboardText } from '../storyboard';
import type { RequestOptions, Storyboard } from '../types';
import { addUsage, emptyUsage } from '../usage';
import type { Workspace } from '../workspace';
import { beatSheets } from './beats';
import { BUILDER_TOOLS, GEN, runBuilderTool, summariseBuilderCall, type ScanForCritic } from './builder';
import { fixLines, runCritic } from './critic';
import { directTurn, SUBMIT_TREATMENT, submitTreatment } from './director';
import { builderSystem, directorSystem, kindOf, shapeOf } from './prompts';

/**
 * Studio harness v2: DIRECT (a treatment) → BUILD (gen.py with the kv runtime) ⇄ CRITIC.
 * New videos, storyboards, approvals and changes to a kv video run here; everything else keeps the old loop in
 * agent.ts. The registry, queue, cancel and steer pickup are the same as the old loop's.
 */
const MAX_TURNS = 40;
const DIRECT_TURNS = 4;
const FAILED_NOTE = 4;
const FAILED_STOP = 6;
/** Critic rounds: each that finds problems sends the builder one fix request. */
const CRITIC_ROUNDS_NEW = 2;
const CRITIC_ROUNDS_CHANGE = 1;

/** Does this run belong to the harness? New videos and storyboards always; a change only when gen.py imports kv. */
export async function usesHarness(ws: Workspace, input: Pick<StartRunInput, 'mode' | 'storyboard'>): Promise<boolean> {
  if (input.mode === 'plan' || input.storyboard || !ws.baseVersion) return true;
  if (!ws.has(GEN)) return false;
  return importsKv(await ws.readText(GEN));
}

const SIZE = /(\d{3,4})\s*[x×]\s*(\d{3,4})/;
/** The canvas from the first text that names a size (treatment format, request), else 1920×1080. */
function canvasFrom(...texts: (string | undefined)[]): { width: number; height: number } {
  for (const t of texts) {
    const m = t ? SIZE.exec(t) : null;
    if (m) return { width: Number(m[1]), height: Number(m[2]) };
  }
  return { width: 1920, height: 1080 };
}

/** The request's audio toggles, in the runtime's terms (the platform also strips what is off from the deck). */
function audioRule(o: RequestOptions): string {
  const voice = o.narration ? 'Narration ON: every beat has its spoken line (v.beat\'s first argument).' : 'Narration OFF: no spoken lines at all; silent beats get a hold (see the reference).';
  const sound = o.sound ? 'Music and sound effects ON: music= on the Video, sfx= on the beats where something lands.' : 'Music and sound effects OFF: no music and no sfx.';
  return `${voice} ${sound}`;
}

const uploadsLine = (ws: Workspace) => {
  const up = ws.list().filter((f) => f.path.startsWith('assets/'));
  return `User uploads (${up.length}): ${up.length ? up.map((f) => `${f.path} (${f.size} bytes)`).join(', ') : 'none'}`;
};

const BEAT_CLOSING =
  'The regions mark WHAT the user is pointing at. A frame\'s slide number is its beat number (beat n = the n-th v.beat in gen.py): find that beat and the object it shows, then do what the request says.';

/** The builder's first turn for a new video: the request, the treatment, the canvas, the toggles, the uploads. */
function buildTurn(text: string, sb: Storyboard, canvas: { width: number; height: number }, o: RequestOptions, ws: Workspace, approved: boolean): LlmMessage {
  const beats = sb.scenes.reduce((n, s) => n + s.beats.length, 0);
  return {
    role: 'user',
    content: [
      {
        type: 'text',
        text: [
          `User request:\n${text}`,
          '',
          `Make this video from the treatment below${approved ? ' (the user approved it)' : ''}: ONE program gen.py, ${beats} beats in order (treatment beat n = the n-th v.beat), each beat's Say as its line. Write the whole program in your first build call.`,
          `Canvas: ${canvas.width}×${canvas.height} (${shapeOf(canvas) === 'short' ? 'vertical Short' : shapeOf(canvas) === 'square' ? 'square' : 'landscape'}).`,
          audioRule(o),
          uploadsLine(ws),
          '',
          'TREATMENT:',
          '',
          storyboardText(sb),
        ].join('\n'),
      },
    ],
  };
}

/** A change request: the request, the current gen.py, the current video as one tile per beat, the annotations. */
async function changeTurn(projectId: string, text: string, ws: Workspace, o: RequestOptions, input: StartRunInput): Promise<LlmMessage> {
  const parts: LlmPart[] = [
    {
      type: 'text',
      text: [
        `User request:\n${text}`,
        '',
        `This request is about version v${ws.baseVersion}. Its whole program is gen.py below: change it with build {edits} (copy old_string exactly), only what is asked, and keep everything else as it is.`,
        audioRule(o),
        uploadsLine(ws),
        '',
        'The current gen.py:',
        '```python',
        await ws.readText(GEN),
        '```',
      ].join('\n'),
    },
  ];
  try {
    const bv = ws.baseVersion ? await getVersion(projectId, ws.baseVersion) : undefined;
    const bs = bv?.status === 'rendered' ? await beatSheets(projectId, bv) : null;
    if (bs) {
      parts.push({ type: 'text', text: `This is the current video (v${bv!.number}). ${bs.legend}` });
      for (const s of bs.sheets) parts.push({ type: 'image', mediaType: 'image/png', data: s.png.toString('base64') });
    }
  } catch (e) {
    console.warn('[studio] could not attach the current video sheet:', e instanceof Error ? e.message : e);
  }
  parts.push(...(await annotationParts(projectId, input.annotations ?? [], BEAT_CLOSING)));
  return { role: 'user', content: parts };
}

export async function runHarness(p: { provider: LlmProvider; input: StartRunInput; messageId: number; controller: AbortController; ws: Workspace }): Promise<'done' | 'failed'> {
  const { provider, input, messageId, controller, ws } = p;
  const log = new EventLog(messageId);
  const signal = controller.signal;
  let finalText = '';
  try {
    // messages that belong to this run from the start (retry of a run that had taken steer messages)
    let extra: MessageRow[] = [];
    if (input.extraMessageIds?.length) {
      extra = await db().update(messages).set({ status: 'done', pickedBy: messageId }).where(and(eq(messages.projectId, input.projectId), inArray(messages.id, input.extraMessageIds))).returning();
      extra.sort((a, b) => a.id - b.id);
    }
    const rows = await listMessages(input.projectId);
    const history = historyMessages(rows, input.userMessageId, messageId);
    const options = input.options ?? optionsOf(null);
    const marks = await beatMarkParts(rows, rows.find((r) => r.id === input.userMessageId)?.options?.beats);
    const isNew = input.mode === 'plan' || !!input.storyboard || !ws.baseVersion;

    const countUsage = (u: LlmUsage, what: string) => {
      log.usage ??= { ...emptyUsage(provider.id, provider.model), tier: options.tier };
      addUsage(log.usage, u);
      const t = log.usage;
      console.log(
        `[studio] msg ${messageId} ${what} ${t.calls} (${provider.id}/${provider.model}): in ${u.input} (cached ${u.cached}) out ${u.output} thoughts ${u.thoughts}` +
          ` | run: in ${t.input} out ${t.output + t.thoughts}${t.costUsd !== null ? ` $${t.costUsd.toFixed(4)}` : ''}`,
      );
    };
    const textOf = (content: LlmPart[]) => content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('').trim();
    const stopCheck = (r: { stop: string; detail?: string }) => {
      if (r.stop === 'refusal') throw new AgentFailure(`The model declined to continue${r.detail ? ` (${r.detail})` : ''}.`);
      if (r.stop === 'other') throw new AgentFailure(`The model stopped unexpectedly${r.detail ? ` (${r.detail})` : ''}.`);
    };
    const mergeInto = (conversation: LlmMessage[], turn: LlmMessage) => {
      const last = conversation[conversation.length - 1];
      if (last && last.role === 'user') last.content.push(...turn.content);
      else conversation.push(turn);
    };

    // ------------------------------------------------------------ DIRECT
    let treatment: Storyboard | null = input.storyboard ?? null;
    if (isNew && !treatment) {
      const plan = input.mode === 'plan';
      const conversation: LlmMessage[] = [...history];
      const turn = await directTurn(input.projectId, input.text, ws, options, marks);
      if (extra.length) {
        turn.content.push(...(await pickupParts(input.projectId, extra)));
        log.push({ t: 'pickup', ids: extra.map((m) => m.id) });
        extra = [];
      }
      mergeInto(conversation, turn);
      const system = directorSystem();
      let directText = '';
      for (let i = 0; i < DIRECT_TURNS && !treatment; i++) {
        if (signal.aborted) throw new DOMException('aborted', 'AbortError');
        const r = await provider.runTurn({ system, messages: conversation, tools: [SUBMIT_TREATMENT], signal, onText: (d) => log.appendText(d) });
        if (r.usage) countUsage(r.usage, 'director call');
        conversation.push({ role: 'assistant', content: r.content });
        directText = textOf(r.content) || directText;
        stopCheck(r);
        const calls = r.content.filter((c) => c.type === 'tool_call') as Extract<LlmPart, { type: 'tool_call' }>[];
        if (!calls.length) {
          conversation.push({ role: 'user', content: [{ type: 'text', text: r.stop === 'max_tokens' ? 'Your answer was cut off. Call submit_treatment with the whole treatment, keeping it compact.' : 'Call submit_treatment with the whole treatment.' }] });
          continue;
        }
        const results: LlmToolResultPart[] = [];
        for (const c of calls) {
          const ev: Extract<StoredEvent, { t: 'tool' }> = { t: 'tool', id: c.id, name: c.name, summary: c.name, status: 'running' };
          log.push(ev);
          await log.flush();
          let text: string;
          let isError = true;
          if (r.stop === 'max_tokens') text = 'Your output was cut off before this call finished, so it was not used. Send the whole treatment again, more compactly.';
          else if (c.name !== SUBMIT_TREATMENT.name) text = `There is no tool "${c.name}" here. Call submit_treatment.`;
          else if (treatment) text = 'A treatment was already saved in this answer.';
          else {
            const s = await submitTreatment(messageId, c.input, options, plan);
            if (s.ok) {
              treatment = s.storyboard;
              isError = false;
              text = plan ? 'Treatment saved; the user will review it.' : 'Treatment saved; the builder makes it now.';
              ev.detail = s.detail;
            } else text = `The treatment is not valid: ${s.error}. Fix it and call submit_treatment again with the whole treatment.`;
          }
          ev.status = isError ? 'error' : 'ok';
          if (isError) ev.detail = trunc(text, 300);
          await log.flush();
          results.push({ type: 'tool_result', id: c.id, name: c.name, isError, content: [{ type: 'text', text }] });
        }
        conversation.push({ role: 'user', content: results });
      }
      if (!treatment) throw new AgentFailure('The director did not submit a treatment.');
      if (plan) {
        finalText = directText || 'Here is the storyboard. Approve it to build the video, or tell me what to change.';
        await log.flush({ text: finalText, status: 'done', error: null });
        await setPickedVersions(messageId, []);
        return 'done';
      }
    }

    // ------------------------------------------------------------- BUILD
    const base = !isNew && ws.baseVersion ? await getVersion(input.projectId, ws.baseVersion) : undefined;
    const canvas = base?.result ? { width: base.result.width, height: base.result.height } : canvasFrom(treatment?.format, input.text);
    // the kind picks the example program: the treatment names it in its format (this run's, else the project's latest)
    const lastSb = treatment ?? rows.filter((r) => r.storyboard).at(-1)?.storyboard ?? null;
    const kind = kindOf(lastSb?.format, lastSb?.idea, input.text);
    const system = builderSystem(shapeOf(canvas), kind);
    const tools = BUILDER_TOOLS;
    const offered = new Set(tools.map((t) => t.name));
    // a change request carries the conversation; a new video starts from its treatment
    const conversation: LlmMessage[] = isNew ? [] : [...history];
    const turn = isNew ? buildTurn(input.text, treatment!, canvas, options, ws, !!input.storyboard) : await changeTurn(input.projectId, input.text, ws, options, input);
    turn.content.push(...marks);
    if (extra.length) {
      turn.content.push(...(await pickupParts(input.projectId, extra, BEAT_CLOSING)));
      log.push({ t: 'pickup', ids: extra.map((m) => m.id) });
    }
    mergeInto(conversation, turn);
    // the critic judges against the treatment: this run's, else the project's latest
    const criticTreatment = lastSb;
    const maxRounds = isNew ? CRITIC_ROUNDS_NEW : CRITIC_ROUNDS_CHANGE;

    let pending: { version: number; check: string; scan?: ScanForCritic } | null = null;
    // the latest version's motion-scan events, until a critic passes that version (it judged them intended)
    let openGlitches: { version: number; lines: string[] } | null = null;
    let rounds = 0;
    let awaitingFix = false;
    let openFixes: string[] = [];
    let rendered = false;
    let nudges = 0;
    let buildNudges = 0;
    let fixNudges = 0;
    let pickNudges = 0;
    let cutoffs = 0;
    let failedBuilds = 0;
    let unrendered: MessageRow[] = extra;

    const pickup = async (): Promise<boolean> => {
      const got = await takeSteer(input.projectId, messageId);
      if (!got.length) return false;
      unrendered = [...unrendered, ...got];
      log.push({ t: 'pickup', ids: got.map((m) => m.id) });
      await log.flush();
      addUser(conversation, await pickupParts(input.projectId, got, BEAT_CLOSING));
      return true;
    };

    /** Run the critic on the pending version; true when it sent fixes to the builder. */
    const critic = async (): Promise<boolean> => {
      const subject = pending!;
      pending = null;
      rounds++;
      const ev: Extract<StoredEvent, { t: 'tool' }> = { t: 'tool', id: `critic_${messageId}_${rounds}`, name: 'critic', summary: `critic v${subject.version} (round ${rounds} of ${maxRounds})`, status: 'running' };
      log.push(ev);
      await log.flush();
      let res;
      try {
        res = await runCritic({
          provider,
          signal,
          projectId: input.projectId,
          version: subject.version,
          request: input.text,
          treatment: criticTreatment ? storyboardText(criticTreatment) : undefined,
          check: subject.check,
          scan: subject.scan,
          round: rounds,
          rounds: maxRounds,
        });
      } catch (e) {
        if (signal.aborted) throw e;
        ev.status = 'error';
        ev.detail = `critic failed: ${trunc(e instanceof Error ? e.message : String(e), 200)}`;
        await log.flush();
        return false;
      }
      for (const u of res.usage) countUsage(u, 'critic call');
      ev.status = 'ok';
      ev.detail = res.skipped ? `skipped: ${res.skipped}` : res.verdict === 'pass' ? 'pass' : `${res.fixes.length} fix${res.fixes.length === 1 ? '' : 'es'}`;
      await log.flush();
      console.log(`[studio] msg ${messageId} critic of v${subject.version} (round ${rounds}): ${ev.detail}`);
      if (res.verdict === 'pass') {
        openFixes = [];
        if (!res.skipped && openGlitches?.version === subject.version) openGlitches = null;
        return false;
      }
      openFixes = fixLines(res.fixes);
      addUser(conversation, [
        {
          type: 'text',
          text: [
            `CRITIC REVIEW of v${subject.version} (round ${rounds} of ${maxRounds}). A separate critic judged one frame per beat against the treatment and the craft card. Fixes:`,
            ...openFixes,
            '',
            'Make them in ONE build with edits to gen.py. Change only what is listed and keep everything else. Fixing is the next step: do not answer with text only.',
          ].join('\n'),
        },
      ]);
      awaitingFix = true;
      return true;
    };

    for (let i = 0; i < MAX_TURNS; i++) {
      if (signal.aborted) throw new DOMException('aborted', 'AbortError');
      if (i > 0) await pickup();
      const r = await provider.runTurn({ system, messages: conversation, tools, signal, onText: (d) => log.appendText(d) });
      if (r.usage) countUsage(r.usage, 'call');
      conversation.push({ role: 'assistant', content: r.content });
      const turnText = textOf(r.content);
      if (turnText) finalText = turnText;
      stopCheck(r);

      const calls = r.content.filter((c) => c.type === 'tool_call') as Extract<LlmPart, { type: 'tool_call' }>[];
      if (r.stop === 'max_tokens' && calls.length === 0) {
        if (++cutoffs > 3) throw new AgentFailure('The model kept running out of output space.');
        conversation.push({ role: 'user', content: [{ type: 'text', text: 'Your last message was cut off at the output limit. Continue with smaller steps: build {edits} instead of the whole program.' }] });
        continue;
      }
      const nudge = (text: string) => conversation.push({ role: 'user', content: [{ type: 'text', text }] });
      if (calls.length === 0) {
        // finished talking: take what the user added meanwhile, never leave edits unrendered, then the critic
        if (await pickup()) continue;
        if (!signal.aborted && !rendered && isNew && buildNudges < 1) {
          buildNudges++;
          nudge('There is no video yet. Call build with the whole gen.py as code.');
          continue;
        }
        if (!signal.aborted && ws.dirty && nudges < 1) {
          nudges++;
          nudge('You changed gen.py after the last render; build and check the result before finishing.');
          continue;
        }
        if (!signal.aborted && unrendered.length && pickNudges < 2) {
          pickNudges++;
          const names = unrendered.map((m, k) => `${k + 1}. ${trunc(m.text.replace(/\s+/g, ' '), 100)}`).join('\n');
          nudge(`You took these user updates after your last render, so the video does not include them yet. Make sure they are done, then build before finishing:\n${names}`);
          continue;
        }
        if (!signal.aborted && pending && rounds < maxRounds && (await critic())) continue;
        if (!signal.aborted && awaitingFix && fixNudges < 1) {
          fixNudges++;
          nudge('The critic\'s fixes are not built yet: make them with build {edits}, then finish.');
          continue;
        }
        break;
      }
      if (r.stop === 'max_tokens') {
        // a truncated tool call cannot be trusted: answer every call with an error
        conversation.push({
          role: 'user',
          content: calls.map((tc) => ({ type: 'tool_result', id: tc.id, name: tc.name, isError: true, content: [{ type: 'text', text: 'Your output was cut off before this call finished, so it was not run. Use build {edits} in smaller steps.' }] })),
        });
        if (++cutoffs > 3) throw new AgentFailure('The model kept running out of output space.');
        continue;
      }

      const results: LlmToolResultPart[] = [];
      for (const tc of calls) {
        if (signal.aborted) throw new DOMException('aborted', 'AbortError');
        const ev: Extract<StoredEvent, { t: 'tool' }> = { t: 'tool', id: tc.id, name: tc.name, summary: summariseBuilderCall(tc.name, tc.input), status: 'running' };
        log.push(ev);
        await log.flush();
        const out = offered.has(tc.name)
          ? await runBuilderTool(tc.name, tc.input, { projectId: input.projectId, ws, signal, annotations: input.annotations, options, request: input.text })
          : { parts: [{ type: 'text' as const, text: `There is no tool "${tc.name}" here. Your tools: ${[...offered].join(', ')}.` }], isError: true, detail: `no tool ${tc.name}` };
        ev.status = out.isError ? 'error' : 'ok';
        if (tc.name === 'build') failedBuilds = out.isError ? failedBuilds + 1 : 0;
        if (out.detail) ev.detail = !out.isError ? out.detail.slice(0, 300) : out.detail.length <= 2000 ? out.detail : `${out.detail.slice(0, 400)}\n…\n${out.detail.slice(-1500)}`;
        if (out.imageUrl) ev.imageUrl = out.imageUrl;
        if (out.version) {
          log.versions.push(out.version.number);
          log.push({ t: 'version', number: out.version.number, status: out.version.status });
          if (out.version.status === 'rendered') {
            unrendered = [];
            rendered = true;
            awaitingFix = false;
            openFixes = [];
            if ('check' in out && typeof out.check === 'string') pending = { version: out.version.number, check: out.check, scan: out.scan };
            openGlitches = 'scan' in out && out.scan?.events ? { version: out.version.number, lines: out.scan.eventLines.map((l) => `- ${l}`) } : null;
          }
        }
        await log.flush();
        results.push({ type: 'tool_result', id: tc.id, name: tc.name, isError: out.isError, content: out.parts.map((pt) => (pt.type === 'text' ? { type: 'text' as const, text: pt.text } : pt)) });
      }
      dropSeenImages(conversation, 'Call frames');
      conversation.push({ role: 'user', content: results });
      if (failedBuilds >= FAILED_STOP) throw new AgentFailure(`Stopped after ${failedBuilds} failed builds in a row (the last error is in the steps above).`);
      if (failedBuilds === FAILED_NOTE) {
        addUser(conversation, [{ type: 'text', text: `${FAILED_NOTE} builds in a row have failed. Stop making one-line fixes: re-read the error, then fix every cause in ONE build with all the edits. After ${FAILED_STOP} failures in a row the run stops.` }]);
      }
      if (i === MAX_TURNS - 1) throw new AgentFailure(`Stopped after ${MAX_TURNS} model turns.`);
    }
    if (signal.aborted) throw new DOMException('aborted', 'AbortError');
    if (isNew && !rendered) throw new AgentFailure('The builder finished without rendering a video.');
    if (openFixes.length) {
      finalText += `\n\n**Still open after the critic's review** (ask for a fix, or point at them in the editor):\n${openFixes.join('\n')}`;
    } else if (openGlitches) {
      // the critic did not review the last version (rounds used up), or its review was skipped
      finalText += `\n\n**Motion glitches still in v${openGlitches.version}** (found by the motion scan between beats; ask for a fix):\n${openGlitches.lines.join('\n')}`;
    }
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
