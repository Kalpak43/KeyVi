/**
 * Slide-level view of a deck file: the agent reads and changes one keyframe (`<section data-slide>`) at a time
 * instead of rewriting the whole file. The file stays the s2v deck it always was; these helpers cut it into
 * head + slides + tail by exact text ranges and splice it back, so everything outside a changed slide is
 * left byte for byte.
 *
 * Slide ids (s1, s2, …) are stable for the run: they live on the Workspace, not in the file. Inserting a
 * slide never renumbers the others. A change made outside the slide tools that alters the slide count
 * (write_file, edit_file) starts the ids again from s1.
 */

export interface SlideSpan {
  start: number; // offset of '<section'
  end: number; // offset just after '</section>'
}
export interface ParsedDeck {
  text: string;
  spans: SlideSpan[];
}

/** Blank out comments and <style>/<script> bodies (same length), so tags inside them are not seen. */
function mask(text: string): string {
  const blank = (m: string) => m.replace(/[^\n]/g, ' ');
  return text
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/(<(style|script)\b[^>]*>)([\s\S]*?)(<\/\2\s*>)/gi, (_m, open: string, _t, body: string, close: string) => open + blank(body) + close);
}

const OPEN = /<section\b[^>]*>/gi;
const isSlideTag = (tag: string) => /\sdata-slide(?=[\s=>/])/i.test(tag);

/** Every top-level `<section data-slide>` of an HTML text, in order. */
export function parseSlides(text: string): ParsedDeck {
  const m = mask(text);
  const spans: SlideSpan[] = [];
  const re = new RegExp(OPEN.source, 'gi');
  let pos = 0;
  for (;;) {
    re.lastIndex = pos;
    const open = re.exec(m);
    if (!open) break;
    if (!isSlideTag(open[0])) {
      pos = open.index + open[0].length;
      continue;
    }
    const end = closeOf(m, open.index + open[0].length);
    if (end < 0) throw new SlideError(`a <section data-slide> at character ${open.index} has no closing </section>`);
    spans.push({ start: open.index, end });
    pos = end;
  }
  return { text, spans };
}

/** Offset just after the </section> that closes a section whose opening tag ends at `from`. */
function closeOf(m: string, from: number): number {
  const re = /<section\b[^>]*>|<\/section\s*>/gi;
  re.lastIndex = from;
  let depth = 1;
  for (let x = re.exec(m); x; x = re.exec(m)) {
    depth += x[0][1] === '/' ? -1 : 1;
    if (depth === 0) return x.index + x[0].length;
  }
  return -1;
}

export class SlideError extends Error {}

/** The slides in an HTML fragment given by the model (one or more whole `<section data-slide>` elements, nothing else). */
export function slidesOfFragment(html: string): string[] {
  const t = html.trim();
  const { spans } = parseSlides(t);
  if (!spans.length) throw new SlideError('the html must be whole <section data-slide …>…</section> element(s)');
  let rest = t;
  for (const s of [...spans].reverse()) rest = rest.slice(0, s.start) + rest.slice(s.end);
  if (rest.replace(/<!--[\s\S]*?-->/g, '').trim()) throw new SlideError('the html may only contain <section data-slide> elements (put shared CSS in the head or a stylesheet)');
  return spans.map((s) => t.slice(s.start, s.end));
}

/** Check that a slide's text is still exactly one whole slide (after an edit). */
export function checkSlide(html: string, id: string): void {
  const got = slidesOfFragment(html);
  if (got.length !== 1) throw new SlideError(`slide ${id} would become ${got.length} slides; edit one slide at a time`);
}

// ------------------------------------------------------------- attributes
function openTag(slide: string): string {
  return /^<section\b[^>]*>/i.exec(slide)![0];
}
export function getAttr(slide: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(openTag(slide));
  return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null;
}
export function setAttr(slide: string, name: string, value: string | null): string {
  const tag = openTag(slide);
  const re = new RegExp(`\\s+${name}(\\s*=\\s*("[^"]*"|'[^']*'|[^\\s>]+))?(?=[\\s>/])`, 'i');
  let next = tag.replace(re, '');
  if (value !== null) next = next.replace(/\s*(\/?>)$/, ` ${name}="${value.replace(/"/g, '&quot;')}"$1`);
  return next + slide.slice(tag.length);
}

/** One line per slide for the outline. */
export function describeSlide(slide: string): { duration: string | null; transition: string | null; ids: string[]; text: string; subdecks: string[] } {
  const ids = [...slide.matchAll(/\sdata-id\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
  const subdecks = [...slide.matchAll(/\sdata-subdeck\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
  const text = mask(slide)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { duration: getAttr(slide, 'data-duration'), transition: getAttr(slide, 'data-transition'), ids: [...new Set(ids)], text, subdecks };
}

// ---------------------------------------------------------------- names
/** Slides are named with data-slide-name (kept in the file, ignored by s2v and Hyperframes); the name is the slide's id. */
export const NAME_ATTR = 'data-slide-name';
const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
export const FALLBACK_ID = /^s\d+$/;

export function nameProblem(name: string): string | null {
  if (!NAME_RE.test(name)) return `slide name "${name}" must be lowercase letters, digits, - or _ (max 48, e.g. "bars-grow")`;
  if (FALLBACK_ID.test(name)) return `slide name "${name}" looks like an automatic id (s1, s2…); pick a descriptive name`;
  return null;
}
/** The slide's name when it has a valid one. */
export function slideName(slide: string): string | null {
  const n = getAttr(slide, NAME_ATTR);
  return n && !nameProblem(n) ? n : null;
}

// ------------------------------------------------------------------ ids
export interface SlideIds {
  ids: string[];
  next: number;
}

/** Ids for the slides of `path`, kept while the count matches; otherwise (first use, or a change outside the slide tools) s1…sn. */
export function syncIds(map: Map<string, SlideIds>, path: string, count: number): { ids: SlideIds; reset: boolean } {
  const cur = map.get(path);
  if (cur && cur.ids.length === count) return { ids: cur, reset: false };
  const fresh = { ids: Array.from({ length: count }, (_, i) => `s${i + 1}`), next: count + 1 };
  map.set(path, fresh);
  return { ids: fresh, reset: !!cur };
}

/** Text before each slide: gaps[i] sits between slide i − 1 and slide i (comments, whitespace); gaps[0] is ''. */
export function gapsOf(deck: ParsedDeck): string[] {
  return deck.spans.map((s, i) => (i === 0 ? '' : deck.text.slice(deck.spans[i - 1].end, s.start)));
}

/** The gap given to a slide that has none of its own (a new slide): a newline and the first slide's indentation. */
export function defaultGap(deck: ParsedDeck): string {
  const head = deck.text.slice(0, deck.spans[0]?.start ?? 0);
  return '\n' + (/[ \t]*$/.exec(head)?.[0] ?? '');
}

/** Rebuild the file: head, each slide with the text before it, tail. Everything else is left byte for byte. */
export function assemble(deck: ParsedDeck, slides: string[], gaps: (string | null)[]): string {
  const { text, spans } = deck;
  if (!spans.length) throw new SlideError('the file has no <section data-slide>; write its first slide with write_file');
  const head = text.slice(0, spans[0].start);
  const tail = text.slice(spans[spans.length - 1].end);
  const def = defaultGap(deck);
  const body = slides
    .map((s, i) => {
      const g = gaps[i];
      // the first slide sits right after the head; a moved slide keeps its comment but not its blank lines
      if (i === 0) return (g && g.trim() ? g.trimStart() : '') + s;
      return (g ?? def) + s;
    })
    .join('');
  return head + body + tail;
}

// --------------------------------------------------------------- motion check
/**
 * How much the deck moves, measured from its source: keyframes, transitions by kind, holds, and how many neighbouring
 * keyframes share elements (data-id), which is what a morph animates. Returned as one or two lines for the render result,
 * with a warning when the deck reads as a slideshow.
 */
export function motionCheck(text: string): string | null {
  const { spans } = parseSlides(text);
  if (spans.length < 2) return null;
  const slides = spans.map((s) => text.slice(s.start, s.end));
  const holds = slides.map((s) => Number(getAttr(s, 'data-duration') ?? 3)).filter((n) => Number.isFinite(n));
  const kinds = new Map<string, number>();
  let morphs = 0;
  let shared = 0;
  const idsOf = (s: string) => new Set([...s.matchAll(/\sdata-id\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]));
  let prev = idsOf(slides[0]);
  for (let i = 0; i < slides.length - 1; i++) {
    const kind = (getAttr(slides[i], 'data-transition') ?? 'fade').trim().split(/\s+/)[0].toLowerCase() || 'fade';
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    if (kind === 'morph') morphs++;
    const next = idsOf(slides[i + 1]);
    if ([...next].some((id) => prev.has(id))) shared++;
    prev = next;
  }
  const n = slides.length - 1;
  const avgHold = holds.reduce((a, b) => a + b, 0) / Math.max(1, holds.length);
  const pct = (x: number) => `${Math.round((100 * x) / n)}%`;
  const line =
    `MOTION CHECK: ${slides.length} keyframes, ${n} transitions (${[...kinds].map(([k, v]) => `${v} ${k}`).join(', ')}), ` +
    `morphs ${pct(morphs)}, neighbouring keyframes sharing elements ${pct(shared)}, average hold ${avgHold.toFixed(1)} s.`;
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const features: [string, number][] = [
    ['sub-decks', count(/\sdata-subdeck\s*=/gi)],
    ['media', count(/\sdata-media(?=[\s=>])/gi)],
    ['data-draw', count(/\sdata-draw\s*=/gi)],
    ['spin', count(/\sdata-animate\s*=/gi)],
    ['delay/stagger', count(/\sdata-(?:delay|stagger)\s*=/gi)],
    ['data-ease', count(/\sdata-ease\s*=/gi)],
  ];
  const used = features.filter(([, v]) => v > 0);
  const featureLine = `\nFeatures used: ${used.length ? used.map(([k, v]) => `${k} ${v}`).join(', ') : 'none'}${used.length < features.length ? `; not used: ${features.filter(([, v]) => !v).map(([k]) => k).join(', ')}` : ''}.`;
  const bare = used.length === 0 && slides.length >= 6 ? ' The deck uses none of the per-element features: see USE THE WHOLE TOOLBOX (draw lines, stagger arrivals, sub-decks for ongoing motion, media for ambient life during holds).' : '';
  const problems: string[] = [];
  if (morphs / n < 0.5) problems.push('fewer than half the transitions are morphs');
  if (shared / n < 0.5) problems.push('most neighbouring keyframes share no data-id, so nothing carries over between them');
  const slow = avgHold > 3 ? `\nHolds average ${avgHold.toFixed(1)} s: the picture stands still most of the time. Add beats (more keyframes) or shorten holds to 0.3–1.5 s, keeping 2–3 s only where the viewer must read.` : '';
  if (!problems.length || slides.length < 5) return line + featureLine + bare + slow;
  return `${line}\nThis reads as a SLIDESHOW (${problems.join('; ')}). Rework it into scenes of short keyframe sequences: copy each keyframe and change one beat, keep lasting elements on the same data-id, morph between beats.${featureLine}${bare}${slow}`;
}
