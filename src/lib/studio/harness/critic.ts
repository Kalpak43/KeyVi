import { getVersion } from '../../projects';
import type { LlmMessage, LlmPart, LlmProvider, LlmTool, LlmUsage } from '../llm/types';
import { loadPlan } from '../timeline';
import { beatFrames, versionBeats } from './beats';
import type { ScanForCritic } from './builder';
import { criticSystem } from './prompts';

/**
 * The critic: a separate model call with its own prompt (critic.md + craft.md) and one tool. It sees the treatment,
 * the runtime's CHECK and one frame per beat, never the builder's conversation, and returns beat-numbered fixes.
 */
export interface CriticFix {
  beat: number | null;
  problem: string;
  fix: string;
}
export interface CriticResult {
  verdict: 'pass' | 'fix';
  fixes: CriticFix[];
  usage: LlmUsage[];
  /** set when there was nothing to judge or no answer: the run goes on without it */
  skipped?: string;
}

const MAX_FIXES = 8;
/** Most frames one critic call looks at (evenly spread when there are more beats). */
const MAX_FRAMES = 40;
/** Long side of a critic frame: readable, and about a phone's size. */
const FRAME_LONG = 640;

export const SUBMIT_REVIEW: LlmTool = {
  name: 'submit_review',
  description: `Submit the review once: verdict "pass" when nothing important remains, else "fix" with at most ${MAX_FIXES} fixes, the most important first.`,
  inputSchema: {
    type: 'object',
    properties: {
      verdict: { type: 'string', enum: ['pass', 'fix'] },
      fixes: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            beat: { type: 'integer', description: 'The beat number (0 for the whole video).' },
            problem: { type: 'string', description: 'What is wrong in that frame, concretely.' },
            fix: { type: 'string', description: 'The change in runtime terms (a verb, a camera, a size, a layout).' },
          },
          required: ['beat', 'problem', 'fix'],
        },
      },
    },
    required: ['verdict', 'fixes'],
  },
};

function sample<T>(xs: T[], n: number): T[] {
  if (xs.length <= n) return xs;
  return Array.from({ length: n }, (_, i) => xs[Math.round((i * (xs.length - 1)) / (n - 1))]);
}

export async function runCritic(p: {
  provider: LlmProvider;
  signal: AbortSignal;
  projectId: string;
  version: number;
  request: string;
  treatment?: string;
  check: string;
  /** the version's motion scan (transition glitches), when it ran */
  scan?: ScanForCritic;
  round: number;
  rounds: number;
}): Promise<CriticResult> {
  const v = await getVersion(p.projectId, p.version);
  const plan = v ? await loadPlan(v) : null;
  if (!v || !plan) return { verdict: 'pass', fixes: [], usage: [], skipped: 'no rendered version' };
  const beats = sample(await versionBeats(v, plan), MAX_FRAMES);
  const frames = await beatFrames(v, beats.map((b) => b.n), 'hold', FRAME_LONG);
  if (!frames.length) return { verdict: 'pass', fixes: [], usage: [], skipped: 'no frames' };
  const parts: LlmPart[] = [
    {
      type: 'text',
      text: [
        `User request: ${p.request}`,
        '',
        ...(p.treatment ? ['THE TREATMENT (what the video should be, beat by beat):', p.treatment, ''] : []),
        `CHECK printed by the runtime for this build:\n${p.check}`,
        '',
        `Critic round ${p.round} of ${p.rounds}. Version ${p.version}: ${plan.canvas.width}×${plan.canvas.height}, ${(plan.totalFrames / (plan.canvas.fps || 30)).toFixed(1)} s. ${frames.length} frame(s) follow, one per beat (the middle of its hold), each labelled before its image.`,
      ].join('\n'),
    },
  ];
  for (const f of frames) parts.push({ type: 'text', text: f.label }, { type: 'image', mediaType: 'image/png', data: f.png.toString('base64') });
  if (p.scan) {
    parts.push({ type: 'text', text: `The motion scan of this version's transitions (frames between the beats, which the frames above do not show):\n${p.scan.lines.join('\n')}` });
    for (const st of p.scan.strips) parts.push({ type: 'text', text: st.label }, { type: 'image', mediaType: 'image/png', data: st.png });
  }
  const messages: LlmMessage[] = [{ role: 'user', content: parts }];
  const usage: LlmUsage[] = [];
  const system = criticSystem();
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await p.provider.runTurn({ system, messages, tools: [SUBMIT_REVIEW], signal: p.signal, onText: () => {} });
    if (r.usage) usage.push(r.usage);
    const call = r.content.find((c) => c.type === 'tool_call' && c.name === SUBMIT_REVIEW.name) as Extract<LlmPart, { type: 'tool_call' }> | undefined;
    const parsed = call ? parseReview(call.input) : null;
    if (parsed) return { ...parsed, usage };
    messages.push({ role: 'assistant', content: r.content.length ? r.content : [{ type: 'text', text: '(no answer)' }] });
    messages.push({
      role: 'user',
      content: call
        ? [{ type: 'tool_result', id: call.id, name: call.name, isError: true, content: [{ type: 'text', text: 'Invalid review: give verdict pass|fix and fixes [{beat, problem, fix}].' }] }]
        : [{ type: 'text', text: 'Call submit_review now.' }],
    });
  }
  return { verdict: 'pass', fixes: [], usage, skipped: 'the critic did not submit a review' };
}

function parseReview(input: Record<string, unknown>): Omit<CriticResult, 'usage'> | null {
  if (input.verdict !== 'pass' && input.verdict !== 'fix') return null;
  const raw = Array.isArray(input.fixes) ? input.fixes : [];
  const fixes: CriticFix[] = [];
  for (const d of raw.slice(0, MAX_FIXES)) {
    if (!d || typeof d !== 'object') continue;
    const o = d as Record<string, unknown>;
    const problem = typeof o.problem === 'string' ? o.problem.trim() : '';
    const fix = typeof o.fix === 'string' ? o.fix.trim() : '';
    if (!problem && !fix) continue;
    const beat = typeof o.beat === 'number' && Number.isInteger(o.beat) && o.beat > 0 ? o.beat : null;
    fixes.push({ beat, problem: problem.slice(0, 400), fix: fix.slice(0, 400) });
  }
  // "fix" needs something to fix; "pass" ignores leftovers (they were not important enough)
  return input.verdict === 'fix' && fixes.length ? { verdict: 'fix', fixes } : { verdict: 'pass', fixes: [] };
}

/** One line per fix. */
export function fixLines(fixes: CriticFix[]): string[] {
  return fixes.map((f) => `- ${f.beat ? `beat ${f.beat}` : 'whole video'}: ${f.problem}${f.fix ? ` Fix: ${f.fix}` : ''}`);
}
