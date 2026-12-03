import type { Diagnostic } from '@/db/schema';

/**
 * Diagnostics as models read them. Errors are listed in full (they stop a render); warnings are grouped by code, one
 * line per code with a count, the slides and the first message, because one cause often warns once per element
 * (148 `morph-ancestor-paint` lines from one wrapper). `code` lists a single code in full, for drilling in.
 *
 * s2v's own `report` text repeats every diagnostic, so tool results never append it.
 */

const MAX_ERRORS = 25;
const MAX_ONE_CODE = 60;
const MESSAGE_CHARS = 240;

const line = (d: Diagnostic) => `- ${d.level} [${d.code}]${d.slide ? ` slide ${d.slide}` : ''}: ${d.message}`;
const clip = (s: string) => (s.length > MESSAGE_CHARS ? `${s.slice(0, MESSAGE_CHARS - 1)}…` : s);

/** 1, 2, 3, 5, 7, 8 → "1–3, 5, 7–8" */
export function slideRanges(slides: number[]): string {
  const s = [...new Set(slides)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < s.length; ) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(j > i ? `${s[i]}–${s[j]}` : `${s[i]}`);
    i = j + 1;
  }
  return out.join(', ');
}

export function summariseDiagnostics(ds: Diagnostic[], opts: { code?: string; lintTool?: string } = {}): string {
  if (opts.code) {
    const m = ds.filter((d) => d.code === opts.code);
    if (!m.length) return `(no diagnostics with code "${opts.code}")`;
    const out = m.slice(0, MAX_ONE_CODE).map(line);
    if (m.length > MAX_ONE_CODE) out.push(`… and ${m.length - MAX_ONE_CODE} more`);
    return out.join('\n');
  }
  if (!ds.length) return '(none)';
  const out: string[] = [];
  const errors = ds.filter((d) => d.level === 'error');
  out.push(...errors.slice(0, MAX_ERRORS).map(line));
  if (errors.length > MAX_ERRORS) out.push(`… and ${errors.length - MAX_ERRORS} more errors`);

  const groups = new Map<string, Diagnostic[]>();
  for (const d of ds) {
    if (d.level !== 'warning') continue;
    const g = groups.get(d.code);
    if (g) g.push(d);
    else groups.set(d.code, [d]);
  }
  let grouped = false;
  for (const [code, g] of [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
    if (g.length === 1) {
      out.push(clip(line(g[0])));
      continue;
    }
    grouped = true;
    const slides = g.map((d) => d.slide).filter((n): n is number => typeof n === 'number' && n > 0);
    const where = slides.length ? ` (slide${new Set(slides).size === 1 ? '' : 's'} ${slideRanges(slides)})` : '';
    const distinct = new Set(g.map((d) => d.message)).size;
    out.push(`- warning [${code}] ×${g.length}${where}: ${clip(g[0].message)}${distinct > 1 ? ` (+${distinct - 1} similar)` : ''}`);
  }
  if (grouped) out.push(`(warnings grouped by code; call ${opts.lintTool ?? 'lint'} with code="<code>" to list one code in full)`);
  return out.join('\n');
}
