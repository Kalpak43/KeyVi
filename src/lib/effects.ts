import { and, desc, eq } from 'drizzle-orm';
import { effects, type Effect, type EffectParam } from '@/db/schema';
import { db } from './db';
import { GeneratorError, runGenerator, withGenerated, type GeneratorInput } from './generator';
import { createProject, listProjects } from './projects';
import { renderAndStore } from './render';
import type { DeckFile } from './s2v';

/**
 * Effects library. An effect is a named, versioned Python function
 *
 *     def expand(inner: str, attrs: dict, p: dict, ctx: dict) -> dict
 *
 * that turns one element marked `data-effect="name"` (or `name@3` to pin a version) with optional
 * `data-effect-params='{"speed": 20}'` into plain deck markup: it returns
 *   inner  new inner HTML of the element (omit to keep it),
 *   attrs  attributes to set on the element ("class" and "style" are appended to, the rest replaced),
 *   css    CSS added once per deck file (inside <style data-fx="name@N">).
 * `p` is the parameters, checked against the effect's schema and filled with defaults; `ctx` has `prefix`
 * (a class/keyframe prefix unique to name@version, e.g. "fx-typing-1"), `uid` (unique per use) and `name`/`version`.
 * Effects must keep to what s2v renders deterministically: CSS animations go on a `data-media` element (s2v plays and
 * seeks them), never JavaScript.
 *
 * The platform expands effects before a deck goes to s2v (s2v itself knows nothing about them), in the same sandbox
 * that runs deck generators. An effect is usable once the user approves it; proposing one renders a preview first.
 */

export class EffectError extends Error {}

const NAME_RE = /^[a-z][a-z0-9-]{1,39}$/;
const USE_RE = /data-effect\s*=\s*["']([a-z][a-z0-9-]*)(?:@(\d+))?["']/g;
const FX_DIR = '_fx';

/** The expander: finds every element with data-effect in the deck's HTML files and rewrites it. Standard library only. */
const EXPANDER = String.raw`
import json, os, re, html
from html.parser import HTMLParser

defs = {}
for fn in sorted(os.listdir("_fx")):
    if fn.endswith(".json") and fn != "job.json":
        d = json.load(open("_fx/" + fn))
        defs["%s@%d" % (d["name"], d["version"])] = d
job = json.load(open("_fx/job.json"))
latest = job["latest"]          # name -> version used when the deck does not pin one
fns = {}
for key, d in defs.items():
    ns = {}
    exec(compile(d["code"], "effect " + key, "exec"), ns)
    if "expand" not in ns:
        raise SystemExit("effect %s has no expand() function" % key)
    fns[key] = ns["expand"]

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}

class Finder(HTMLParser):
    def __init__(self, text):
        super().__init__(convert_charrefs=False)
        self.lines = [0]
        for m in re.finditer("\n", text):
            self.lines.append(m.end())
        self.stack, self.found = [], []
    def off(self):
        l, c = self.getpos()
        return self.lines[l - 1] + c
    def handle_starttag(self, tag, attrs):
        start = self.off()
        end = start + len(self.get_starttag_text())
        a = dict((k, v if v is not None else "") for k, v in attrs)
        if tag in VOID:
            if "data-effect" in a:
                raise SystemExit("data-effect on <%s>: put it on an element with content" % tag)
            return
        self.stack.append([tag, start, end, a])
    def handle_startendtag(self, tag, attrs):
        # self-closing tags (SVG shapes: <circle .../>) carry effects too; they have no inner HTML
        a = dict((k, v if v is not None else "") for k, v in attrs)
        if "data-effect" in a:
            start = self.off()
            end = start + len(self.get_starttag_text())
            self.found.append((tag, start, end, end, a, True))
    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                t, s, e, a = self.stack[i]
                del self.stack[i:]
                if "data-effect" in a:
                    self.found.append((t, s, e, self.off(), a, False))
                return

def coerce(name, spec, v, key):
    t = spec["type"]
    if t == "number":
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            raise SystemExit("%s: parameter %s must be a number" % (key, name))
        if "min" in spec and v < spec["min"] or "max" in spec and v > spec["max"]:
            raise SystemExit("%s: parameter %s must be within %s..%s" % (key, name, spec.get("min"), spec.get("max")))
        return v
    if t == "boolean":
        if not isinstance(v, bool):
            raise SystemExit("%s: parameter %s must be true or false" % (key, name))
        return v
    if t == "enum":
        if v not in spec.get("options", []):
            raise SystemExit("%s: parameter %s must be one of %s" % (key, name, ", ".join(spec.get("options", []))))
        return v
    if not isinstance(v, str) or len(v) > 200 or re.search(r"[<>{};]", v):
        raise SystemExit("%s: parameter %s must be a short plain string" % (key, name))
    return v

def esc(v):
    return html.escape(v, quote=True)

used = {}
for path in job["files"]:
    text = open(path, encoding="utf-8").read()
    f = Finder(text)
    f.feed(text)
    f.close()
    if not f.found:
        continue
    found = sorted(f.found, key=lambda x: x[1])
    for i in range(1, len(found)):
        if found[i][1] < found[i - 1][3]:
            raise SystemExit("%s: an element with data-effect is inside another one; effects can't be nested" % path)
    css = {}
    for n, (tag, s, e, close, a, selfclose) in reversed(list(enumerate(found))):
        ref = a.pop("data-effect").strip()
        m = re.fullmatch(r"([a-z][a-z0-9-]*)(?:@(\d+))?", ref)
        if not m:
            raise SystemExit("%s: bad data-effect value %r" % (path, ref))
        name = m.group(1)
        ver = int(m.group(2)) if m.group(2) else latest.get(name)
        key = "%s@%s" % (name, ver)
        if ver is None or key not in defs:
            raise SystemExit("%s: unknown effect %r (call list_effects for the approved ones)" % (path, ref))
        d = defs[key]
        try:
            given = json.loads(a.pop("data-effect-params", "") or "{}")
        except ValueError as err:
            raise SystemExit("%s: data-effect-params of %s is not valid JSON (%s)" % (path, key, err))
        if not isinstance(given, dict):
            raise SystemExit("%s: data-effect-params of %s must be a JSON object" % (path, key))
        for k in given:
            if k not in d["params"]:
                raise SystemExit("%s: effect %s has no parameter %r (it has: %s)" % (path, key, k, ", ".join(d["params"]) or "none"))
        p = {}
        for pname, spec in d["params"].items():
            p[pname] = coerce(pname, spec, given.get(pname, spec["default"]), key)
        prefix = "fx-%s-%d" % (name, ver)
        ctx = {"prefix": prefix, "uid": "%s-%d" % (prefix, n), "name": name, "version": ver}
        inner = text[e:close]
        try:
            out = fns[key](inner, dict(a), p, ctx) or {}
        except SystemExit:
            raise
        except Exception as err:
            raise SystemExit("%s: effect %s failed on %r: %s: %s" % (path, key, inner.strip()[:60], type(err).__name__, err))
        for k, v in (out.get("attrs") or {}).items():
            if k in ("class", "style") and a.get(k):
                a[k] = a[k] + ("; " if k == "style" else " ") + v
            else:
                a[k] = v
        start = "<" + tag + "".join(" %s" % k if v == "" and k.startswith("data-") else ' %s="%s"' % (k, esc(v)) for k, v in a.items())
        if selfclose and "inner" not in out:
            text = text[:s] + start + "/>" + text[close:]
        else:
            start += ">"
            new_inner = out.get("inner", inner)
            # a self-closing tag that gets inner content becomes an open/close pair
            text = text[:s] + start + new_inner + ("</%s>" % tag if selfclose else "") + text[close:]
        if out.get("css"):
            css[key] = out["css"]
        used[key] = used.get(key, 0) + 1
    block = "".join('<style data-fx="%s">%s</style>\n' % (k, v) for k, v in sorted(css.items()))
    if block:
        i = text.lower().find("</head>")
        text = text[:i] + block + text[i:] if i >= 0 else block + text
    open(path, "w", encoding="utf-8").write(text)
print(json.dumps(used))
`;

export interface EffectCatalogueEntry {
  name: string;
  version: number;
  description: string;
  params: Record<string, EffectParam>;
}

/** Approved effects, latest version of each name first. */
export async function listEffects(): Promise<EffectCatalogueEntry[]> {
  const rows = await db().select().from(effects).where(eq(effects.status, 'approved')).orderBy(effects.name, desc(effects.version));
  const seen = new Set<string>();
  return rows.filter((r) => !seen.has(r.name) && seen.add(r.name)).map(({ name, version, description, params }) => ({ name, version, description, params }));
}

export function catalogueLine(e: EffectCatalogueEntry): string {
  const ps = Object.entries(e.params)
    .map(([k, v]) => `${k}=${JSON.stringify(v.default)} (${v.type === 'enum' ? (v.options ?? []).join('|') : v.type}${v.min !== undefined ? ` ${v.min}–${v.max}` : ''}: ${v.description})`)
    .join('; ');
  return `${e.name}@${e.version}: ${e.description}${ps ? ` Params: ${ps}.` : ''}`;
}

function usedEffects(files: GeneratorInput[]): Map<string, number | null> {
  const out = new Map<string, number | null>();
  for (const f of files) {
    if (!f.path.endsWith('.html') || (f.encoding ?? 'utf8') !== 'utf8') continue;
    for (const m of f.content.matchAll(USE_RE)) {
      const name = m[1]!;
      if (m[2]) out.set(`${name}@${m[2]}`, Number(m[2]));
      else if (!out.has(name)) out.set(name, null);
    }
  }
  return out;
}

/**
 * Expand every data-effect in the deck's HTML files. Uses approved effects (`extra` lets a preview use a proposed one).
 * Returns the files with the expanded HTML and a one-line report, or the files unchanged when no effect is used.
 */
export async function expandEffects<T extends GeneratorInput>(files: T[], extra?: Effect): Promise<{ files: (T | DeckFile)[]; report: string }> {
  const uses = usedEffects(files);
  if (!uses.size) return { files, report: '' };
  const defs = new Map<string, Effect>();
  const latest: Record<string, number> = {};
  for (const [ref, pinned] of uses) {
    const name = ref.split('@')[0]!;
    const cand =
      extra && extra.name === name && (pinned === null || pinned === extra.version)
        ? extra
        : (
            await db()
              .select()
              .from(effects)
              .where(and(eq(effects.name, name), eq(effects.status, 'approved'), ...(pinned !== null ? [eq(effects.version, pinned)] : [])))
              .orderBy(desc(effects.version))
              .limit(1)
          )[0];
    if (!cand) throw new EffectError(`data-effect="${ref}": no approved effect ${pinned !== null ? `"${name}" version ${pinned}` : `named "${name}"`}. Call list_effects to see the library.`);
    defs.set(`${cand.name}@${cand.version}`, cand);
    if (pinned === null) latest[name] = cand.version;
  }
  const htmlFiles = files.filter((f) => f.path.endsWith('.html') && (f.encoding ?? 'utf8') === 'utf8' && /data-effect\s*=/.test(f.content)).map((f) => f.path);
  const work: GeneratorInput[] = [
    ...files,
    { path: `${FX_DIR}/expand.py`, content: EXPANDER },
    { path: `${FX_DIR}/job.json`, content: JSON.stringify({ latest, files: htmlFiles }) },
    ...[...defs.values()].map((d) => ({
      path: `${FX_DIR}/${d.name}@${d.version}.json`,
      content: JSON.stringify({ name: d.name, version: d.version, params: d.params, code: d.code }),
    })),
  ];
  try {
    const run = await runGenerator(`${FX_DIR}/expand.py`, work);
    const out = withGenerated(files, { ...run, files: run.files.filter((f) => !f.path.startsWith(`${FX_DIR}/`)) });
    let counts: Record<string, number> = {};
    try {
      counts = JSON.parse(run.logs.trim().split('\n').at(-1) ?? '{}') as Record<string, number>;
    } catch {
      /* no counts */
    }
    const parts = Object.entries(counts).map(([k, n]) => `${k} ×${n}`);
    return { files: out as (T | DeckFile)[], report: parts.length ? `effects: ${parts.join(', ')}` : '' };
  } catch (e) {
    if (e instanceof GeneratorError) {
      const msg = e.message.replace(/^generator _fx\/expand\.py failed \(exit \d+\); nothing was written\.\n?/, '').replace(/^Traceback[\s\S]*?\n(?=\S)/, '');
      throw new EffectError(`effects: ${msg.trim()}`);
    }
    throw e;
  }
}

const PREVIEW_PROJECT = 'Effect previews';

async function previewProjectId(): Promise<string> {
  const p = (await listProjects()).find((x) => x.title === PREVIEW_PROJECT);
  return p ? p.id : (await createProject(PREVIEW_PROJECT)).id;
}

function previewDeck(name: string, sample: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="fonts/fonts.css"><style>
.s{background:#0B0D12;color:#fff;font-family:"Space Grotesk",sans-serif}
.stage{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:0 160px}
</style></head><body><main data-deck data-width="1920" data-height="1080" data-fps="30" data-background="#0B0D12">
<section data-slide class="s" data-duration="5"><div class="stage">${sample.replace('data-effect="__EFFECT__"', `data-effect="${name}"`)}</div></section>
</main></body></html>\n`;
}

/**
 * Store a proposed effect as the next version of `name` and render a preview with it (5 s, dark theme, Space Grotesk).
 * `sample` is the markup shown, with data-effect="__EFFECT__" on the element that gets the effect.
 */
export async function proposeEffect(input: { name: string; description: string; params: Record<string, EffectParam>; code: string; sample: string }) {
  if (!NAME_RE.test(input.name)) throw new EffectError('name: lowercase letters, digits and hyphens, 2–40 characters, starting with a letter (e.g. "ice-melt").');
  if (!input.sample.includes('data-effect="__EFFECT__"')) throw new EffectError('sample must contain an element with data-effect="__EFFECT__" (e.g. <h1 data-effect="__EFFECT__">Hello</h1>).');
  if (!/^\s*def expand\(|\ndef expand\(/.test(input.code)) throw new EffectError('code must define def expand(inner, attrs, p, ctx).');
  for (const [k, v] of Object.entries(input.params)) {
    if (!/^[a-z][a-z0-9_]{0,30}$/.test(k)) throw new EffectError(`parameter name "${k}": lowercase letters, digits and _ only.`);
    if (v.type === 'enum' && !(v.options ?? []).includes(String(v.default))) throw new EffectError(`parameter ${k}: default must be one of its options.`);
  }
  const prev = await db().select({ v: effects.version }).from(effects).where(eq(effects.name, input.name)).orderBy(desc(effects.version)).limit(1);
  const version = (prev[0]?.v ?? 0) + 1;
  const draft = { ...input, version, status: 'proposed' as const };
  // expand the preview deck first: a broken effect is refused before anything is stored
  const deck = previewDeck(`${input.name}@${version}`, input.sample);
  const expanded = await expandEffects([{ path: 'deck.html', content: deck, encoding: 'utf8' as const }], {
    ...draft,
    id: 0,
    previewProjectId: null,
    previewVersion: null,
    createdAt: new Date(),
    decidedAt: null,
  });
  const [row] = await db().insert(effects).values(draft).returning();
  const projectId = await previewProjectId();
  return { row: row!, projectId, files: expanded.files as DeckFile[] };
}

/** Render the preview of a proposed effect (files from proposeEffect, fonts already added by the caller). */
export async function renderPreview(row: Effect, projectId: string, files: DeckFile[]) {
  const rep = await renderAndStore({ projectId, entry: 'deck.html', files, note: `preview of ${row.name}@${row.version}` });
  await db().update(effects).set({ previewProjectId: projectId, previewVersion: rep.version.number }).where(eq(effects.id, row.id));
  return rep;
}

/** The user's decision on a proposed effect. */
export async function decideEffect(name: string, version: number, approve: boolean): Promise<Effect> {
  const [row] = await db().select().from(effects).where(and(eq(effects.name, name), eq(effects.version, version))).limit(1);
  if (!row) throw new EffectError(`no effect ${name}@${version}.`);
  if (row.status !== 'proposed') throw new EffectError(`${name}@${version} is already ${row.status}.`);
  const [upd] = await db()
    .update(effects)
    .set({ status: approve ? 'approved' : 'rejected', decidedAt: new Date() })
    .where(eq(effects.id, row.id))
    .returning();
  return upd!;
}
