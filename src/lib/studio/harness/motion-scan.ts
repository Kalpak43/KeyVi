import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { PlanLite } from '../timeline';

/**
 * Motion scan: finds glitches inside the transitions of a rendered video, whatever made them (kv, s2v, or raw Html in
 * gen.py). The critic sees hold frames, so a label that jumps off its circle for a second during a morph is invisible
 * to it.
 *
 * Only the transition segments (plus 2 frames either side, and 2 more for context) are decoded, once, with ffmpeg, as grayscale at 320 px on
 * the long side. For each frame pair the changed pixels (|Δ| > T) are counted. Two kinds of event:
 * - JUMP (split or teleport): a spike (the pair changes at least SPIKE times more than its four neighbours on average)
 *   where detail vanished in one place and the same pattern appeared far away (≥ MIN_DIST), matching there clearly
 *   better than it matches its own place (MATCH), and it is still there one frame later (it landed; fast continuous
 *   motion keeps going). Two look-alike objects that change at once (two circles whose strokes thicken) are not a
 *   move: the pattern must not have been at the far place already. In-place instant swaps (a recolour, a shape or a
 *   number changing at once) also spike, but nothing is displaced, so they are not reported.
 * - BLINK: a patch (≥ BLINK_MIN px) whose pixels differ in frame n from both n−1 and n+1 while n−1 and n+1 agree
 *   there, in a spot that is otherwise still (n−2 … n+2 agree around it, BLINK_STILL), and whose detail is not found
 *   nearby in n−1 or n+1 (FLY; something flying through fast also covers a spot for one frame only): something
 *   vanished or appeared for exactly one frame.
 * `cut` transitions are skipped, and so is the cut frame (the largest change) of a `… cut` transition (`zoom-in cut`).
 * Events closer than MERGE frames are one (the larger is kept).
 */
export interface ScanEvent {
  kind: 'jump' | 'blink';
  frame: number;
  time: number;
  /** 1-based beats (beat n = slide n) */
  fromBeat: number;
  toBeat: number;
  transition: string;
  /** canvas px of the changed region(s): for a jump, where the content left and where it landed */
  bbox: { x: number; y: number; w: number; h: number };
  /** changed pixels of the pair (jump) or the patch (blink) at scan resolution: ranks events */
  size: number;
  /** jump: how far the content moved in one frame, canvas px */
  distance?: number;
}
export interface ScanStrip {
  event: ScanEvent;
  /** frames n−2 … n+1 side by side, cropped around the bbox, bbox outlined */
  png: Buffer;
}
export interface ScanResult {
  events: ScanEvent[];
  strips: ScanStrip[];
  ms: number;
  transitions: number;
  /** set when the scan could not run (no ffmpeg, a decoding error) */
  skipped?: string;
}

const LONG = 320;
const T = 16; // gray levels: below this a pixel counts as unchanged (compression noise)
const FLOOR = 40; // changed pixels of a pair at 320 px: a smaller change is too small to see
const SPIKE = 2; // a jump pair changes at least this many times more than its four neighbours on average
const EDGE = 60; // edge strength that must vanish (or appear) at a pixel: a recolour keeps its edges
const MIN_REGION = 12; // vanished / appeared edge pixels in a region that can take part in a jump
const MIN_DIST = 30; // px at 320: how far the content must move in ONE frame (≈ 180 canvas px on 1920)
const SEARCH = 6; // px at 320: search around the offset between the two regions' centres
const MATCH = 0.63; // far match / best other explanation: below this the content moved (real 0.37–0.59, look-alikes ≥ 0.68)
const BLINK_MIN = 40; // px at 320 in one blinking patch (≈ 1,400 canvas px² on 1920)
const BLINK_STILL = 0.2; // pixels around a blink that change among n−2, n−1, n+1, n+2, per blinking pixel: more is motion
const FLY = 40; // px at 320: how far a blink's detail is looked for in n−1 and n+1 (≈ 240 canvas px on 1920)
const AROUND = 12; // px at 320 around a blink checked for motion (≈ 70 canvas px on 1920)
const MERGE = 3; // frames: events closer than this are one
const STRIPS = 3;

export function ffmpegPath(): string {
  return process.env.FFMPEG || 'ffmpeg';
}

function run(args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath(), args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let err = '';
    child.stdout!.on('data', (c: Buffer) => out.push(c));
    child.stderr!.setEncoding('utf8').on('data', (c: string) => (err = (err + c).slice(-2000)));
    child.on('error', (e) => reject(e));
    child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`ffmpeg exited ${code}: ${err.trim().split('\n').pop()}`))));
  });
}

type Seg = Extract<PlanLite['segments'][number], { type: 'transition' }>;
type Box = ScanEvent['bbox'];

/** Scan size: long side 320, both sides even (what ffmpeg's scale gets). */
function scanSize(c: { width: number; height: number }) {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return c.width >= c.height ? { w: LONG, h: even((LONG * c.height) / c.width) } : { w: even((LONG * c.width) / c.height), h: LONG };
}

/** Decode the frames `wanted` (sorted) of the video file as gray w×h. */
async function decode(file: string, wanted: number[], w: number, h: number): Promise<Map<number, Uint8Array>> {
  // contiguous ranges keep the select expression short
  const ranges: [number, number][] = [];
  for (const f of wanted) {
    const last = ranges.at(-1);
    if (last && f === last[1] + 1) last[1] = f;
    else ranges.push([f, f]);
  }
  const sel = ranges.map(([a, b]) => `between(n\\,${a}\\,${b})`).join('+');
  const raw = await run(['-v', 'error', '-threads', '0', '-i', file, '-an', '-vf', `select='${sel}',scale=${w}:${h}:flags=area,format=gray`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1']);
  const n = w * h;
  const out = new Map<number, Uint8Array>();
  for (let i = 0; i < wanted.length && (i + 1) * n <= raw.length; i++) out.set(wanted[i]!, raw.subarray(i * n, (i + 1) * n));
  return out;
}

interface Region {
  px: number[]; // pixel indexes
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The on-pixels of a mask grouped into regions (4 px blocks, a gap of one block bridged). */
function maskRegions(on: (i: number) => boolean, w: number, h: number, min: number): Region[] {
  const B = 4;
  const bw = Math.ceil(w / B);
  const bh = Math.ceil(h / B);
  const blocks: number[][] = Array.from({ length: bw * bh }, () => []);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(y * w + x)) blocks[((y / B) | 0) * bw + ((x / B) | 0)]!.push(y * w + x);
  const lit = blocks.map((p) => p.length >= 2);
  const seen = new Uint8Array(bw * bh);
  const out: Region[] = [];
  for (let s = 0; s < lit.length; s++) {
    if (!lit[s] || seen[s]) continue;
    const r: Region = { px: [], x0: w, y0: h, x1: -1, y1: -1 };
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      for (const i of blocks[k]!) {
        r.px.push(i);
        const x = i % w;
        const y = (i / w) | 0;
        if (x < r.x0) r.x0 = x;
        if (x > r.x1) r.x1 = x;
        if (y < r.y0) r.y0 = y;
        if (y > r.y1) r.y1 = y;
      }
      const kx = k % bw;
      const ky = (k / bw) | 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = kx + dx;
          const ny = ky + dy;
          if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
          const nk = ny * bw + nx;
          if (lit[nk] && !seen[nk]) {
            seen[nk] = 1;
            stack.push(nk);
          }
        }
      }
    }
    if (r.px.length >= min) out.push(r);
  }
  return out;
}

/** Edge strength per pixel (|dx| + |dy|). */
function gradient(f: Uint8Array, w: number, h: number): Uint8Array {
  const g = new Uint8Array(w * h);
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x;
      g[i] = Math.min(255, Math.abs(f[i]! - f[i + 1]!) + Math.abs(f[i]! - f[i + w]!));
    }
  }
  return g;
}

function centroid(r: Region, w: number) {
  let x = 0;
  let y = 0;
  for (const i of r.px) {
    x += i % w;
    y += (i / w) | 0;
  }
  return { x: x / r.px.length, y: y / r.px.length };
}

/** Every pixel of a region's bounding box: the template keeps the shape between the edges. */
function boxPx(r: Region, w: number): number[] {
  const out: number[] = [];
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) out.push(y * w + x);
  return out;
}

/** Mean difference between the pixels `px` of src and dst shifted by (dx, dy); Infinity when under 80% land inside. */
function shifted(src: Uint8Array, dst: Uint8Array, px: number[], dx: number, dy: number, w: number, h: number): number {
  let s = 0;
  let n = 0;
  for (const i of px) {
    const x = (i % w) + dx;
    const y = ((i / w) | 0) + dy;
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    s += Math.abs(src[i]! - dst[y * w + x]!);
    n++;
  }
  return n >= px.length * 0.8 ? s / n : Infinity;
}

/** The best match of `px` (in src) in dst over the shifts (ox ± r, oy ± r). */
function bestShift(src: Uint8Array, dst: Uint8Array, px: number[], ox: number, oy: number, r: number, w: number, h: number): number {
  let best = Infinity;
  for (let dy = oy - r; dy <= oy + r; dy++) for (let dx = ox - r; dx <= ox + r; dx++) best = Math.min(best, shifted(src, dst, px, dx, dy, w, h));
  return best;
}

interface Teleport {
  P: Region;
  Q: Region;
  dist: number;
  ratio: number;
}

/**
 * A teleport between frames a and b (edge images; c = the frame after b): detail that VANISHED in one place (P: edges
 * much weaker in b than in a) reappears far away (Q: edges much stronger in b) with the same pattern. Both ways are
 * tried, because the place left behind often changes too (a label jumps off its circle while the circle recolours):
 * Q's new pattern is looked for in a around P, and P's old pattern in b around Q. A far match counts when it is clearly
 * better (MATCH) than both other explanations: the pattern matching its own place (it stayed and changed style), and
 * the pattern matching the far place in the same frame (a look-alike was there all along). It must also land: Q's
 * pattern is still near Q in c. Returns the best match.
 */
function teleport(ga: Uint8Array, gb: Uint8Array, gc: Uint8Array | undefined, w: number, h: number): Teleport | null {
  const gone = maskRegions((i) => ga[i]! - gb[i]! > EDGE, w, h, MIN_REGION);
  if (!gone.length) return null;
  const arrived = maskRegions((i) => gb[i]! - ga[i]! > EDGE, w, h, MIN_REGION);
  let hit: Teleport | null = null;
  const tq = new Map<Region, { px: number[]; local: number }>();
  const tp = new Map<Region, { px: number[]; local: number }>();
  for (const P of gone) {
    const cp = centroid(P, w);
    for (const Q of arrived) {
      const cq = centroid(Q, w);
      const dist = Math.hypot(cq.x - cp.x, cq.y - cp.y);
      const size = P.px.length / Q.px.length;
      if (dist < MIN_DIST || size < 1 / 4 || size > 4) continue;
      const ox = Math.round(cp.x - cq.x);
      const oy = Math.round(cp.y - cq.y);
      let q = tq.get(Q);
      if (!q) {
        const px = boxPx(Q, w);
        tq.set(Q, (q = { px, local: bestShift(gb, ga, px, 0, 0, 2, w, h) }));
      }
      let p = tp.get(P);
      if (!p) {
        const px = boxPx(P, w);
        tp.set(P, (p = { px, local: bestShift(ga, gb, px, 0, 0, 2, w, h) }));
      }
      // Q's new pattern (b) in a where P was, against: its own place in a, P's place in b
      const r1 = bestShift(gb, ga, q.px, ox, oy, SEARCH, w, h) / Math.max(1, Math.min(q.local, bestShift(gb, gb, q.px, ox, oy, SEARCH, w, h)));
      // P's old pattern (a) in b where Q is, against: its own place in b, Q's place in a
      const r2 = bestShift(ga, gb, p.px, -ox, -oy, SEARCH, w, h) / Math.max(1, Math.min(p.local, bestShift(ga, ga, p.px, -ox, -oy, SEARCH, w, h)));
      const ratio = Math.min(r1, r2);
      if (ratio >= MATCH || (hit && ratio >= hit.ratio)) continue;
      // it landed: what arrived at Q is still near Q one frame later (a fast move or a camera whip keeps going)
      const stay = gc ? bestShift(gb, gc, q.px, 0, 0, SEARCH, w, h) / Math.max(1, q.local) : 0;
      if (process.env.SCAN_DEBUG) console.log(`  P ${P.x0},${P.y0} -> Q ${Q.x0},${Q.y0} dist ${dist.toFixed(0)}: ${r1.toFixed(2)} / ${r2.toFixed(2)}, stay ${stay.toFixed(2)}`);
      if (stay < MATCH) hit = { P, Q, dist, ratio };
    }
  }
  return hit;
}

/**
 * Whether the detail `px` of src is found in dst somewhere within FLY: the best, over the shifts, of its match there
 * against the better of two other explanations: its own place in dst, and a look-alike at that shift in src itself
 * (a node next to an identical node). Under MATCH: it moved there.
 */
function movedTo(src: Uint8Array, dst: Uint8Array, px: number[], w: number, h: number): number {
  const here = shifted(src, dst, px, 0, 0, w, h);
  let best = Infinity;
  for (let dy = -FLY; dy <= FLY; dy++) {
    for (let dx = -FLY; dx <= FLY; dx++) {
      if (Math.abs(dx) + Math.abs(dy) < 3) continue;
      const m = shifted(src, dst, px, dx, dy, w, h);
      if (m >= MATCH * here || m / Math.max(1, here) >= best) continue;
      best = Math.min(best, m / Math.max(1, Math.min(here, shifted(src, src, px, dx, dy, w, h))));
    }
  }
  return best;
}

/**
 * A patch that is in frame b but in neither a nor c (or the other way round), while the frames around it, a0 a c c2
 * (n−2, n−1, n+1, n+2), agree there and around it: a one-frame blink of something standing still. Anything that moves
 * through the patch (a highlight box sliding over cells, a line sweeping past, a fast camera pan) makes those frames
 * differ, and is motion.
 */
function blink(a0: Uint8Array, a: Uint8Array, b: Uint8Array, c: Uint8Array, c2: Uint8Array, grad: (f: 'a' | 'b' | 'c') => Uint8Array, w: number, h: number): Region | null {
  const on = (i: number) => Math.abs(a[i]! - b[i]!) > T && Math.abs(c[i]! - b[i]!) > T && Math.abs(a[i]! - c[i]!) <= T / 2;
  let count = 0;
  for (let i = 0; i < a.length; i++) if (on(i)) count++;
  if (count < BLINK_MIN) return null;
  let best: Region | null = null;
  for (const r of maskRegions(on, w, h, BLINK_MIN)) {
    if (r.x1 - r.x0 < 3 || r.y1 - r.y0 < 3 || (best && r.px.length <= best.px.length)) continue;
    let moving = 0;
    for (let y = Math.max(0, r.y0 - AROUND); y <= Math.min(h - 1, r.y1 + AROUND); y++) {
      for (let x = Math.max(0, r.x0 - AROUND); x <= Math.min(w - 1, r.x1 + AROUND); x++) {
        const i = y * w + x;
        if (Math.abs(a[i]! - c[i]!) > T || Math.abs(a0[i]! - a[i]!) > T || Math.abs(c[i]! - c2[i]!) > T) moving++;
      }
    }
    if (moving > BLINK_STILL * r.px.length) continue;
    // something flying through fast is in the patch in one frame only, too (one entering from off screen is in no
    // frame before): look for the patch's detail in the neighbouring frames nearby. Found: it moved; not found: it
    // blinked. The detail is b's when something appeared in b, else a's (and c's) when something vanished in b.
    const [ga, gb, gc] = [grad('a'), grad('b'), grad('c')];
    const px = boxPx(r, w);
    let ea = 0;
    let eb = 0;
    for (const i of px) {
      ea += ga[i]!;
      eb += gb[i]!;
    }
    const pairs = eb >= ea ? [[gb, ga], [gb, gc]] : [[ga, gb], [gc, gb]];
    const moved = pairs.some(([src, dst]) => movedTo(src!, dst!, px, w, h) < MATCH);
    if (process.env.SCAN_DEBUG) console.log(`  blink ${r.x0},${r.y0} ${r.x1 - r.x0 + 1}x${r.y1 - r.y0 + 1} (${r.px.length}): moving ${moving}, energy a ${ea} b ${eb}, moved ${moved}`);
    if (moved) continue;
    best = r;
  }
  return best;
}

/** Scan a plan's transitions, given a decoder for the frames the scan asks for (gray, w×h). */
export async function scanFrames(plan: PlanLite, get: (frames: number[], w: number, h: number) => Promise<Map<number, Uint8Array>>): Promise<{ events: ScanEvent[]; transitions: number }> {
  const { w, h } = scanSize(plan.canvas);
  const fps = plan.canvas.fps || 30;
  const last = plan.totalFrames - 1;
  const segs = plan.segments.filter((s): s is Seg => s.type === 'transition' && s.frames > 0 && s.kind.trim() !== 'cut');
  const want = new Set<number>();
  for (const s of segs) for (let f = Math.max(0, s.startFrame - 4); f <= Math.min(last, s.startFrame + s.frames + 4); f++) want.add(f);
  if (!want.size) return { events: [], transitions: 0 };
  const frames = await get([...want].sort((a, b) => a - b), w, h);
  const sx = plan.canvas.width / w;
  const sy = plan.canvas.height / h;
  const box = (rs: Region[]): Box => {
    const x0 = Math.min(...rs.map((r) => r.x0));
    const y0 = Math.min(...rs.map((r) => r.y0));
    const x1 = Math.max(...rs.map((r) => r.x1));
    const y1 = Math.max(...rs.map((r) => r.y1));
    return { x: Math.round(x0 * sx), y: Math.round(y0 * sy), w: Math.round((x1 - x0 + 1) * sx), h: Math.round((y1 - y0 + 1) * sy) };
  };
  const grads = new Map<number, Uint8Array>();
  const grad = (n: number) => {
    let g = grads.get(n);
    if (!g) grads.set(n, (g = gradient(frames.get(n)!, w, h)));
    return g;
  };
  // changed pixels between frame n−1 and n
  const diffs = new Map<number, number>();
  const diff = (n: number) => {
    let d = diffs.get(n);
    if (d === undefined) {
      const a = frames.get(n - 1);
      const b = frames.get(n);
      d = 0;
      if (a && b) for (let i = 0; i < a.length; i++) if (Math.abs(a[i]! - b[i]!) > T) d++;
      diffs.set(n, d);
    }
    return d;
  };
  const events: ScanEvent[] = [];
  for (const s of segs) {
    const from = Math.max(1, s.startFrame - 2);
    const to = Math.min(last - 1, s.startFrame + s.frames + 2);
    // a "zoom-in cut" style transition: its cut frame is the largest change, and meant
    let cutFrame = -1;
    if (/\bcut\b/.test(s.kind)) {
      let mx = -1;
      for (let n = s.startFrame; n <= s.startFrame + s.frames; n++) if (diff(n) > mx) [mx, cutFrame] = [diff(n), n];
    }
    const base = { fromBeat: s.from + 1, toBeat: s.to + 1, transition: s.kind };
    for (let n = from; n <= to; n++) {
      if (Math.abs(n - cutFrame) <= 1) continue;
      const d = diff(n);
      if (d < FLOOR || !frames.has(n - 1) || !frames.has(n)) continue;
      const nb = Math.max((diff(n - 2) + diff(n - 1) + diff(n + 1) + diff(n + 2)) / 4, FLOOR / 2);
      if (process.env.SCAN_DEBUG && d > SPIKE * nb) console.log(`frame ${n}: d ${d} nb ${nb}`);
      if (d > SPIKE * nb) {
        const hit = teleport(grad(n - 1), grad(n), frames.has(n + 1) ? grad(n + 1) : undefined, w, h);
        if (hit) {
          events.push({ kind: 'jump', frame: n, time: n / fps, ...base, bbox: box([hit.P, hit.Q]), size: d, distance: Math.round(hit.dist * sx) });
          continue;
        }
      }
      const [a0, a, b, c, c2] = [n - 2, n - 1, n, n + 1, n + 2].map((k) => frames.get(k));
      if (a0 && a && b && c && c2 && diff(n + 1) >= FLOOR && Math.abs(n + 1 - cutFrame) > 1) {
        const r = blink(a0, a, b, c, c2, (f) => grad(f === 'a' ? n - 1 : f === 'b' ? n : n + 1), w, h);
        if (r) events.push({ kind: 'blink', frame: n, time: n / fps, ...base, bbox: box([r]), size: r.px.length });
      }
    }
  }
  // merge events closer than MERGE frames (keep the larger)
  events.sort((a, b) => a.frame - b.frame);
  const merged: ScanEvent[] = [];
  for (const e of events) {
    const prev = merged.at(-1);
    if (prev && e.frame - prev.frame < MERGE) {
      if (e.size > prev.size) merged[merged.length - 1] = e;
    } else merged.push(e);
  }
  return { events: merged, transitions: segs.length };
}

/** A strip for an event: frames n−2 … n+1 side by side, cropped around the bbox with a margin, bbox outlined. */
async function strip(file: string, plan: PlanLite, e: ScanEvent): Promise<Buffer> {
  const W = plan.canvas.width;
  const H = plan.canvas.height;
  // the crop: the bbox with a margin, at least 40% of the canvas each way, inside the canvas, even sizes
  const m = Math.round(Math.min(W, H) * 0.08);
  const even = (n: number) => n - (n % 2);
  const cw = even(Math.min(W, Math.max(e.bbox.w + 2 * m, Math.round(W * 0.4))));
  const ch = even(Math.min(H, Math.max(e.bbox.h + 2 * m, Math.round(H * 0.4))));
  const cx = Math.min(W - cw, Math.max(0, Math.round(e.bbox.x + e.bbox.w / 2 - cw / 2)));
  const cy = Math.min(H - ch, Math.max(0, Math.round(e.bbox.y + e.bbox.h / 2 - ch / 2)));
  // tiles 420 px wide (landscape) or 300 px (portrait), so a strip stays about 1,700 px wide or less
  const tw = cw >= ch ? 420 : 300;
  const th = even(Math.round((tw * ch) / cw));
  const f0 = Math.max(0, e.frame - 2);
  const f1 = Math.min(plan.totalFrames - 1, e.frame + 1);
  const vf = [
    `crop=${cw}:${ch}:${cx}:${cy}`,
    `drawbox=x=${e.bbox.x - cx}:y=${e.bbox.y - cy}:w=${e.bbox.w}:h=${e.bbox.h}:color=magenta@0.9:t=${Math.max(3, Math.round(cw / 220))}`,
    `scale=${tw}:${th}`,
    `tile=${f1 - f0 + 1}x1:padding=6:color=white`,
  ].join(',');
  // seek just before frame f0 (the first frame at or after it is f0), take f1 − f0 + 1 frames
  const ss = Math.max(0, (f0 - 0.5) / (plan.canvas.fps || 30)).toFixed(4);
  return run(['-v', 'error', '-ss', ss, '-i', file, '-an', '-frames:v', String(f1 - f0 + 1), '-vf', vf, '-fps_mode', 'passthrough', '-update', '1', '-f', 'image2', '-vcodec', 'png', 'pipe:1']);
}

/** The events a strip is made for: the largest few, in time order. */
export function topEvents(events: ScanEvent[], max = STRIPS): ScanEvent[] {
  return [...events]
    .sort((a, b) => b.size - a.size)
    .slice(0, max)
    .sort((a, b) => a.frame - b.frame);
}

/**
 * Scan a rendered MP4 (bytes) with its plan, and make strips for the top events. Never throws: a failure comes back
 * as `skipped` (no ffmpeg, a decoding error); a failed strip is left out.
 */
export async function motionScan(video: Buffer, plan: PlanLite, strips = STRIPS): Promise<ScanResult> {
  const t0 = Date.now();
  let dir = '';
  try {
    dir = await mkdtemp(path.join(os.tmpdir(), 's2v-scan-'));
    const file = path.join(dir, 'video.mp4');
    await writeFile(file, video);
    const r = await scanFrames(plan, (frames, w, h) => decode(file, frames, w, h));
    const out: ScanStrip[] = [];
    for (const event of topEvents(r.events, strips)) {
      try {
        out.push({ event, png: await strip(file, plan, event) });
      } catch (e) {
        console.warn('[studio] motion scan strip failed:', e instanceof Error ? e.message : e);
      }
    }
    return { ...r, strips: out, ms: Date.now() - t0 };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const missing = (e as NodeJS.ErrnoException)?.code === 'ENOENT' || /ENOENT/.test(msg);
    return { events: [], strips: [], transitions: 0, ms: Date.now() - t0, skipped: missing ? 'ffmpeg is not installed' : msg.slice(0, 200) };
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}

/** One event as one line. */
export function eventLine(e: ScanEvent): string {
  const b = e.bbox;
  const what = e.kind === 'jump' ? `part of the picture jumped ~${e.distance ?? 0} px in one frame (split or teleport)` : 'something vanished or appeared for one frame';
  return `${e.kind.toUpperCase()} at frame ${e.frame} (${e.time.toFixed(2)} s), beat ${e.fromBeat} → ${e.toBeat} (${e.transition}), box x ${b.x} y ${b.y} ${b.w}×${b.h}: ${what}`;
}

/** The MOTION SCAN section: one line per event (at most `max`), or why the scan did not run. */
export function scanLines(r: ScanResult, max = 6): string[] {
  if (r.skipped) return [`MOTION SCAN skipped: ${r.skipped}.`];
  if (!r.events.length) return [`MOTION SCAN: ${r.transitions} transition${r.transitions === 1 ? '' : 's'} scanned, no glitches found.`];
  const lines = [`MOTION SCAN: ${r.events.length} glitch${r.events.length === 1 ? '' : 'es'} in ${r.transitions} transitions (beat n = slide n; box in canvas px):`];
  for (const e of r.events.slice(0, max)) lines.push(`- ${eventLine(e)}`);
  if (r.events.length > max) lines.push(`- … ${r.events.length - max} more`);
  if (r.strips.length) lines.push(`Strips follow for ${r.strips.length === r.events.length ? (r.strips.length === 1 ? 'it' : 'each') : `the ${r.strips.length} largest`}: frames n−2, n−1, n, n+1 left to right, the box outlined in magenta.`);
  return lines;
}
