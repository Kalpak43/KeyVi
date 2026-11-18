import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { StoredAnnotation } from '@/db/schema';
import { getVersion } from '../projects';
import { getObject, putObject } from '../storage';
import { buildContactSheet, sheetLegend } from './sheet';
import { coversOf, extractFrames, loadPlan, locateFrame, videoKeyOf, type PlanLite } from './timeline';
import type { Annotation } from './types';

export const SPAN_TILES = 8;

export class AnnotationError extends Error {}

type Region = NonNullable<Annotation['region']>;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function normaliseRegion(r: Region): Region {
  const x = clamp01(r.x);
  const y = clamp01(r.y);
  const w = Math.min(clamp01(r.w), 1 - x);
  const h = Math.min(clamp01(r.h), 1 - y);
  return { x, y, w, h };
}

/** Draw the region as a visible outline (magenta with thin white lines either side). */
export async function outlineImage(png: Buffer, region: Region | null): Promise<Buffer> {
  if (!region) return png;
  const meta = await sharp(png).metadata();
  const W = meta.width ?? 1280;
  const H = meta.height ?? 720;
  const x = Math.round(region.x * W);
  const y = Math.round(region.y * H);
  const w = Math.max(2, Math.round(region.w * W));
  const h = Math.max(2, Math.round(region.h * H));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<rect x="${x - 3}" y="${y - 3}" width="${w + 6}" height="${h + 6}" fill="none" stroke="#fff" stroke-width="2"/>
<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#ff00cc" stroke-width="4"/>
<rect x="${x + 3}" y="${y + 3}" width="${Math.max(1, w - 6)}" height="${Math.max(1, h - 6)}" fill="none" stroke="#fff" stroke-width="1.5"/>
</svg>`;
  return sharp(png).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).png().toBuffer();
}

/** The region cut out of a frame, padded ~8% on every side. */
export async function cropRegion(png: Buffer, region: Region, pad = 0.08): Promise<Buffer> {
  const meta = await sharp(png).metadata();
  const W = meta.width ?? 1280;
  const H = meta.height ?? 720;
  const px = region.w * pad;
  const py = region.h * pad;
  const x0 = Math.max(0, Math.floor((region.x - px) * W));
  const y0 = Math.max(0, Math.floor((region.y - py) * H));
  const x1 = Math.min(W, Math.ceil((region.x + region.w + px) * W));
  const y1 = Math.min(H, Math.ceil((region.y + region.h + py) * H));
  return sharp(png)
    .extract({ left: x0, top: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) })
    .png()
    .toBuffer();
}

/** Resolve annotations against the plan and make their images (outlined frame, optional crop). */
export async function resolveAnnotations(projectId: string, input: Annotation[]): Promise<StoredAnnotation[]> {
  const out: StoredAnnotation[] = [];
  for (const a of input) {
    const v = await getVersion(projectId, a.version);
    if (!v || v.status !== 'rendered') throw new AnnotationError(`Annotation refers to version ${a.version}, which is not a rendered version of this project.`);
    const plan = await loadPlan(v);
    const vk = await videoKeyOf(v);
    if (!plan || !vk) throw new AnnotationError(`Version ${a.version} has no plan or video.`);
    if (a.frame < 0 || a.frame >= plan.totalFrames) {
      throw new AnnotationError(`Frame ${a.frame} is outside version ${a.version} (0..${plan.totalFrames - 1}).`);
    }
    const region = a.region ? normaliseRegion(a.region) : null;
    if (region && (region.w < 0.002 || region.h < 0.002)) throw new AnnotationError('The annotated region is too small.');
    const png = (await extractFrames(vk, [a.frame], 1280)).get(a.frame);
    if (!png) throw new AnnotationError(`Could not read frame ${a.frame} of version ${a.version}.`);
    const id = randomUUID();
    const span = a.toFrame != null;
    if (span) {
      if (a.toFrame! <= a.frame) throw new AnnotationError('A span needs toFrame greater than frame.');
      if (a.toFrame! >= plan.totalFrames) throw new AnnotationError(`Frame ${a.toFrame} is outside version ${a.version} (0..${plan.totalFrames - 1}).`);
    }
    const imageKey = `projects/${projectId}/annotations/${id}.png`;
    let startKey: string | null = null;
    if (span) {
      // the sheet of the span (region outlined on every tile) is the image; the start frame is kept beside it
      const sheet = await buildContactSheet({ projectId, version: a.version, mode: 'range', fromFrame: a.frame, toFrame: a.toFrame, count: SPAN_TILES, columns: 4, width: 480, region });
      await putObject(imageKey, sheet.png, 'image/png');
      startKey = `projects/${projectId}/annotations/${id}-start.png`;
      await putObject(startKey, await outlineImage(png, region), 'image/png');
    } else {
      await putObject(imageKey, await outlineImage(png, region), 'image/png');
    }
    let cropKey: string | null = null;
    if (region) {
      cropKey = `projects/${projectId}/annotations/${id}-crop.png`;
      await putObject(cropKey, await cropRegion(png, region), 'image/png');
    }
    const loc = locateFrame(plan, a.frame);
    out.push({
      version: a.version,
      frame: a.frame,
      ...(span ? { toFrame: a.toFrame, toTime: Math.round((a.toFrame! / plan.canvas.fps) * 1000) / 1000, covers: coversOf(plan, a.frame, a.toFrame!) } : {}),
      region,
      ...(a.note?.trim() ? { note: a.note.trim().slice(0, 1000) } : {}),
      time: loc.time,
      slide: loc.slide,
      segment: loc.segment,
      imageUrl: null,
      imageKey,
      cropKey,
      ...(startKey ? { startKey } : {}),
    });
  }
  return out;
}

/** "end of slide 2 hold", "the slide 2→3 morph", ... */
export function describeCovers(covers: NonNullable<StoredAnnotation['covers']>, a: Pick<StoredAnnotation, 'frame' | 'toFrame'>, plan?: PlanLite | null): string {
  const seg = (c: (typeof covers)[number]) => (plan ? plan.segments.find((s) => (c.type === 'hold' ? s.type === 'hold' && s.slide + 1 === c.slide : s.type === 'transition' && s.from + 1 === c.from && s.to + 1 === c.to && s.frames > 0 && s.startFrame <= (a.toFrame ?? 0) && s.startFrame + s.frames > a.frame)) : undefined);
  return covers
    .map((c) => {
      const name = c.type === 'hold' ? `slide ${c.slide} hold` : c.kind === 'cut' ? `the slide ${c.from}→${c.to} cut` : `the slide ${c.from}→${c.to} ${c.kind}`;
      if (!c.partial) return name;
      const s = seg(c);
      if (c.type === 'hold') {
        if (s) {
          const startsAtStart = a.frame <= s.startFrame;
          const endsAtEnd = (a.toFrame ?? 0) >= s.startFrame + s.frames - 1;
          if (startsAtStart && !endsAtEnd) return `start of ${name}`;
          if (!startsAtStart && endsAtEnd) return `end of ${name}`;
        }
        return `part of ${name}`;
      }
      return `part of ${name.startsWith('the ') ? name : `the ${name}`}`;
    })
    .join(', ');
}

/** Plain words for one stored annotation. */
export function describeAnnotation(a: StoredAnnotation, canvas?: { width: number; height: number }, plan?: PlanLite | null): string {
  const where = !a.segment
    ? ''
    : a.segment.type === 'hold'
      ? `, slide ${a.segment.slide} hold`
      : `, ${a.segment.kind} transition from slide ${a.segment.from} to slide ${a.segment.to}`;
  let region = 'whole frame (no region)';
  if (a.region) {
    if (canvas) {
      const px = (n: number, s: number) => Math.round(n * s);
      const pc = (n: number) => `${(n * 100).toFixed(1)}%`;
      region = `region x=${px(a.region.x, canvas.width)},y=${px(a.region.y, canvas.height)},w=${px(a.region.w, canvas.width)},h=${px(a.region.h, canvas.height)} in canvas px (${canvas.width}×${canvas.height}) = x=${pc(a.region.x)},y=${pc(a.region.y)},w=${pc(a.region.w)},h=${pc(a.region.h)} of the canvas`;
    } else {
      const pc = (n: number) => `${(n * 100).toFixed(1)}%`;
      region = `region x=${pc(a.region.x)},y=${pc(a.region.y)},w=${pc(a.region.w)},h=${pc(a.region.h)} of the canvas`;
    }
  }
  if (a.toFrame != null) {
    const covers = a.covers?.length ? describeCovers(a.covers, a, plan) : 'nothing listed';
    const spanRegion = a.region ? region.replace('region ', 'region (the same area throughout) ') : 'whole frame';
    return `span frames ${a.frame}–${a.toFrame} (${a.time.toFixed(2)}–${(a.toTime ?? 0).toFixed(2)} s) of v${a.version}, covering: ${covers}; ${spanRegion}${a.note ? ` — note: ${a.note}` : ''}`;
  }
  return `frame ${a.frame} (${a.time.toFixed(2)} s) of v${a.version}${where}, ${region}${a.note ? ` — note: ${a.note}` : ''}`;
}

/** Descriptions for annotations, each with the canvas (and for spans the plan) of its own version (one lookup per distinct version). */
export async function describeAnnotations(projectId: string, anns: StoredAnnotation[]): Promise<string[]> {
  const plans = new Map<number, Promise<{ canvas?: { width: number; height: number }; plan?: PlanLite | null }>>();
  const infoOf = (n: number) => {
    let p = plans.get(n);
    if (!p) {
      p = (async () => {
        const v = await getVersion(projectId, n);
        if (!v) return {};
        const plan = await loadPlan(v);
        const canvas = v.result?.width && v.result?.height ? { width: v.result.width, height: v.result.height } : plan?.canvas;
        return { canvas, plan };
      })().catch(() => ({}));
      plans.set(n, p);
    }
    return p;
  };
  return Promise.all(
    anns.map(async (a) => {
      const info = a.region || a.toFrame != null ? await infoOf(a.version) : {};
      return describeAnnotation(a, a.region ? info.canvas : undefined, info.plan);
    }),
  );
}

export async function annotationImages(a: StoredAnnotation): Promise<{ outlined: Buffer | null; crop: Buffer | null; start: Buffer | null }> {
  const outlined = a.imageKey ? await getObject(a.imageKey).catch(() => null) : null;
  const crop = a.cropKey ? await getObject(a.cropKey).catch(() => null) : null;
  const start = a.startKey ? await getObject(a.startKey).catch(() => null) : null;
  return { outlined, crop, start };
}

/** Tile legend of a span annotation's sheet (the sheet itself is cached in the bucket, so this is cheap). */
export async function spanLegend(projectId: string, a: StoredAnnotation): Promise<string | null> {
  if (a.toFrame == null) return null;
  try {
    const sheet = await buildContactSheet({ projectId, version: a.version, mode: 'range', fromFrame: a.frame, toFrame: a.toFrame, count: SPAN_TILES, columns: 4, width: 480, region: a.region });
    return sheetLegend(sheet, 4);
  } catch {
    return null;
  }
}
