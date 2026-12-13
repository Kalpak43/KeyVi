/**
 * The model half of the output check (an "inferential sensor"): a separate reviewer looks at the frames of a draft or
 * a rendered version and returns a list of defects. It runs in its own short conversation, with its own prompt and one
 * tool, and never sees the builder's reasoning: a model grades its own work too kindly, and a standalone critic is much
 * easier to make strict (Anthropic, "Harness design for long-running application development", 2026).
 * The agent loop (agent.ts) decides what happens with the result: the defects go back to the builder as one fix request.
 */
import { getVersion } from '../projects';
import { getObjectOrNull, keyOfPublicUrl } from '../storage';
import type { LlmImagePart, LlmMessage, LlmPart, LlmProvider, LlmTextPart, LlmTool, LlmUsage } from './llm/types';
import { extractFrames, loadPlan, videoKeyOf, type PlanLite } from './timeline';
import type { Canvas } from './layout-check';

export interface ReviewDefect {
  /** K3, "beat 4", "K2→K3", or "all" */
  where: string;
  severity: 'hard' | 'soft';
  problem: string;
  fix: string;
}
export interface ReviewResult {
  verdict: 'pass' | 'fix';
  defects: ReviewDefect[];
  usage: LlmUsage[];
  /** set when the review could not be done (no frames, the model did not answer): the run goes on without it */
  skipped?: string;
}
export type ReviewSubject =
  | { kind: 'version'; number: number; canvas: Canvas; layout: string }
  | { kind: 'draft'; frames: (string | null)[]; beats: string[]; canvas: Canvas; layout: string };

/** Most frames one review looks at (evenly spread over the keyframes when there are more). */
const MAX_FRAMES = 16;

const REVIEW_TOOL: LlmTool = {
  name: 'submit_review',
  description: 'Submit the review: every defect you found, then the verdict. Call it exactly once.',
  inputSchema: {
    type: 'object',
    properties: {
      defects: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            where: { type: 'string', description: 'The frame label as shown (K3, beat 4), or "all" for the whole video.' },
            severity: { type: 'string', enum: ['hard', 'soft'] },
            problem: { type: 'string', description: 'What is wrong, concretely: which element, where on the frame.' },
            fix: { type: 'string', description: 'The change that fixes it, concretely (sizes, positions, what to move or remove).' },
          },
          required: ['where', 'severity', 'problem', 'fix'],
        },
      },
      verdict: { type: 'string', enum: ['pass', 'fix'], description: '"fix" when there is any hard defect.' },
    },
    required: ['defects', 'verdict'],
  },
};

const REVIEW_PROMPT = `You are the QA reviewer of an explainer-video studio. A builder model wrote a video as HTML keyframes; you see frames of the result. You did not make it and you are not here to praise it: your job is to find what a viewer would notice is broken, so the builder can fix it before the user sees it.

Look at EVERY frame, at its own size, before you decide anything. Then call submit_review once.

HARD defects (any one means verdict "fix"):
1. Collisions: text over text, text over a shape or node, a label covered by another element, two titles stacked on each other.
2. Cut off: anything that matters running off the frame edge or clipped by its box; text overflowing its circle, pill or card.
3. Unreadable: text too small to read on the target screen (on a phone-shaped 1080×1920 frame, body text under ~36 px and labels under ~28 px are too small; on 1920×1080, under ~24 px), or too low in contrast against its background.
4. Broken diagrams: edges or arrows that do not touch the nodes they connect, nodes off their grid, numbers outside their node, a tree or chart that does not match what the narration describes.
5. Empty or near-empty frames where the beat should show something (a lone title on a blank frame), and frames where most of the canvas is dead space while the content is crammed in one corner.
6. Wrong format: a landscape layout when a vertical video was asked for (or the reverse); content laid out for the wrong shape.
7. Missing content: a beat of the storyboard or request that is not on screen.

SOFT defects (report them, they do not decide the verdict alone): weak hierarchy, crowding, inconsistent sizes or colours between keyframes, a focal point that is not clear.

Rules:
- Be specific: name the element by its text or what it looks like, the frame label, and where on the frame (top left, under the root node…). Give a concrete fix (e.g. "move the subtitle 60 px down, below the root node", "node labels 32 px").
- Do not talk yourself out of a defect. If you saw it, report it; "minor" collisions and cut-off text are still hard defects.
- Do not invent defects to seem thorough, and do not ask for a new design: judge the frames against the request and the storyboard.
- A LAYOUT CHECK block, when present, lists problems found by measuring the layout. They are certain; do not repeat them, look for everything else.
- You cannot hear the audio; do not judge it.

Calibration (real defects from an earlier video, all HARD):
- "K14: the heading 'O(log n)' sits behind the root node '50'; the root covers the middle of the heading. Fix: move the tree down 120 px or the heading up, so they do not touch."
- "K3: only a small 'THE BINARY SEARCH RULE' pill at the top; the rest of the frame is empty. Fix: show the rule's node and its two children in this beat."
- "K7: the node numbers are about 16 px on a 1920×1080 frame and the '< SMALLER' boxes are unreadable. Fix: nodes at least 72 px across with 32 px numbers."
- "all: the user asked for a vertical short but every frame is 16:9. Fix: canvas 1080×1920 and stack the layouts vertically."`;

function sample<T>(xs: T[], n: number): T[] {
  if (xs.length <= n) return xs;
  return Array.from({ length: n }, (_, i) => xs[Math.round((i * (xs.length - 1)) / (n - 1))]);
}

/** Width of a review frame: about 768 px on the long side, so labels keep their real proportion to the frame. */
function frameWidth(c: Canvas): number {
  return c.width >= c.height ? 768 : Math.round((768 * c.width) / c.height);
}

async function versionFrames(projectId: string, n: number, c: Canvas): Promise<{ label: string; png: Buffer }[]> {
  const v = await getVersion(projectId, n);
  if (!v) return [];
  const plan: PlanLite | null = await loadPlan(v);
  const vk = await videoKeyOf(v);
  if (!plan || !vk) return [];
  const fps = plan.canvas.fps || 30;
  const holds = sample(
    plan.segments.filter((s): s is Extract<PlanLite['segments'][number], { type: 'hold' }> => s.type === 'hold'),
    MAX_FRAMES,
  );
  const mids = holds.map((h) => ({ frame: h.startFrame + Math.floor(h.frames / 2), slide: h.slide }));
  const got = await extractFrames(vk, mids.map((m) => m.frame), frameWidth(c));
  return mids.flatMap((m) => {
    const png = got.get(m.frame);
    return png ? [{ label: `K${m.slide + 1} (${(m.frame / fps).toFixed(1)} s)`, png }] : [];
  });
}

async function draftFrames(frames: (string | null)[], beats: string[]): Promise<{ label: string; png: Buffer }[]> {
  const idx = sample(frames.map((_, i) => i), MAX_FRAMES);
  const out: { label: string; png: Buffer }[] = [];
  for (const i of idx) {
    const url = frames[i];
    const key = url ? keyOfPublicUrl(url) : null;
    const png = key ? await getObjectOrNull(key) : null;
    if (png) out.push({ label: `beat ${i + 1}${beats[i] ? `: ${beats[i]}` : ''}`, png });
  }
  return out;
}

export async function reviewOutput(p: {
  provider: LlmProvider;
  signal: AbortSignal;
  projectId: string;
  /** the user's request, as the run got it */
  request: string;
  /** the storyboard text when the video was planned */
  storyboard?: string;
  subject: ReviewSubject;
  round: number;
  rounds: number;
}): Promise<ReviewResult> {
  const s = p.subject;
  const frames = s.kind === 'version' ? await versionFrames(p.projectId, s.number, s.canvas) : await draftFrames(s.frames, s.beats);
  if (!frames.length) return { verdict: 'pass', defects: [], usage: [], skipped: 'no frames to review' };
  const intro: LlmTextPart = {
    type: 'text',
    text: [
      `User request: ${p.request}`,
      '',
      ...(p.storyboard ? ['STORYBOARD (what the video should show):', p.storyboard, ''] : []),
      `Review round ${p.round} of ${p.rounds}. You are reviewing ${s.kind === 'version' ? `rendered version ${s.number}` : 'the silent storyboard draft'}: canvas ${s.canvas.width}×${s.canvas.height}, ${frames.length} frame(s), each labelled before its image${s.kind === 'version' ? ' (one per keyframe, the middle of its hold)' : ' (one per storyboard beat)'}.`,
      '',
      s.layout,
    ].join('\n'),
  };
  const parts: LlmPart[] = [intro];
  for (const f of frames) {
    parts.push({ type: 'text', text: f.label }, { type: 'image', mediaType: 'image/png', data: f.png.toString('base64') } satisfies LlmImagePart);
  }
  const messages: LlmMessage[] = [{ role: 'user', content: parts }];
  const usage: LlmUsage[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await p.provider.runTurn({ system: REVIEW_PROMPT, messages, tools: [REVIEW_TOOL], signal: p.signal, onText: () => {} });
    if (r.usage) usage.push(r.usage);
    const call = r.content.find((c) => c.type === 'tool_call' && c.name === REVIEW_TOOL.name) as Extract<LlmPart, { type: 'tool_call' }> | undefined;
    if (call) {
      const parsed = parseReview(call.input);
      if (parsed) return { ...parsed, usage };
    }
    messages.push({ role: 'assistant', content: r.content.length ? r.content : [{ type: 'text', text: '(no answer)' }] });
    messages.push({
      role: 'user',
      content: call
        ? [{ type: 'tool_result', id: call.id, name: call.name, isError: true, content: [{ type: 'text', text: 'Invalid review: give defects (where, severity hard|soft, problem, fix) and verdict pass|fix.' }] }]
        : [{ type: 'text', text: 'Call submit_review now with every defect and the verdict.' }],
    });
  }
  return { verdict: 'pass', defects: [], usage, skipped: 'the reviewer did not submit a review' };
}

function parseReview(input: Record<string, unknown>): Omit<ReviewResult, 'usage'> | null {
  const raw = Array.isArray(input.defects) ? input.defects : null;
  if (!raw) return null;
  const defects: ReviewDefect[] = [];
  for (const d of raw.slice(0, 30)) {
    if (!d || typeof d !== 'object') continue;
    const o = d as Record<string, unknown>;
    const problem = typeof o.problem === 'string' ? o.problem.trim() : '';
    if (!problem) continue;
    defects.push({
      where: typeof o.where === 'string' && o.where.trim() ? o.where.trim().slice(0, 40) : 'all',
      severity: o.severity === 'soft' ? 'soft' : 'hard',
      problem: problem.slice(0, 400),
      fix: typeof o.fix === 'string' ? o.fix.trim().slice(0, 400) : '',
    });
  }
  // a hard defect always means "fix", whatever verdict the reviewer gave (it may talk itself into approving)
  const verdict = defects.some((d) => d.severity === 'hard') || input.verdict === 'fix' ? 'fix' : 'pass';
  return { verdict, defects };
}

/** One line per defect, hard ones first. */
export function defectLines(defects: ReviewDefect[]): string[] {
  return [...defects]
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'hard' ? -1 : 1))
    .map((d) => `- [${d.severity}] ${d.where}: ${d.problem}${d.fix ? ` Fix: ${d.fix}` : ''}`);
}
