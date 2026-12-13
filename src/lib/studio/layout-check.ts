/**
 * The deterministic half of the output check (a "computational sensor"): reads the layout s2v measured
 * (measurements.json) and the plan, and reports what is wrong for sure, with no model involved:
 *  - text that overlaps other text,
 *  - text that runs off the canvas,
 *  - text drawn too small for the canvas,
 *  - a canvas whose shape does not match the request ("vertical", "9:16", "short" on a landscape canvas, …).
 * s2v measures only the keyframes that take part in a morph, so the report says how many keyframes it covered.
 * Keyframes are reported as K1, K2… (1-based, as the UI shows them).
 */

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface MeasuredLite {
  box: Box;
  layout?: Box;
  unit?: { x: number; y: number };
  text?: string;
  isText?: boolean;
  textBox?: Box | null;
  style?: { fontSize?: number; opacity?: number };
}
export interface MeasurementsLite {
  slides: { slide: number; elements: Record<string, MeasuredLite> }[];
}
export interface Canvas {
  width: number;
  height: number;
}

export interface LayoutFinding {
  /** K<n> of the keyframe, or '' for the whole video */
  where: string;
  problem: string;
}
export interface LayoutReport {
  findings: LayoutFinding[];
  /** keyframes measured / keyframes in the video */
  measured: number;
  slides: number;
}

const MAX_FINDINGS = 24;

/** The smallest readable text for a canvas: 2.2% of its short side (24 px at 1080), never under 18 px. */
export function minTextPx(c: Canvas): number {
  return Math.max(18, Math.round(Math.min(c.width, c.height) * 0.022));
}

const area = (b: Box) => Math.max(0, b.w) * Math.max(0, b.h);
function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
const quote = (s: string | undefined) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return `"${t.length > 28 ? `${t.slice(0, 27)}…` : t}"`;
};

/** The size the text is drawn at on the canvas: its font size times its own scale and any SVG viewBox scale. */
function drawnFontPx(e: MeasuredLite): number | null {
  const fs = e.style?.fontSize;
  if (!fs) return null;
  const own = e.layout && e.layout.h > 0 ? e.box.h / e.layout.h : 1;
  const unit = e.unit?.y && e.unit.y > 0 ? e.unit.y : 1;
  return fs * own * unit;
}

/** "vertical" / "portrait" / "9:16" / "short(s)" / "reel" / "tiktok" asks for a tall canvas; "square" / "1:1" a square one. */
export function formatFinding(request: string, c: Canvas): LayoutFinding | null {
  const r = request.toLowerCase();
  const wantsTall = /\b(vertical|portrait|9\s*[:x×]\s*16|shorts?|reels?|tiktok|stories)\b/.test(r) && !/\b(horizontal|landscape|16\s*[:x×]\s*9)\b/.test(r);
  const wantsSquare = /\b(square|1\s*[:x×]\s*1)\b/.test(r);
  if (wantsTall && c.width >= c.height)
    return { where: '', problem: `the request asks for a vertical video but the canvas is ${c.width}×${c.height}; use 1080×1920 and lay every scene out for a tall screen` };
  if (wantsSquare && !wantsTall && c.width !== c.height)
    return { where: '', problem: `the request asks for a square video but the canvas is ${c.width}×${c.height}; use 1080×1080` };
  return null;
}

export function layoutCheck(m: MeasurementsLite | null, canvas: Canvas, slides: number, request?: string): LayoutReport {
  const findings: LayoutFinding[] = [];
  const fmt = request ? formatFinding(request, canvas) : null;
  if (fmt) findings.push(fmt);
  const minPx = minTextPx(canvas);
  for (const s of m?.slides ?? []) {
    const k = `K${s.slide + 1}`;
    const texts = Object.entries(s.elements)
      .map(([id, e]) => ({ id, e, tb: e.textBox ?? null }))
      .filter((t): t is { id: string; e: MeasuredLite; tb: Box } => Boolean(t.e.isText && t.tb && area(t.tb) > 4 && (t.e.style?.opacity ?? 1) >= 0.15));
    // text over text: more than 15% of the smaller text's box is covered by the other
    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        const a = texts[i];
        const b = texts[j];
        const o = overlap(a.tb, b.tb);
        if (o > 0.15 * Math.min(area(a.tb), area(b.tb))) findings.push({ where: k, problem: `text ${quote(a.e.text)} overlaps text ${quote(b.e.text)}` });
      }
    }
    // text off the canvas (more than 2 px outside)
    for (const t of texts) {
      const out = [
        t.tb.x < -2 ? `left by ${Math.round(-t.tb.x)} px` : '',
        t.tb.y < -2 ? `top by ${Math.round(-t.tb.y)} px` : '',
        t.tb.x + t.tb.w > canvas.width + 2 ? `right by ${Math.round(t.tb.x + t.tb.w - canvas.width)} px` : '',
        t.tb.y + t.tb.h > canvas.height + 2 ? `bottom by ${Math.round(t.tb.y + t.tb.h - canvas.height)} px` : '',
      ].filter(Boolean);
      if (out.length) findings.push({ where: k, problem: `text ${quote(t.e.text)} runs off the ${out.join(', ')}` });
    }
    // text too small to read: one line per keyframe
    const small = texts
      .map((t) => ({ t, px: drawnFontPx(t.e) }))
      .filter((x): x is { t: (typeof texts)[number]; px: number } => x.px !== null && x.px < minPx)
      .sort((a, b) => a.px - b.px);
    if (small.length) {
      const ex = small.slice(0, 3).map((x) => `${quote(x.t.e.text)} ${Math.round(x.px)} px`).join(', ');
      findings.push({ where: k, problem: `${small.length} text${small.length > 1 ? 's' : ''} under ${minPx} px, too small for a ${canvas.width}×${canvas.height} canvas (${ex})` });
    }
  }
  return { findings: findings.slice(0, MAX_FINDINGS), measured: m?.slides.length ?? 0, slides };
}

/** The report as the text block that goes into a generate/render result and into the reviewer's turn. */
export function layoutText(r: LayoutReport): string {
  const cover = r.measured
    ? `measured ${r.measured} of ${r.slides} keyframes (s2v measures only keyframes in a morph)`
    : `no keyframe measured (s2v measures only keyframes in a morph), so only the canvas was checked`;
  if (!r.findings.length) return `LAYOUT CHECK: no problems found; ${cover}.`;
  return [
    `LAYOUT CHECK: ${r.findings.length} problem(s), found by measuring the layout (certain, not a guess); ${cover}:`,
    ...r.findings.map((f) => `- ${f.where ? `${f.where}: ` : ''}${f.problem}`),
  ].join('\n');
}

/** Parse the measurements artifact; null when it is missing or not JSON. */
export function parseMeasurements(json: string | Buffer | null | undefined): MeasurementsLite | null {
  if (!json) return null;
  try {
    const m = JSON.parse(json.toString()) as MeasurementsLite;
    return Array.isArray(m?.slides) ? m : null;
  } catch {
    return null;
  }
}
