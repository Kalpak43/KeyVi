import { z } from 'zod';
import type { LlmTool } from './llm/types';
import { assemble, checkSlide, describeSlide, FALLBACK_ID, gapsOf, NAME_ATTR, nameProblem, parseSlides, setAttr, SlideError, slideName, slidesOfFragment, syncIds, type ParsedDeck } from './slides';
import type { Workspace } from './workspace';

/** write_file refuses a deck file larger than this: build and change decks slide by slide instead. */
export const MAX_DECK_WRITE = 16_000;

const pathProp = { type: 'string', description: 'Deck or sub-deck file (default: the entry file).' };
const editItem = {
  type: 'object',
  properties: {
    old: { type: 'string', description: 'exact text inside the slide' },
    new: { type: 'string' },
    replace_all: { type: 'boolean' },
  },
  required: ['old', 'new'],
};

export const SLIDE_TOOLS: LlmTool[] = [
  {
    name: 'outline',
    description:
      'List the keyframes (slides) of a deck or sub-deck file: stable slide id (s1, s2…), position, data-duration, data-transition, data-ids, sub-deck links, size and the start of its text, plus the size of the head (styles) and tail. Start here instead of reading the whole file.',
    inputSchema: { type: 'object', properties: { path: pathProp } },
  },
  {
    name: 'read_slides',
    description: 'Read the HTML of some slides by id (from outline). head: true also returns everything before the first slide (the <head>, styles, deck root).',
    inputSchema: {
      type: 'object',
      properties: { path: pathProp, ids: { type: 'array', items: { type: 'string' } }, head: { type: 'boolean' } },
    },
  },
  {
    name: 'slides',
    description: [
      'Change the slides of a deck or sub-deck file with a list of operations, applied in order, all or nothing. Ids are stable: inserting never renumbers other slides; new slides get new ids (returned).',
      'Operations:',
      '- {op:"insert", after:"s3"|"start", html:"<section data-slide …>…</section>…"} adds one or more new slides.',
      '- {op:"insert", copy_of:"s3", count:4, after?:"s3", edits?:[…], duration?, transition?} adds `count` copies of a slide (default right after it), each with the same edits applied. Use it for keyframe sequences: copy, then change only what differs.',
      '- {op:"edit", ids:["s4","s5"], edits:[{old, new, replace_all?}]} replaces exact text inside each of those slides (each `old` must be found once per slide unless replace_all).',
      '- {op:"replace", id:"s4", html:"<section data-slide …>…</section>"} rewrites one slide.',
      '- {op:"delete", ids:["s6"]}, {op:"move", id:"s6", after:"s2"|"start"}.',
      '- {op:"set", ids:["s2"], duration?:"2.5", transition?:"morph 0.8"} sets data-duration / data-transition ("" removes it).',
      'Names: give every slide a short descriptive data-slide-name (e.g. "intro", "bars-empty", "bars-grow"); the name is its id in every later request. insert takes name (one slide) or names (one per slide); copies of a named slide are named <name>-2, <name>-3… unless you pass names; set {ids:[one], name} renames.',
      'Batch several operations in one call. A new deck: write_file its head with the deck root and the FIRST slide only, then add the rest here.',
    ].join('\n'),
    inputSchema: {
      type: 'object',
      properties: {
        path: pathProp,
        ops: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              op: { type: 'string', enum: ['insert', 'edit', 'replace', 'delete', 'move', 'set'] },
              id: { type: 'string' },
              ids: { type: 'array', items: { type: 'string' } },
              after: { type: 'string' },
              html: { type: 'string' },
              copy_of: { type: 'string' },
              count: { type: 'integer' },
              edits: { type: 'array', items: editItem },
              duration: { type: 'string' },
              transition: { type: 'string' },
              name: { type: 'string', description: 'insert (one slide) or set (one slide): its data-slide-name; "" removes it' },
              names: { type: 'array', items: { type: 'string' }, description: 'insert: one name per new slide' },
            },
            required: ['op'],
          },
        },
      },
      required: ['ops'],
    },
  },
];

const Edit = z.object({ old: z.string().min(1), new: z.string(), replace_all: z.boolean().optional() });
const Op = z.object({
  op: z.enum(['insert', 'edit', 'replace', 'delete', 'move', 'set']),
  id: z.string().optional(),
  ids: z.array(z.string()).optional(),
  after: z.string().optional(),
  html: z.string().optional(),
  copy_of: z.string().optional(),
  count: z.number().int().min(1).max(60).optional(),
  edits: z.array(Edit).optional(),
  duration: z.union([z.string(), z.number()]).optional(),
  transition: z.string().optional(),
  name: z.string().optional(),
  names: z.array(z.string()).optional(),
});

interface Loaded {
  path: string;
  deck: ParsedDeck;
  slides: string[];
  ids: string[];
  next: number;
  reset: boolean;
  dups: string[];
}

async function load(ws: Workspace, p: string | undefined): Promise<Loaded> {
  const path = p ?? ws.entry;
  if (!ws.has(path)) throw new SlideError(`no such file: ${path}`);
  if (!ws.isText(path)) throw new SlideError(`${path} is not a text file`);
  const deck = parseSlides(await ws.readText(path));
  const { ids: stored, reset } = syncIds(ws.slideIds, path, deck.spans.length);
  const slides = deck.spans.map((s) => deck.text.slice(s.start, s.end));
  // a slide's id is its name; unnamed slides (and duplicate names) keep an automatic id for this run
  const names = slides.map(slideName);
  const dups = new Set(names.filter((n, i) => n && names.indexOf(n) !== i));
  let next = stored.next;
  const ids = slides.map((_, i) => {
    const n = names[i];
    if (n && !dups.has(n)) return n;
    return FALLBACK_ID.test(stored.ids[i]) ? stored.ids[i] : `s${next++}`;
  });
  return { path, deck, slides, ids, next, reset, dups: [...dups] as string[] };
}

function applyEdits(slide: string, id: string, edits: z.infer<typeof Edit>[]): string {
  let cur = slide;
  for (const e of edits) {
    const n = cur.split(e.old).length - 1;
    if (n === 0) throw new SlideError(`slide ${id}: text not found: ${JSON.stringify(e.old.slice(0, 120))}. Read the slide and copy the text exactly.`);
    if (n > 1 && !e.replace_all) throw new SlideError(`slide ${id}: text found ${n} times: ${JSON.stringify(e.old.slice(0, 80))}. Add context or pass replace_all.`);
    cur = e.replace_all ? cur.split(e.old).join(e.new) : cur.replace(e.old, () => e.new);
  }
  checkSlide(cur, id);
  return cur;
}

const fmtSize = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`);

export function outlineText(l: Loaded): string {
  const { deck, slides, ids, path } = l;
  const head = deck.spans.length ? deck.spans[0].start : deck.text.length;
  const tail = deck.spans.length ? deck.text.length - deck.spans[deck.spans.length - 1].end : 0;
  const unnamed = ids.filter((id) => FALLBACK_ID.test(id)).length;
  const lines = [
    `${path}: ${slides.length} slide(s), head ${fmtSize(head)} chars, tail ${fmtSize(tail)} chars` +
      (l.dups.length ? `. Duplicate slide names (rename them): ${l.dups.join(', ')}` : '') +
      (unnamed ? `. ${unnamed} slide(s) have no ${NAME_ATTR} (automatic ids s1, s2… last only for this request): name them with set {name}` : ''),
  ];
  slides.forEach((s, i) => {
    const d = describeSlide(s);
    const bits = [
      `${ids[i]} #${i + 1}`,
      d.duration !== null ? `dur ${d.duration}` : null,
      d.transition !== null ? `→ ${d.transition}` : null,
      d.ids.length ? `ids: ${d.ids.slice(0, 12).join(',')}${d.ids.length > 12 ? ',…' : ''}` : null,
      d.subdecks.length ? `subdeck: ${d.subdecks.join(',')}` : null,
      `${fmtSize(s.length)}`,
      d.text ? JSON.stringify(d.text.length > 70 ? `${d.text.slice(0, 70)}…` : d.text) : null,
    ];
    lines.push(bits.filter(Boolean).join(' | '));
  });
  return lines.join('\n');
}

/** For write_file / edit_file results on a deck file: the slide ids the slide tools will use, or '' for other files. */
export async function slideIdsNote(ws: Workspace, path: string): Promise<string> {
  try {
    if (!/\.html?$/i.test(path)) return '';
    const l = await load(ws, path);
    if (!l.slides.length) return '';
    const unnamed = l.ids.filter((id) => FALLBACK_ID.test(id)).length;
    return `\nSlides of ${path} (use these ids with the slide tools): ${l.ids.join(', ')}${unnamed ? ` (${unnamed} unnamed: give them a data-slide-name)` : ''}`;
  } catch {
    return '';
  }
}

export async function runSlideTool(name: string, raw: unknown, ws: Workspace): Promise<{ text: string; detail: string }> {
  if (name === 'outline') {
    const a = z.object({ path: z.string().optional() }).parse(raw ?? {});
    const l = await load(ws, a.path);
    return { text: outlineText(l), detail: `${l.slides.length} slides` };
  }
  if (name === 'read_slides') {
    const a = z.object({ path: z.string().optional(), ids: z.array(z.string()).optional(), head: z.boolean().optional() }).parse(raw ?? {});
    const l = await load(ws, a.path);
    const out: string[] = [];
    if (a.head) out.push(`--- head of ${l.path} ---\n${l.deck.text.slice(0, l.deck.spans[0]?.start ?? l.deck.text.length)}`);
    for (const id of a.ids ?? []) {
      const i = l.ids.indexOf(id);
      if (i < 0) throw new SlideError(`no slide ${id} in ${l.path} (ids: ${l.ids.join(', ') || 'none'})`);
      out.push(`--- ${id} (#${i + 1}) ---\n${l.slides[i]}`);
    }
    if (!out.length) throw new SlideError('give ids and/or head: true');
    const n = (a.ids ?? []).length;
    return { text: out.join('\n\n'), detail: `${n} slide${n === 1 ? '' : 's'}${a.head ? ' + head' : ''}` };
  }

  // slides
  const a = z.object({ path: z.string().optional(), ops: z.array(Op).min(1) }).parse(raw);
  const l = await load(ws, a.path);
  const slides = [...l.slides];
  const ids = [...l.ids];
  const gaps: (string | null)[] = gapsOf(l.deck);
  let next = l.next;
  const notes: string[] = [];
  const at = (id: string | undefined, what: string) => {
    if (!id) throw new SlideError(`${what}: missing slide id`);
    const i = ids.indexOf(id);
    if (i < 0) throw new SlideError(`${what}: no slide ${id}. Slides are referred to by their name (data-slide-name); the ids are: ${ids.join(', ')}. Nothing was changed: send the operations again with these ids.`);
    return i;
  };
  const afterIndex = (after: string | undefined, what: string, fallback: number) => (after === 'start' ? 0 : after ? at(after, what) + 1 : fallback);
  const attrs = (s: string, dur: string | number | undefined, tr: string | undefined) => {
    let out = s;
    if (dur !== undefined) out = setAttr(out, 'data-duration', String(dur) === '' ? null : String(dur));
    if (tr !== undefined) out = setAttr(out, 'data-transition', tr === '' ? null : tr);
    return out;
  };
  const named = (s: string, n: string | undefined) => {
    if (n === undefined) return s;
    if (n !== '') {
      const p = nameProblem(n);
      if (p) throw new SlideError(p);
    }
    return setAttr(s, NAME_ATTR, n === '' ? null : n);
  };
  /** after slide i changed: its id follows its name; an unnamed slide keeps (or gets) an automatic id */
  const refresh = (i: number) => {
    const n = slideName(slides[i]);
    if (n) ids[i] = n;
    else if (!FALLBACK_ID.test(ids[i] ?? '')) ids[i] = `s${next++}`;
  };
  /** the next free "<base>-<k>" for copies of a named slide */
  const autoName = (base: string, taken: Set<string>) => {
    const root = base.replace(/-\d+$/, '');
    for (let k = 2; ; k++) if (!taken.has(`${root}-${k}`) && !ids.includes(`${root}-${k}`)) return `${root}-${k}`;
  };

  for (const [k, op] of a.ops.entries()) {
    const what = `op ${k + 1} (${op.op})`;
    switch (op.op) {
      case 'insert': {
        let made: string[];
        let pos: number;
        if (op.copy_of) {
          const src = at(op.copy_of, what);
          const one = attrs(op.edits?.length ? applyEdits(slides[src], `${op.copy_of} copy`, op.edits) : slides[src], op.duration, op.transition);
          made = Array.from({ length: op.count ?? 1 }, () => one);
          const srcName = slideName(slides[src]);
          const taken = new Set<string>();
          made = made.map((s, j) => {
            const n = op.names?.[j] ?? (j === 0 && op.name !== undefined ? op.name : srcName ? autoName(srcName, taken) : undefined);
            if (n) taken.add(n);
            return n === undefined ? s : named(s, n);
          });
          pos = afterIndex(op.after, what, src + 1);
        } else {
          if (!op.html) throw new SlideError(`${what}: give html or copy_of`);
          if (!op.after) throw new SlideError(`${what}: give after (a slide id or "start")`);
          made = slidesOfFragment(op.html).map((s, j) => named(attrs(s, op.duration, op.transition), op.names?.[j] ?? (j === 0 ? op.name : undefined)));
          pos = afterIndex(op.after, what, slides.length);
        }
        slides.splice(pos, 0, ...made);
        ids.splice(pos, 0, ...made.map(() => ''));
        gaps.splice(pos, 0, ...made.map(() => null));
        made.forEach((_, j) => refresh(pos + j));
        const newIds = ids.slice(pos, pos + made.length);
        notes.push(`inserted ${newIds.join(', ')} at #${pos + 1}`);
        break;
      }
      case 'edit': {
        if (!op.edits?.length) throw new SlideError(`${what}: give edits`);
        const targets = op.ids ?? (op.id ? [op.id] : []);
        if (!targets.length) throw new SlideError(`${what}: give ids`);
        for (const id of targets) {
          const i = at(id, what);
          slides[i] = applyEdits(slides[i], id, op.edits);
          refresh(i);
        }
        notes.push(`edited ${targets.join(', ')}`);
        break;
      }
      case 'replace': {
        if (!op.html) throw new SlideError(`${what}: give html`);
        const i = at(op.id, what);
        const got = slidesOfFragment(op.html);
        if (got.length !== 1) throw new SlideError(`${what}: html must be exactly one slide (use insert for more)`);
        slides[i] = named(got[0], op.name);
        refresh(i);
        notes.push(`replaced ${op.id}`);
        break;
      }
      case 'delete': {
        const targets = op.ids ?? (op.id ? [op.id] : []);
        if (!targets.length) throw new SlideError(`${what}: give ids`);
        for (const id of targets) {
          const i = at(id, what);
          slides.splice(i, 1);
          ids.splice(i, 1);
          gaps.splice(i, 1);
        }
        notes.push(`deleted ${targets.join(', ')}`);
        break;
      }
      case 'move': {
        const i = at(op.id, what);
        const [s] = slides.splice(i, 1);
        const [id] = ids.splice(i, 1);
        const [g] = gaps.splice(i, 1);
        const pos = afterIndex(op.after, what, -1);
        if (pos < 0) throw new SlideError(`${what}: give after (a slide id or "start")`);
        slides.splice(pos, 0, s);
        ids.splice(pos, 0, id);
        gaps.splice(pos, 0, g);
        notes.push(`moved ${id} to #${pos + 1}`);
        break;
      }
      case 'set': {
        const targets = op.ids ?? (op.id ? [op.id] : []);
        if (!targets.length) throw new SlideError(`${what}: give ids`);
        if (op.duration === undefined && op.transition === undefined && op.name === undefined) throw new SlideError(`${what}: give duration, transition and/or name`);
        if (op.name !== undefined && targets.length !== 1) throw new SlideError(`${what}: name one slide at a time`);
        for (const id of targets) {
          const i = at(id, what);
          slides[i] = named(attrs(slides[i], op.duration, op.transition), op.name);
          refresh(i);
        }
        notes.push(`set ${targets.join(', ')}`);
        break;
      }
    }
  }
  if (!slides.length) throw new SlideError('a deck needs at least one slide');
  const finalNames = slides.map(slideName).filter((n): n is string => !!n);
  const dup = finalNames.find((n, i) => finalNames.indexOf(n) !== i);
  if (dup) throw new SlideError(`two slides would be named "${dup}"; slide names must be unique in a file. Nothing was changed.`);
  const text = assemble(l.deck, slides, gaps);
  ws.write(l.path, text);
  ws.slideIds.set(l.path, { ids, next });
  return {
    text: `${l.path}: ${notes.join('; ')}. Now ${slides.length} slides: ${ids.join(' ')}`,
    detail: notes.join('; ').slice(0, 200),
  };
}

export { SlideError };
