import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { DeckFile } from './s2v';
import { getObjectOrNull, putObject } from './storage';

/**
 * Phase 9 audio step (see ../html-video CLAUDE.md "Phase 9"). Before every lint and render, the deck's sound requests
 * (data-say, data-take, data-sfx on slides and elements, data-music and data-voice on the deck root) become audio files
 * and audio/manifest.json, which s2v times, mixes and verifies. Every ElevenLabs result is cached in the bucket by a hash
 * of what made it, so re-renders cost no credits and editing one line re-records only its take.
 */

const API = 'https://api.elevenlabs.io';
/**
 * The platform's own sound library (audio-library/, see its LICENSES.md): every sound-effect preset and the music beds
 * as files that need no licence (Kenney's CC0 interface sounds, and sounds synthesised by scripts/audio-library).
 * Used by default; AUDIO_SOUNDS=elevenlabs generates presets and music with ElevenLabs instead. `prompt:` sounds always
 * go to ElevenLabs.
 */
const LIBRARY = () => process.env.AUDIO_LIBRARY_DIR || path.join(process.cwd(), 'audio-library');
const USE_LIBRARY = () => (process.env.AUDIO_SOUNDS || 'library').toLowerCase() !== 'elevenlabs';
const libraryFile = (kind: 'sfx' | 'music', name: string): Buffer | null => {
  const f = path.join(LIBRARY(), kind, `${name}.mp3`);
  return existsSync(f) ? readFileSync(f) : null;
};
const TAKE_MAX_CHARS = 2500;
const MANIFEST = 'audio/manifest.json';

/** Sound-effect presets: one word for the model, generated once for every project. */
export const SFX_PRESETS: Record<string, { prompt: string; seconds: number }> = {
  whoosh: { prompt: 'fast airy whoosh transition, clean, modern UI motion', seconds: 0.8 },
  'swoosh-soft': { prompt: 'soft gentle swoosh, subtle airy transition', seconds: 0.7 },
  pop: { prompt: 'soft bubbly UI pop, short, clean', seconds: 0.5 },
  click: { prompt: 'crisp single UI click', seconds: 0.5 },
  tick: { prompt: 'small light tick, clock-like, short', seconds: 0.5 },
  ding: { prompt: 'bright short notification ding, pleasant bell', seconds: 1 },
  success: { prompt: 'positive success chime, two rising notes, bright', seconds: 1.2 },
  error: { prompt: 'soft negative error buzz, short, not harsh', seconds: 0.8 },
  rise: { prompt: 'short rising riser swell, cinematic, building tension', seconds: 1.5 },
  drop: { prompt: 'soft low impact boom, deep thud, short', seconds: 1 },
  type: { prompt: 'quick keyboard typing, a few keystrokes', seconds: 1 },
  count: { prompt: 'fast digital counter ticking up, short', seconds: 1 },
  snap: { prompt: 'crisp snap, element locking into place', seconds: 0.5 },
  slide: { prompt: 'smooth sliding swipe, panel moving across', seconds: 0.7 },
};

export class AudioError extends Error {}

export interface AudioPrep {
  /** The deck files: any old audio/ files removed, the new ones and the manifest added. */
  files: DeckFile[];
  /** One line for the model and the activity feed; '' when the deck asks for no sound. */
  summary: string;
}

// ------------------------------------------------------------------ reading the deck

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e.toLowerCase()] ?? m);
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    const name = m[1]!.toLowerCase();
    if (name.startsWith('<')) continue;
    out[name] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

interface Requests {
  voice?: string;
  music?: string;
  lines: Array<{ slide: number; text: string; take: boolean }>;
  sfx: string[];
}

/** The same reading as s2v's parse: sections with data-slide in document order, data-sfx on them or inside them. */
export function readRequests(html: string): Requests {
  const req: Requests = { lines: [], sfx: [] };
  const root = /<[a-z][a-z0-9-]*\b(?:[^>"']|"[^"]*"|'[^']*')*?\sdata-deck\b(?:[^>"']|"[^"]*"|'[^']*')*>/i.exec(html);
  if (root) {
    const a = attrs(root[0]);
    if (a['data-voice']?.trim()) req.voice = a['data-voice'].trim();
    const music = norm(a['data-music'] ?? '');
    if (music && music.toLowerCase() !== 'none') req.music = music;
  }
  let slide = -1;
  // quote-aware: a ">" inside an attribute value (a narration line) does not end the tag
  for (const m of html.matchAll(/<([a-z][a-z0-9-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const tag = m[0];
    const a = /\sdata-(slide|say|sfx|take)\b/i.test(tag) ? attrs(tag) : null;
    if (!a) continue;
    if (m[1]!.toLowerCase() === 'section' && 'data-slide' in a) {
      slide++;
      const text = norm(a['data-say'] ?? '');
      if (text) req.lines.push({ slide, text, take: 'data-take' in a });
    }
    if (slide >= 0 && a['data-sfx'] !== undefined) {
      const raw = norm(a['data-sfx']);
      const sound = /^prompt:/i.test(raw) ? `prompt: ${raw.slice(7).trim()}` : raw.toLowerCase().split(' ')[0]!;
      if (sound && !req.sfx.includes(sound)) req.sfx.push(sound);
    }
  }
  return req;
}

// ------------------------------------------------------------------ ElevenLabs

function apiKey(): string {
  const k = process.env.ELEVENLABS_API_KEY;
  if (!k) throw new AudioError('ELEVENLABS_API_KEY is not set on the platform: narration, sound effects and music need it. Remove data-say / data-sfx / data-music to render without sound.');
  return k;
}

async function call(path: string, body: unknown): Promise<Response> {
  const r = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey(), 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180_000),
  });
  return r;
}

async function fail(r: Response, what: string): Promise<never> {
  const t = await r.text().catch(() => '');
  let detail = t.slice(0, 300);
  try {
    const j = JSON.parse(t) as { detail?: { message?: string } | string };
    detail = typeof j.detail === 'string' ? j.detail : j.detail?.message ?? detail;
  } catch {
    /* not JSON */
  }
  throw new AudioError(`ElevenLabs ${what} failed (HTTP ${r.status}): ${detail}`);
}

// ------------------------------------------------------------------ local voice (Kokoro container, tts/)

/** `AUDIO_VOICE_PROVIDER=local` sends narration to the local Kokoro service at `TTS_URL`; anything else uses ElevenLabs. */
const LOCAL = () => process.env.AUDIO_VOICE_PROVIDER === 'local';
const TTS_URL = () => (process.env.TTS_URL || 'http://localhost:8880').replace(/\/$/, '');
let localVoices: string[] | null = null;

async function localVoiceList(): Promise<string[]> {
  if (localVoices) return localVoices;
  const r = await fetch(`${TTS_URL()}/voices`, { signal: AbortSignal.timeout(10_000) }).catch((e: Error) => {
    throw new AudioError(`the local voice service at ${TTS_URL()} is not reachable (${e.message}). Start it: docker compose --profile tts up -d tts`);
  });
  if (!r.ok) throw new AudioError(`the local voice service answered HTTP ${r.status} for /voices`);
  localVoices = ((await r.json()) as { voices: string[] }).voices;
  return localVoices;
}

async function resolveLocalVoice(wanted: string | undefined): Promise<string> {
  const list = await localVoiceList();
  const v = (wanted || process.env.TTS_VOICE || 'af_heart').toLowerCase();
  if (!list.includes(v)) throw new AudioError(`data-voice="${wanted}": no such local voice. Available: ${list.join(', ')}`);
  return v;
}

/** One take from the local service: WAV audio and each line's start/end. Cached by voice and the exact lines. */
async function localTake(voice: string, texts: string[]): Promise<{ audio: Buffer; ext: 'wav'; timing: TakeTiming; cached: boolean; chars: number }> {
  // v2: the voice service reads sentence groups of ~200 characters (steady pacing); older takes are not reused
  const key = `audio-cache/tts-local/${sha({ v: 2, model: 'kokoro-82m', voice, texts })}`;
  const [wav, json] = await Promise.all([getObjectOrNull(`${key}.wav`), getObjectOrNull(`${key}.json`)]);
  if (wav && json) return { audio: wav, ext: 'wav', timing: JSON.parse(json.toString('utf8')) as TakeTiming, cached: true, chars: 0 };
  const r = await fetch(`${TTS_URL()}/tts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ lines: texts, voice }),
    signal: AbortSignal.timeout(600_000),
  }).catch((e: Error) => {
    throw new AudioError(`the local voice service at ${TTS_URL()} is not reachable (${e.message}). Start it: docker compose --profile tts up -d tts`);
  });
  if (!r.ok) throw new AudioError(`local voice failed (HTTP ${r.status}): ${(await r.text().catch(() => '')).slice(0, 300)}`);
  const j = (await r.json()) as { audio_base64: string; lines: Array<{ start: number; end: number }> };
  if (j.lines.length !== texts.length) throw new AudioError('the local voice returned timings for the wrong number of lines');
  const timing: TakeTiming = { lines: j.lines };
  const audio = Buffer.from(j.audio_base64, 'base64');
  await Promise.all([putObject(`${key}.wav`, audio, 'audio/wav'), putObject(`${key}.json`, Buffer.from(JSON.stringify(timing)), 'application/json')]);
  return { audio, ext: 'wav', timing, cached: false, chars: texts.join(' ').length };
}

// ------------------------------------------------------------------ ElevenLabs voice

let voices: Array<{ name: string; voice_id: string }> | null = null;
async function resolveVoice(wanted: string | undefined): Promise<string> {
  if (LOCAL()) return resolveLocalVoice(wanted);
  const fallback = process.env.ELEVENLABS_VOICE_ID || 'EXAVITQu4vr4xnSDxMaL';
  if (!wanted) return fallback;
  if (/^[A-Za-z0-9]{20}$/.test(wanted)) return wanted;
  if (!voices) {
    const r = await fetch(`${API}/v1/voices`, { headers: { 'xi-api-key': apiKey() }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) await fail(r, 'voice list');
    voices = ((await r.json()) as { voices: Array<{ name: string; voice_id: string }> }).voices;
  }
  const w = wanted.toLowerCase();
  const v = voices.find((x) => x.name.toLowerCase() === w) ?? voices.find((x) => x.name.toLowerCase().split(/[\s-]/)[0] === w);
  if (!v) throw new AudioError(`data-voice="${wanted}": no such voice. Available: ${voices.map((x) => x.name.split(' - ')[0]).join(', ')}`);
  return v.voice_id;
}

/** Voices for the list_voices tool: name and short description. */
export async function listVoices(): Promise<string[]> {
  if (LOCAL()) return (await localVoiceList()).map((v) => `${v} (local Kokoro voice; ${v[0] === 'b' ? 'British' : 'American'} ${v[1] === 'f' ? 'female' : 'male'})`);
  await resolveVoice('__list__').catch(() => undefined);
  return (voices ?? []).map((v) => `${v.name} (${v.voice_id})`);
}

const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const MODEL = () => process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2';

interface TakeTiming { lines: Array<{ start: number; end: number }> }

/** One take: the audio and each line's start/end (s) from the per-character timestamps. Cached. */
async function take(voiceId: string, texts: string[], prev: string | undefined, next: string | undefined): Promise<{ audio: Buffer; ext: 'mp3' | 'wav'; timing: TakeTiming; cached: boolean; chars: number }> {
  if (LOCAL()) return localTake(voiceId, texts);
  const text = texts.join(' ');
  const key = `audio-cache/tts/${sha({ v: 1, model: MODEL(), voiceId, text })}`;
  const [mp3, json] = await Promise.all([getObjectOrNull(`${key}.mp3`), getObjectOrNull(`${key}.json`)]);
  if (mp3 && json) return { audio: mp3, ext: 'mp3', timing: JSON.parse(json.toString('utf8')) as TakeTiming, cached: true, chars: 0 };

  const body: Record<string, unknown> = { text, model_id: MODEL(), seed: 7 };
  if (prev) body.previous_text = prev;
  if (next) body.next_text = next;
  const r = await call(`/v1/text-to-speech/${voiceId}/with-timestamps?output_format=mp3_44100_128`, body);
  if (!r.ok) await fail(r, 'text to speech');
  const j = (await r.json()) as { audio_base64: string; alignment: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] } };
  const al = j.alignment;
  if (al.characters.join('') !== text) throw new AudioError('ElevenLabs returned timestamps that do not match the text; cannot time the narration.');
  const timing: TakeTiming = { lines: [] };
  let at = 0;
  for (const t of texts) {
    const first = at, last = at + t.length - 1;
    timing.lines.push({ start: al.character_start_times_seconds[first]!, end: al.character_end_times_seconds[last]! });
    at += t.length + 1; // the joining space
  }
  const audio = Buffer.from(j.audio_base64, 'base64');
  await Promise.all([putObject(`${key}.mp3`, audio, 'audio/mpeg'), putObject(`${key}.json`, Buffer.from(JSON.stringify(timing)), 'application/json')]);
  return { audio, ext: 'mp3', timing, cached: false, chars: text.length };
}

async function soundEffect(sound: string): Promise<{ mp3: Buffer; cached: boolean; library?: true }> {
  const preset = SFX_PRESETS[sound];
  const own = preset && USE_LIBRARY() ? libraryFile('sfx', sound) : null;
  if (own) return { mp3: own, cached: true, library: true };
  const prompt = preset ? preset.prompt : sound.replace(/^prompt:\s*/i, '');
  if (!preset && !/^prompt:/i.test(sound)) {
    throw new AudioError(`data-sfx="${sound}": unknown sound. Use one of ${Object.keys(SFX_PRESETS).join(', ')}, or prompt: <description>.`);
  }
  const body = { text: prompt, duration_seconds: preset?.seconds ?? null, prompt_influence: 0.5, model_id: 'eleven_text_to_sound_v3' };
  const key = `audio-cache/sfx/${sha({ v: 1, ...body })}.mp3`;
  const hit = await getObjectOrNull(key);
  if (hit) return { mp3: hit, cached: true };
  const r = await call('/v1/sound-generation?output_format=mp3_44100_128', body);
  if (!r.ok) await fail(r, `sound effect "${sound}"`);
  const mp3 = Buffer.from(await r.arrayBuffer());
  await putObject(key, mp3, 'audio/mpeg');
  return { mp3, cached: false };
}

/**
 * A music bed for a mood. ElevenLabs' music API first (paid plans); without it, a seamless 30 s loop from the sound
 * model. Cached per mood and source.
 */
async function musicBed(mood: string): Promise<{ mp3: Buffer; cached: boolean; source: 'music' | 'loop' | 'library'; name?: string }> {
  if (USE_LIBRARY()) {
    const dir = path.join(LIBRARY(), 'music');
    const beds = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.mp3')).sort() : [];
    if (beds.length) {
      // a mood that names a bed ("curious pulse", "calm_pulse") gets that bed; otherwise the same mood always gets the same one
      const slug = mood.toLowerCase().trim().replace(/[\s_]+/g, '-');
      const named = beds.find((f) => f.replace(/\.mp3$/, '') === slug) ?? beds.find((f) => slug.includes(f.replace(/\.mp3$/, '')));
      const pick = named ?? beds[parseInt(sha(mood).slice(0, 8), 16) % beds.length]!;
      return { mp3: readFileSync(path.join(dir, pick)), cached: true, source: 'library', name: pick.replace(/\.mp3$/, '') };
    }
  }
  for (const source of ['music', 'loop'] as const) {
    const key = `audio-cache/music/${sha({ v: 1, source, mood })}.mp3`;
    const hit = await getObjectOrNull(key);
    if (hit) return { mp3: hit, cached: true, source };
  }
  const r = await call('/v1/music?output_format=mp3_44100_128', {
    prompt: `${mood}. Instrumental background music for a narrated explainer video, steady, unobtrusive, no vocals.`,
    music_length_ms: 60_000,
    force_instrumental: true,
  });
  if (r.ok) {
    const mp3 = Buffer.from(await r.arrayBuffer());
    await putObject(`audio-cache/music/${sha({ v: 1, source: 'music', mood })}.mp3`, mp3, 'audio/mpeg');
    return { mp3, cached: false, source: 'music' };
  }
  if (![401, 402, 403, 404].includes(r.status)) await fail(r, 'music');
  const r2 = await call('/v1/sound-generation?output_format=mp3_44100_128', {
    text: `${mood} instrumental background music loop, soft, steady, no vocals, seamless loop`,
    duration_seconds: 30,
    loop: true,
    prompt_influence: 0.4,
    model_id: 'eleven_text_to_sound_v3',
  });
  if (!r2.ok) await fail(r2, 'music bed');
  const mp3 = Buffer.from(await r2.arrayBuffer());
  await putObject(`audio-cache/music/${sha({ v: 1, source: 'loop', mood })}.mp3`, mp3, 'audio/mpeg');
  return { mp3, cached: false, source: 'loop' };
}

// ------------------------------------------------------------------ the step

const b64 = (b: Buffer): DeckFile => ({ path: '', content: b.toString('base64'), encoding: 'base64' });
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/**
 * Prepare the sound for the deck at `entry` among `files`. A deck without sound requests comes back unchanged (old
 * audio/ files removed). Throws AudioError with a message for the model on a bad request or an ElevenLabs failure.
 */
export async function prepareAudio(entry: string, files: DeckFile[]): Promise<AudioPrep> {
  const deck = files.find((f) => f.path === entry);
  const kept = files.filter((f) => !f.path.startsWith('audio/'));
  if (!deck || deck.encoding === 'base64') return { files: kept, summary: '' };
  const req = readRequests(deck.content);
  if (!req.lines.length && !req.sfx.length && !req.music) return { files: kept, summary: '' };

  const out: DeckFile[] = [];
  const manifest: { version: 1; takes: unknown[]; sfx: Record<string, string>; music: string | null } = { version: 1, takes: [], sfx: {}, music: null };
  let newChars = 0, newTakes = 0, narration = 0;

  // Takes: a run of narration from one data-take (or the start) to the next, at most TAKE_MAX_CHARS.
  const takes: Array<typeof req.lines> = [];
  for (const l of req.lines) {
    const cur = takes.at(-1);
    const size = cur ? cur.reduce((n, x) => n + x.text.length + 1, 0) : 0;
    if (!cur || l.take || size + l.text.length > TAKE_MAX_CHARS) takes.push([l]);
    else cur.push(l);
  }
  if (takes.length) {
    const voiceId = await resolveVoice(req.voice);
    for (const [k, t] of takes.entries()) {
      const texts = t.map((l) => l.text);
      const r = await take(voiceId, texts, takes[k - 1]?.map((l) => l.text).join(' '), takes[k + 1]?.map((l) => l.text).join(' '));
      const file = `audio/take-${k + 1}-${sha(texts).slice(0, 8)}.${r.ext}`;
      out.push({ ...b64(r.audio), path: file });
      manifest.takes.push({ file, lines: t.map((l, j) => ({ slide: l.slide, text: l.text, start: r.timing.lines[j]!.start, end: r.timing.lines[j]!.end })) });
      narration += r.timing.lines.at(-1)!.end - r.timing.lines[0]!.start;
      if (!r.cached) { newTakes++; newChars += r.chars; }
    }
  }
  let newSfx = 0, librarySfx = 0;
  for (const sound of req.sfx) {
    const r = await soundEffect(sound);
    if (r.library) librarySfx++;
    const file = `audio/sfx-${sound.startsWith('prompt:') ? sha(sound).slice(0, 8) : sound}.mp3`;
    out.push({ ...b64(r.mp3), path: file });
    manifest.sfx[sound] = file;
    if (!r.cached) newSfx++;
  }
  let musicNote = '';
  if (req.music) {
    const r = await musicBed(req.music);
    const file = `audio/music-${sha(req.music).slice(0, 8)}.mp3`;
    out.push({ ...b64(r.mp3), path: file });
    manifest.music = file;
    musicNote = `, music "${req.music}"${r.source === 'library' ? ` (library bed "${r.name}")` : r.source === 'loop' ? ' (looped bed: the account has no music API)' : ''}`;
  }
  out.push({ path: MANIFEST, content: `${JSON.stringify(manifest, null, 1)}\n`, encoding: 'utf8' });

  const parts = [
    req.lines.length ? `${req.lines.length} narrated keyframes in ${takes.length} take${takes.length === 1 ? '' : 's'}, ${mmss(narration)} of speech` : '',
    req.sfx.length ? `${req.sfx.length} sound${req.sfx.length === 1 ? '' : 's'} (${req.sfx.join(', ')})` : '',
  ].filter(Boolean);
  const voiceSrc = LOCAL() ? 'local voice (Kokoro)' : 'ElevenLabs';
  const fresh = newTakes || newSfx
    ? `; new: ${newTakes} take(s), ${newChars} characters from ${voiceSrc}${newSfx ? `, ${newSfx} sound(s) from ElevenLabs` : ''}`
    : `; all from cache (voice: ${voiceSrc})`;
  const lib = librarySfx ? `; sound effects${librarySfx < req.sfx.length ? ` (${librarySfx} of ${req.sfx.length})` : ''} from the platform's royalty-free library` : '';
  return { files: [...kept, ...out], summary: `audio: ${parts.join(', ')}${musicNote}${fresh}${lib}` };
}
