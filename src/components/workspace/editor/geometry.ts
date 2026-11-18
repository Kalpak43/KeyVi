import type { Annotation, SpanCover, Timeline, TimelineSegment } from '@/lib/studio/types';

export type Region = NonNullable<Annotation['region']>;
export type Handle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';
export const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
export const MIN_SIZE = 0.01;

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** The largest rectangle with the video's aspect ratio that fits the container, centred (letterboxing). */
export function fitRect(cw: number, ch: number, vw: number, vh: number) {
  if (cw <= 0 || ch <= 0 || vw <= 0 || vh <= 0) return { left: 0, top: 0, width: 0, height: 0 };
  const scale = Math.min(cw / vw, ch / vh);
  const width = vw * scale;
  const height = vh * scale;
  return { left: (cw - width) / 2, top: (ch - height) / 2, width, height };
}

export function rectFrom(a: { x: number; y: number }, b: { x: number; y: number }): Region {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

export function resizeRegion(orig: Region, handle: Handle, p: { x: number; y: number }): Region {
  let l = orig.x;
  let r = orig.x + orig.w;
  let t = orig.y;
  let b = orig.y + orig.h;
  if (handle.includes('w')) l = p.x;
  if (handle.includes('e')) r = p.x;
  if (handle.includes('n')) t = p.y;
  if (handle.includes('s')) b = p.y;
  return rectFrom({ x: l, y: t }, { x: r, y: b });
}

export function moveRegion(orig: Region, dx: number, dy: number): Region {
  return { ...orig, x: clamp(orig.x + dx, 0, 1 - orig.w), y: clamp(orig.y + dy, 0, 1 - orig.h) };
}

export function segmentAt(tl: Timeline, frame: number): TimelineSegment | undefined {
  return tl.segments.find((s) => frame >= s.startFrame && frame < s.startFrame + s.frames) ?? tl.segments.at(-1);
}

export function slideLabel(tl: Timeline, frame: number): string {
  const s = segmentAt(tl, frame);
  if (!s) return '';
  if (s.type === 'hold') return `Keyframe ${s.slide}`;
  return `${s.kind ?? 'transition'} ${s.from} → ${s.to}`;
}

/** Slide whose clip contains the frame (for highlighting in the strip). */
export function currentSlide(tl: Timeline, frame: number): number | null {
  const s = segmentAt(tl, frame);
  if (!s) return null;
  return s.type === 'hold' ? (s.slide ?? null) : (s.from ?? null);
}

/** Pick a ruler step (in seconds) so ticks are at least `minPx` apart. */
export function rulerStep(pxPerSecond: number, minPx = 70): number {
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 120, 300];
  return steps.find((s) => s * pxPerSecond >= minPx) ?? 600;
}

export interface Span {
  from: number;
  to: number;
}

/** Frames (inclusive) where a span edge snaps: the first and last frame of every segment. */
export function snapPoints(tl: Timeline): number[] {
  const pts = new Set<number>();
  for (const s of tl.segments) {
    if (s.frames > 0) {
      pts.add(s.startFrame);
      pts.add(s.startFrame + s.frames - 1);
    } else pts.add(s.startFrame);
  }
  return [...pts].sort((a, b) => a - b);
}

/** Every segment the span touches, in order (client-side twin of the server's coversOf). */
export function coversIn(tl: Timeline, from: number, to: number): SpanCover[] {
  const out: SpanCover[] = [];
  for (const s of tl.segments) {
    const end = s.startFrame + s.frames;
    if (s.frames === 0) {
      if (s.type === 'transition' && s.startFrame > from && s.startFrame <= to) out.push({ type: 'transition', kind: s.kind ?? 'cut', from: s.from ?? 0, to: s.to ?? 0, partial: false });
      continue;
    }
    if (end <= from || s.startFrame > to) continue;
    const partial = from > s.startFrame || to < end - 1;
    out.push(s.type === 'hold' ? { type: 'hold', slide: s.slide ?? 0, partial } : { type: 'transition', kind: s.kind ?? '', from: s.from ?? 0, to: s.to ?? 0, partial });
  }
  return out;
}

/** "K2→K3" (or "K2") from the covered segments. */
export function keyframeRange(covers: SpanCover[] | undefined): string {
  if (!covers?.length) return '';
  const f = covers[0];
  const l = covers[covers.length - 1];
  const a = f.type === 'hold' ? f.slide : f.from;
  const b = l.type === 'hold' ? l.slide : l.to;
  return a === b ? `K${a}` : `K${a}→K${b}`;
}

export const secs = (frame: number, fps: number) => (frame / fps).toFixed(2);
