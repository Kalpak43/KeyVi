import type { Version } from '@/db/schema';
import { artifactOf } from '../projects';
import * as s2v from '../s2v';
import { getObject, getObjectOrNull, internalUrl, objectExists, publicUrl, putObject } from '../storage';
import type { SpanCover, Timeline, TimelineSegment, TimelineSlide } from './types';

/** What we read from plan.json (0-based slides). */
export interface PlanLite {
  canvas: { width: number; height: number; fps: number };
  totalFrames: number;
  clips: { slide: number; startFrame: number; endFrame: number }[];
  segments: (
    | { type: 'hold'; slide: number; startFrame: number; frames: number }
    | { type: 'transition'; kind: string; from: number; to: number; startFrame: number; frames: number }
  )[];
}

export async function loadPlan(v: Version): Promise<PlanLite | null> {
  const a = await artifactOf(v.id, 'plan');
  if (!a) return null;
  const buf = await getObjectOrNull(a.key);
  if (!buf) return null;
  try {
    return JSON.parse(buf.toString('utf8')) as PlanLite;
  } catch {
    return null;
  }
}

export async function videoKeyOf(v: Version): Promise<string | null> {
  const a = await artifactOf(v.id, 'video');
  return a?.key ?? null;
}

const thumbKey = (projectId: string, n: number, frame: number) => `projects/${projectId}/v${n}/thumbs/${frame}.png`;
const frameKey = (projectId: string, n: number, frame: number, w: number) => `projects/${projectId}/v${n}/frames/${frame}-${w}.png`;

/** Extract frames from the video through the s2v service (<= 32 per request). */
export async function extractFrames(videoKey: string, frames: number[], width?: number): Promise<Map<number, Buffer>> {
  const out = new Map<number, Buffer>();
  const unique = [...new Set(frames)];
  for (let i = 0; i < unique.length; i += 32) {
    const batch = unique.slice(i, i + 32);
    const imgs = await s2v.frames({ videoUrl: internalUrl(videoKey), frames: batch, width });
    for (const img of imgs) out.set(img.frame, Buffer.from(img.png, 'base64'));
  }
  return out;
}

/** One frame at a width, cached in the bucket. */
export async function frameImage(projectId: string, v: Version, frame: number, width: number): Promise<Buffer | null> {
  const key = frameKey(projectId, v.number, frame, width);
  const hit = await getObjectOrNull(key);
  if (hit) return hit;
  const vk = await videoKeyOf(v);
  if (!vk) return null;
  const got = await extractFrames(vk, [frame], width);
  const png = got.get(frame);
  if (!png) return null;
  await putObject(key, png, 'image/png');
  return png;
}

export async function buildTimeline(projectId: string, v: Version): Promise<Timeline | null> {
  const vk = await videoKeyOf(v);
  const plan = await loadPlan(v);
  if (!vk || !plan) return null;

  const holds = new Map<number, { startFrame: number; frames: number }>();
  const segments: TimelineSegment[] = plan.segments.map((s) => {
    if (s.type === 'hold') {
      holds.set(s.slide, { startFrame: s.startFrame, frames: s.frames });
      return { type: 'hold', startFrame: s.startFrame, frames: s.frames, slide: s.slide + 1 };
    }
    return { type: 'transition', startFrame: s.startFrame, frames: s.frames, kind: s.kind, from: s.from + 1, to: s.to + 1 };
  });

  const slides: TimelineSlide[] = plan.clips.map((c) => {
    const h = holds.get(c.slide) ?? { startFrame: c.startFrame, frames: c.endFrame - c.startFrame };
    return {
      slide: c.slide + 1,
      clipStart: c.startFrame,
      clipEnd: c.endFrame,
      holdStart: h.startFrame,
      holdFrames: h.frames,
      thumbFrame: Math.min(plan.totalFrames - 1, h.startFrame + Math.floor(h.frames / 2)),
      thumbUrl: null,
    };
  });

  // thumbnails: only generate the missing ones
  const missing: number[] = [];
  const have = await Promise.all(
    slides.map(async (s) => ({ s, ok: await objectExists(thumbKey(projectId, v.number, s.thumbFrame)) })),
  );
  for (const { s, ok } of have) if (!ok) missing.push(s.thumbFrame);
  if (missing.length) {
    try {
      const got = await extractFrames(vk, missing, 320);
      await Promise.all([...got].map(([f, png]) => putObject(thumbKey(projectId, v.number, f), png, 'image/png')));
    } catch (e) {
      console.warn('[studio] thumbnails failed:', e instanceof Error ? e.message : e);
    }
  }
  for (const { s } of have) {
    const k = thumbKey(projectId, v.number, s.thumbFrame);
    s.thumbUrl = (await objectExists(k)) ? publicUrl(k) : null;
  }

  return {
    version: v.number,
    fps: plan.canvas.fps,
    totalFrames: plan.totalFrames,
    width: plan.canvas.width,
    height: plan.canvas.height,
    videoUrl: publicUrl(vk),
    slides,
    segments,
  };
}

/** Locate a frame in the plan: time, slide (1-based, outgoing for a transition) and segment. */
export function locateFrame(
  plan: PlanLite,
  frame: number,
): { time: number; slide: number | null; segment: { type: 'hold'; slide: number } | { type: 'transition'; kind: string; from: number; to: number } | null } {
  const time = Math.round((frame / plan.canvas.fps) * 1000) / 1000;
  for (const s of plan.segments) {
    const end = s.startFrame + s.frames;
    if (frame >= s.startFrame && frame < end) {
      if (s.type === 'hold') return { time, slide: s.slide + 1, segment: { type: 'hold', slide: s.slide + 1 } };
      return { time, slide: s.from + 1, segment: { type: 'transition', kind: s.kind, from: s.from + 1, to: s.to + 1 } };
    }
  }
  // a cut has 0 frames; the last frame may sit past the end of a rounded segment
  return { time, slide: null, segment: null };
}

/** Every segment (cuts included) that frames from..to touch, in order; `partial` when the span covers only part of it. */
export function coversOf(plan: PlanLite, from: number, to: number): SpanCover[] {
  const out: SpanCover[] = [];
  for (const s of plan.segments) {
    const end = s.startFrame + s.frames; // exclusive
    if (s.frames === 0) {
      if (s.type === 'transition' && s.startFrame > from && s.startFrame <= to) out.push({ type: 'transition', kind: s.kind, from: s.from + 1, to: s.to + 1, partial: false });
      continue;
    }
    if (end <= from || s.startFrame > to) continue;
    const partial = from > s.startFrame || to < end - 1;
    out.push(s.type === 'hold' ? { type: 'hold', slide: s.slide + 1, partial } : { type: 'transition', kind: s.kind, from: s.from + 1, to: s.to + 1, partial });
  }
  return out;
}

export { getObject };
