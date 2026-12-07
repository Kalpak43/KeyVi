import path from 'node:path';
import { z } from 'zod';
import type { DeckFile } from './s2v';
import { getObjectOrNull, putObject } from './storage';

/**
 * Server-side Google Fonts. The model names families; we download the TTFs from Google (once),
 * cache them in the bucket under fonts/google/<family-slug>/<weight>[i].ttf, and add them to the
 * deck as fonts/<FamilySlug>-<weight>[i].ttf plus a generated fonts/fonts.css.
 */

export const FONTS_CSS_PATH = 'fonts/fonts.css';
const DEFAULT_WEIGHTS = [400, 700];
const MAX_FACES = 24;

export const fontSpecSchema = z.object({
  family: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9 \-]{0,59}$/, 'a Google Fonts family name such as "Montserrat" or "Open Sans"')
    .describe('Exact Google Fonts family name, e.g. "Montserrat", "Open Sans".'),
  weights: z
    .array(z.number().int().min(1).max(1000))
    .min(1)
    .max(12)
    .optional()
    .describe('Weights to include, e.g. [200, 800]. Default [400, 700].'),
  italic: z.boolean().optional().describe('true: also include the italic face of every weight (default false).'),
});

export const fontsSchema = z
  .array(fontSpecSchema)
  .max(8)
  .optional()
  .describe(
    'Google Fonts to embed, downloaded by the server (never send font files). Each one is added as fonts/<Family>-<weight>[i].ttf with a generated fonts/fonts.css (one @font-face per file); link that stylesheet from the deck (<link rel="stylesheet" href="fonts/fonts.css">, "../fonts/fonts.css" from subdecks/) and use font-family: "<Family>", sans-serif. A file you send at the same path wins over the generated one. An unknown family or weight is an error. Example: [{"family":"Montserrat","weights":[200,800]}].',
  );

export type FontSpec = z.infer<typeof fontSpecSchema>;

/** Fonts from several sources as one list: one entry per family, weights and italics combined. */
export function mergeFonts(...lists: (FontSpec[] | undefined)[]): FontSpec[] | undefined {
  const out = new Map<string, FontSpec>();
  for (const f of lists.flat()) {
    if (!f) continue;
    const key = f.family.trim().toLowerCase();
    const hit = out.get(key);
    if (!hit) out.set(key, { ...f, weights: f.weights ? [...f.weights] : undefined });
    else {
      hit.weights = [...new Set([...(hit.weights ?? [400, 700]), ...(f.weights ?? [400, 700])])].sort((a, b) => a - b);
      hit.italic = hit.italic || f.italic;
    }
  }
  return out.size ? [...out.values()] : undefined;
}

export class FontError extends Error {}

interface Face {
  family: string;
  weight: number;
  italic: boolean;
  /** file name inside fonts/, e.g. Montserrat-800.ttf */
  file: string;
  /** bucket key of the cached TTF */
  cacheKey: string;
}

const slug = (family: string) => family.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const fileSlug = (family: string) => family.replace(/[^A-Za-z0-9]+/g, '');

function facesOf(specs: FontSpec[]): Face[] {
  const out = new Map<string, Face>();
  for (const s of specs) {
    const family = s.family.trim().replace(/\s+/g, ' ');
    const weights = [...new Set(s.weights ?? DEFAULT_WEIGHTS)].sort((a, b) => a - b);
    for (const italic of s.italic ? [false, true] : [false]) {
      for (const weight of weights) {
        const tag = `${weight}${italic ? 'i' : ''}`;
        const face: Face = {
          family,
          weight,
          italic,
          file: `${fileSlug(family)}-${tag}.ttf`,
          cacheKey: `fonts/google/${slug(family)}/${tag}.ttf`,
        };
        out.set(`${slug(family)}/${tag}`, face);
      }
    }
  }
  return [...out.values()];
}

async function fetchText(url: string): Promise<{ status: number; body: string }> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    throw new FontError(`Could not reach Google Fonts (${e instanceof Error ? e.message : String(e)}).`);
  }
  return { status: res.status, body: await res.text() };
}

const cssUrl = (family: string, tuples?: string) =>
  `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, '+')}${tuples ?? ''}`;

/** Download the TTFs of one family's missing faces; returns bytes per face. */
async function downloadFamily(family: string, missing: Face[]): Promise<Map<Face, Buffer>> {
  const hasItalic = missing.some((f) => f.italic);
  const tuples = [...missing]
    .sort((a, b) => Number(a.italic) - Number(b.italic) || a.weight - b.weight)
    .map((f) => (hasItalic ? `${f.italic ? 1 : 0},${f.weight}` : String(f.weight)))
    .join(';');
  const url = cssUrl(family, `:${hasItalic ? 'ital,wght' : 'wght'}@${tuples}`);
  const { status, body } = await fetchText(url);
  const list = missing.map((f) => `${f.weight}${f.italic ? ' italic' : ''}`).join(', ');
  if (status !== 200) {
    // Google answers 400 for both an unknown family and a weight the family does not have.
    const probe = await fetchText(cssUrl(family));
    if (probe.status !== 200) {
      throw new FontError(`Google Fonts has no family "${family}". Use the exact name from fonts.google.com.`);
    }
    throw new FontError(`Google Fonts family "${family}" does not offer ${missing.some((f) => f.italic) ? 'these weights/styles' : 'these weights'}: ${list}.`);
  }
  const found = new Map<string, string>(); // "weight/italic" -> ttf url
  for (const block of body.match(/@font-face\s*\{[^}]*\}/g) ?? []) {
    const weight = /font-weight:\s*(\d+)/.exec(block)?.[1];
    const italic = /font-style:\s*italic/.test(block);
    const src = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.ttf)\)/.exec(block)?.[1];
    if (weight && src) found.set(`${weight}/${italic}`, src);
  }
  const out = new Map<Face, Buffer>();
  const notOffered: string[] = [];
  for (const f of missing) {
    const src = found.get(`${f.weight}/${f.italic}`);
    if (!src) {
      notOffered.push(`${f.weight}${f.italic ? ' italic' : ''}`);
      continue;
    }
    let res: Response;
    try {
      res = await fetch(src, { signal: AbortSignal.timeout(30_000) });
    } catch (e) {
      throw new FontError(`Could not download ${family} ${f.weight} from Google Fonts (${e instanceof Error ? e.message : String(e)}).`);
    }
    if (!res.ok) throw new FontError(`Downloading ${family} ${f.weight} from Google Fonts failed: HTTP ${res.status}.`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length < 1000) throw new FontError(`Downloading ${family} ${f.weight} from Google Fonts returned a bad file (${bytes.length} bytes).`);
    out.set(f, bytes);
  }
  if (notOffered.length) {
    throw new FontError(`Google Fonts family "${family}" does not offer: ${notOffered.join(', ')}.`);
  }
  return out;
}

export interface FontsResult {
  files: DeckFile[];
  /** how many TTFs came from the bucket cache / were downloaded now */
  cached: number;
  downloaded: number;
}

/**
 * The files to add to the deck for the requested fonts. Paths the model sent itself are left
 * alone (the model's file wins): its font files are neither fetched nor added, and a
 * fonts/fonts.css of its own replaces the generated one.
 */
export async function googleFontFiles(specs: FontSpec[], sentPaths: Set<string>): Promise<FontsResult> {
  const faces = facesOf(specs);
  if (faces.length > MAX_FACES) throw new FontError(`Too many font files (${faces.length}); at most ${MAX_FACES}. Ask for fewer weights.`);
  const need = faces.filter((f) => !sentPaths.has(`fonts/${f.file}`));

  // cache lookups
  const bytes = new Map<Face, Buffer>();
  await Promise.all(
    need.map(async (f) => {
      const hit = await getObjectOrNull(f.cacheKey);
      if (hit) bytes.set(f, hit);
    }),
  );
  const cached = bytes.size;

  // downloads, one Google request per family
  const byFamily = new Map<string, Face[]>();
  for (const f of need) if (!bytes.has(f)) byFamily.set(f.family, [...(byFamily.get(f.family) ?? []), f]);
  let downloaded = 0;
  for (const [family, missing] of byFamily) {
    const got = await downloadFamily(family, missing);
    for (const [f, b] of got) {
      await putObject(f.cacheKey, b, 'font/ttf');
      bytes.set(f, b);
      downloaded++;
    }
  }

  const files: DeckFile[] = need.map((f) => ({
    path: `fonts/${f.file}`,
    content: bytes.get(f)!.toString('base64'),
    encoding: 'base64',
  }));
  if (!sentPaths.has(FONTS_CSS_PATH)) {
    files.push({ path: FONTS_CSS_PATH, content: fontsCss(faces), encoding: 'utf8' });
  }
  return { files, cached, downloaded };
}

export function fontsCss(faces: { family: string; weight: number; italic: boolean; file: string }[]): string {
  const rules = faces.map(
    (f) =>
      `@font-face {\n  font-family: "${f.family}";\n  font-style: ${f.italic ? 'italic' : 'normal'};\n  font-weight: ${f.weight};\n  src: url("${path.posix.basename(f.file)}") format("truetype");\n}`,
  );
  return `/* generated by KeyVi from Google Fonts */\n${rules.join('\n')}\n`;
}

/** Merge generated font files into the model's files; the model's own files win. */
export async function addGoogleFonts(
  files: DeckFile[],
  specs: FontSpec[] | undefined,
): Promise<{ files: DeckFile[]; note?: string }> {
  if (!specs?.length) return { files };
  const r = await googleFontFiles(specs, new Set(files.map((f) => f.path)));
  const note = `fonts: ${r.files.filter((f) => f.path.endsWith('.ttf')).length} added (${r.cached} from cache, ${r.downloaded} downloaded)`;
  console.log(`[fonts] ${note}`);
  return { files: [...files, ...r.files], note };
}
