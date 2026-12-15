import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { getVersion, latestVersion } from '../projects';
import { getObjectOrNull, publicUrl, putObject } from '../storage';
import { outlineImage } from './annotations';
import { extractFrames, loadPlan, videoKeyOf, type PlanLite } from './timeline';

export class SheetError extends Error {}

export type SheetMode = 'keyframes' | 'range';

export interface SheetTile {
  frame: number;
  time: number;
  /** 1-based keyframe (slide); for a transition tile, the outgoing one */
  slide: number | null;
  segment: 'hold' | 'transition';
  label: string;
}

export interface SheetParams {
  projectId: string;
  /** default: the latest rendered version */
  version?: number;
  mode?: SheetMode;
  fromFrame?: number;
  toFrame?: number;
  count?: number;
  columns?: number;
  width?: number;
  frames?: number[];
  /** outlined on every tile */
  region?: { x: number; y: number; w: number; h: number } | null;
  /** per tile, replaces the tile's own label in the image and the legend (e.g. "beat 3") */
  labels?: string[];
}

export interface Sheet {
  png: Buffer;
  url: string;
  version: number;
  tiles: SheetTile[];
  /** set when the request had to be thinned out */
  note?: string;
}

const MAX_TILES = 32;
const GUTTER = 6;
const BG = '#101014';

const f1 = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

function locate(plan: PlanLite, frame: number): Pick<SheetTile, 'slide' | 'segment'> & { kind?: string; to?: number } {
  for (const s of plan.segments) {
    if (frame >= s.startFrame && frame < s.startFrame + s.frames) {
      if (s.type === 'hold') return { slide: s.slide + 1, segment: 'hold' };
      return { slide: s.from + 1, segment: 'transition', kind: s.kind, to: s.to + 1 };
    }
  }
  const last = plan.clips[plan.clips.length - 1];
  return { slide: last ? last.slide + 1 : null, segment: 'hold' };
}

function tileFor(plan: PlanLite, frame: number): SheetTile {
  const loc = locate(plan, frame);
  const time = frame / plan.canvas.fps;
  const label =
    loc.segment === 'transition'
      ? `f${frame} · ${f1(time)} s · K${loc.slide}→K${loc.to} ${loc.kind}`
      : `f${frame} · ${f1(time)} s · K${loc.slide}`;
  return { frame, time: Math.round(time * 1000) / 1000, slide: loc.slide, segment: loc.segment, label };
}

/** The key moments of a plan: middle of every hold, middle of every transition that is not a cut. */
function keyframeFrames(plan: PlanLite): { hold: number[]; trans: number[] } {
  const hold: number[] = [];
  const trans: number[] = [];
  for (const s of plan.segments) {
    const mid = Math.min(plan.totalFrames - 1, s.startFrame + Math.floor(s.frames / 2));
    if (s.type === 'hold') hold.push(mid);
    else if (s.frames > 0) trans.push(mid);
  }
  return { hold, trans };
}

const evenly = (a: number, b: number, n: number) => (n <= 1 ? [Math.round((a + b) / 2)] : Array.from({ length: n }, (_, i) => Math.round(a + ((b - a) * i) / (n - 1))));

export function pickFrames(plan: PlanLite, p: SheetParams): { frames: number[]; note?: string } {
  const last = plan.totalFrames - 1;
  const clamp = (f: number) => Math.min(last, Math.max(0, Math.round(f)));
  if (p.frames?.length) {
    const uniq = [...new Set(p.frames.map(clamp))].sort((a, b) => a - b);
    return { frames: uniq.slice(0, MAX_TILES), ...(uniq.length > MAX_TILES ? { note: `Only the first ${MAX_TILES} frames are shown.` } : {}) };
  }
  if ((p.mode ?? 'keyframes') === 'range') {
    const a = clamp(p.fromFrame ?? 0);
    const b = clamp(p.toFrame ?? last);
    if (b < a) throw new SheetError(`from_frame (${a}) is after to_frame (${b}).`);
    const n = Math.max(1, Math.min(MAX_TILES, p.count ?? 12, b - a + 1));
    return { frames: [...new Set(evenly(a, b, n))] };
  }
  const { hold, trans } = keyframeFrames(plan);
  let all = [...hold, ...trans].sort((x, y) => x - y);
  let note: string | undefined;
  if (all.length > MAX_TILES) {
    if (hold.length <= MAX_TILES) {
      // keep every hold, fill the rest with transitions spread evenly
      const room = MAX_TILES - hold.length;
      const pick = room > 0 && trans.length ? evenly(0, trans.length - 1, Math.min(room, trans.length)).map((i) => trans[i]) : [];
      all = [...hold, ...pick].sort((x, y) => x - y);
      note = `The video has ${hold.length} keyframes and ${trans.length} transitions; only ${all.length} tiles fit, some transitions are left out. Use mode "range" to look at a stretch.`;
    } else {
      all = evenly(0, hold.length - 1, MAX_TILES).map((i) => hold[i]);
      note = `The video has ${hold.length} keyframes; every ${(hold.length / MAX_TILES).toFixed(1)}th is shown and transitions are left out. Use mode "range" with from_frame/to_frame to look at a stretch.`;
    }
  }
  return { frames: all, note };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function labelled(png: Buffer, label: string, w: number, h: number): Promise<Buffer> {
  const fs = Math.max(11, Math.round(w / 30));
  const bar = Math.round(fs * 1.9);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${bar}">
<rect width="${w}" height="${bar}" fill="#000" fill-opacity="0.72"/>
<text x="${Math.round(fs * 0.6)}" y="${Math.round(bar * 0.68)}" font-family="DejaVu Sans, Helvetica, Arial, sans-serif" font-size="${fs}" font-weight="bold" fill="#fff">${esc(label)}</text>
</svg>`;
  return sharp(png).resize(w, h, { fit: 'fill' }).composite([{ input: Buffer.from(svg), top: h - bar, left: 0 }]).png().toBuffer();
}

export async function buildContactSheet(p: SheetParams): Promise<Sheet> {
  const v = p.version ? await getVersion(p.projectId, p.version) : await latestVersion(p.projectId, true);
  if (!v) throw new SheetError(p.version ? `Project has no version ${p.version}.` : 'The project has no rendered version yet.');
  if (v.status !== 'rendered') throw new SheetError(`Version ${v.number} is ${v.status}; a contact sheet needs a rendered version.`);
  const plan = await loadPlan(v);
  const vk = await videoKeyOf(v);
  if (!plan || !vk) throw new SheetError(`Version ${v.number} has no video or plan.`);

  const { frames, note } = pickFrames(plan, p);
  const tiles = frames.map((f, i) => {
    const t = tileFor(plan, f);
    return p.labels?.[i] ? { ...t, label: p.labels[i] } : t;
  });
  const columns = Math.max(1, Math.min(8, p.columns ?? 4, tiles.length));
  const tw = Math.max(160, Math.min(1280, p.width ?? 480));
  const th = Math.round((tw * plan.canvas.height) / plan.canvas.width);

  const hash = createHash('sha1').update(JSON.stringify({ frames, columns, tw, v: 2, ...(p.region ? { r: p.region } : {}), ...(p.labels ? { l: p.labels } : {}) })).digest('hex').slice(0, 16);
  const key = `projects/${p.projectId}/v${v.number}/sheets/${hash}.png`;
  const hit = await getObjectOrNull(key);
  if (hit) return { png: hit, url: publicUrl(key), version: v.number, tiles, note };

  const got = await extractFrames(vk, frames, tw);
  const rows = Math.ceil(tiles.length / columns);
  const W = columns * tw + (columns + 1) * GUTTER;
  const H = rows * th + (rows + 1) * GUTTER;
  const comps: import('sharp').OverlayOptions[] = [];
  for (let i = 0; i < tiles.length; i++) {
    let png = got.get(tiles[i].frame);
    if (!png) throw new SheetError(`Could not read frame ${tiles[i].frame} of version ${v.number}.`);
    if (p.region) png = await outlineImage(png, p.region);
    comps.push({
      input: await labelled(png, p.labels?.[i] ? tiles[i].label : `${i + 1}  ${tiles[i].label}`, tw, th),
      left: GUTTER + (i % columns) * (tw + GUTTER),
      top: GUTTER + Math.floor(i / columns) * (th + GUTTER),
    });
  }
  const png = await sharp({ create: { width: W, height: H, channels: 3, background: BG } }).composite(comps).png({ compressionLevel: 9 }).toBuffer();
  await putObject(key, png, 'image/png');
  return { png, url: publicUrl(key), version: v.number, tiles, note };
}

/** Plain-text legend: tile number to frame, time, keyframe and kind. */
export function sheetLegend(s: Sheet, columns?: number): string {
  const lines = s.tiles.map((t, i) => `${i + 1}. frame ${t.frame} · ${f1(t.time)} s · ${t.segment === 'hold' ? `keyframe K${t.slide} (hold)` : `transition ${t.label.split('· ').pop()}`}`);
  return [
    `Contact sheet of version ${s.version} (${s.tiles.length} tile${s.tiles.length === 1 ? '' : 's'}, left to right, top to bottom${columns ? `, ${columns} per row` : ''}; each tile is labelled in the image with its number, frame, time and keyframe):`,
    ...lines,
    ...(s.note ? ['', s.note] : []),
    `Sheet image: ${s.url}`,
  ].join('\n');
}
