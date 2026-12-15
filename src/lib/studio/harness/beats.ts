import type { Version } from '@/db/schema';
import { versionFiles } from '../../projects';
import { getObjectOrNull } from '../../storage';
import { buildContactSheet, type Sheet } from '../sheet';
import { extractFrames, loadPlan, videoKeyOf, type PlanLite } from '../timeline';

/**
 * Beats and their frames. The kv runtime makes one s2v slide per beat and writes `beats.json` (`beats[].slide`,
 * 1-based, equal to `n`); without it every slide is a beat. Frames are taken from the version's plan.json: the middle
 * of a beat's hold, and the middle of the transition into it.
 */
export interface BeatInfo {
  n: number;
  /** 1-based slide */
  slide: number;
  say?: string;
}

interface BeatsJson {
  beats?: { n?: unknown; slide?: unknown; say?: unknown }[];
}

/** The beats of a `beats.json` text, or null when it is not the runtime's format. */
export function parseBeats(text: string | null | undefined): BeatInfo[] | null {
  if (!text) return null;
  try {
    const j = JSON.parse(text) as BeatsJson;
    if (!Array.isArray(j.beats) || !j.beats.length) return null;
    return j.beats.map((b, i) => ({
      n: typeof b.n === 'number' ? b.n : i + 1,
      slide: typeof b.slide === 'number' ? b.slide : typeof b.n === 'number' ? b.n : i + 1,
      say: typeof b.say === 'string' && b.say.trim() ? b.say.trim() : undefined,
    }));
  } catch {
    return null;
  }
}

/** A version's beats: its stored beats.json, else one beat per slide of its plan. */
export async function versionBeats(v: Version, plan: PlanLite): Promise<BeatInfo[]> {
  const f = (await versionFiles(v.id)).find((x) => x.path === 'beats.json');
  const buf = f ? await getObjectOrNull(f.key) : null;
  const beats = parseBeats(buf?.toString('utf8'))?.filter((b) => b.slide >= 1 && b.slide <= plan.clips.length);
  return beats?.length ? beats : plan.clips.map((c) => ({ n: c.slide + 1, slide: c.slide + 1 }));
}

/** Middle of a slide's hold (1-based slide); the slide's last frame when it has no hold. */
export function holdFrame(plan: PlanLite, slide: number): number {
  const h = plan.segments.find((s) => s.type === 'hold' && s.slide === slide - 1);
  if (h && h.frames > 0) return Math.min(plan.totalFrames - 1, h.startFrame + Math.floor(h.frames / 2));
  const c = plan.clips.find((x) => x.slide === slide - 1);
  return Math.max(0, Math.min(plan.totalFrames - 1, (c?.endFrame ?? plan.totalFrames) - 1));
}

/** Middle of the transition into a slide (1-based), or null (the first slide, a cut). */
export function transitionFrame(plan: PlanLite, slide: number): { frame: number; kind: string } | null {
  const t = plan.segments.find((s) => s.type === 'transition' && s.to === slide - 1);
  if (!t || t.type !== 'transition' || t.frames <= 0) return null;
  return { frame: Math.min(plan.totalFrames - 1, t.startFrame + Math.floor(t.frames / 2)), kind: t.kind };
}

/** Width that gives the long side `long` px. */
export const widthForLong = (c: { width: number; height: number }, long: number) => (c.width >= c.height ? long : Math.round((long * c.width) / c.height));

/** Tile width and columns of a beat sheet: readable tiles, about 2,200 px wide at most. */
function sheetGeometry(c: { width: number; height: number }): { width: number; columns: number } {
  if (c.height > c.width) return { width: 360, columns: 6 };
  if (c.width > c.height) return { width: 480, columns: 4 };
  return { width: 400, columns: 5 };
}

const SHEET_MAX = 32;

/** Contact sheets with ONE tile per beat (the middle of its hold), labelled "beat n"; 32 beats per sheet. */
export async function beatSheets(projectId: string, v: Version): Promise<{ sheets: Sheet[]; beats: BeatInfo[]; legend: string } | null> {
  const plan = await loadPlan(v);
  if (!plan || v.status !== 'rendered') return null;
  const beats = await versionBeats(v, plan);
  const g = sheetGeometry(plan.canvas);
  const sheets: Sheet[] = [];
  for (let i = 0; i < beats.length; i += SHEET_MAX) {
    const chunk = beats.slice(i, i + SHEET_MAX);
    // unique, increasing frames (two beats on one frame would merge tiles)
    const frames: number[] = [];
    for (const b of chunk) frames.push(Math.max(holdFrame(plan, b.slide), (frames.at(-1) ?? -1) + 1));
    sheets.push(
      await buildContactSheet({
        projectId,
        version: v.number,
        frames: frames.map((f) => Math.min(f, plan.totalFrames - 1)),
        labels: chunk.map((b) => `beat ${b.n}`),
        columns: Math.min(g.columns, chunk.length),
        width: g.width,
      }),
    );
  }
  const fps = plan.canvas.fps || 30;
  const legend = [
    `Contact sheet${sheets.length > 1 ? 's' : ''} of v${v.number}: ONE tile per beat (the middle of its hold), left to right, top to bottom, ${Math.min(g.columns, beats.length)} per row, each labelled "beat n". Beat n is slide n.`,
    ...beats.map((b) => `beat ${b.n}: ${(holdFrame(plan, b.slide) / fps).toFixed(1)} s${b.say ? ` — "${b.say.length > 80 ? `${b.say.slice(0, 80)}…` : b.say}"` : ''}`),
  ].join('\n');
  return { sheets, beats, legend };
}

/** One frame per listed beat (hold and/or the transition into it) at `long` px on the long side. */
export async function beatFrames(
  v: Version,
  want: number[],
  at: 'hold' | 'transition' | 'both',
  long: number,
): Promise<{ label: string; png: Buffer }[]> {
  const plan = await loadPlan(v);
  const vk = await videoKeyOf(v);
  if (!plan || !vk) return [];
  const beats = await versionBeats(v, plan);
  const fps = plan.canvas.fps || 30;
  const picks: { label: string; frame: number }[] = [];
  for (const n of want) {
    const b = beats.find((x) => x.n === n);
    if (!b) continue;
    if (at !== 'hold') {
      const t = transitionFrame(plan, b.slide);
      if (t) picks.push({ label: `beat ${n}, middle of the ${t.kind} into it (frame ${t.frame}, ${(t.frame / fps).toFixed(2)} s)`, frame: t.frame });
      else if (at === 'transition') picks.push({ label: `beat ${n} has no transition into it; its hold instead`, frame: holdFrame(plan, b.slide) });
    }
    if (at !== 'transition') {
      const f = holdFrame(plan, b.slide);
      picks.push({ label: `beat ${n}, middle of its hold (frame ${f}, ${(f / fps).toFixed(2)} s)${b.say ? `: "${b.say}"` : ''}`, frame: f });
    }
  }
  const got = await extractFrames(vk, picks.map((p) => p.frame), widthForLong(plan.canvas, long));
  return picks.flatMap((p) => {
    const png = got.get(p.frame);
    return png ? [{ label: p.label, png }] : [];
  });
}
