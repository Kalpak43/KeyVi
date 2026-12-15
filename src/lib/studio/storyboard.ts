import { z } from 'zod';
import type { LlmTool } from './llm/types';
import type { RequestOptions, Storyboard } from './types';

/**
 * The planner's storyboard: validated from its one tool call, stored on its assistant message, shown to the user as a
 * card, and handed to the builder as text once approved.
 */
const beat = z.object({
  picture: z.string().trim().min(1).max(400),
  motion: z.string().trim().min(1).max(400),
  say: z.string().trim().max(300).optional(),
  words: z.string().trim().max(120).optional(),
  sfx: z.string().trim().max(40).optional(),
});
export const storyboardSchema = z.object({
  title: z.string().trim().min(1).max(120),
  idea: z.string().trim().min(1).max(600),
  look: z.string().trim().min(1).max(400),
  format: z.string().trim().min(1).max(60),
  seconds: z.number().min(3).max(1200),
  narration: z.boolean(),
  music: z
    .string()
    .trim()
    .max(40)
    .nullable()
    .transform((v) => (!v || /^(none|off|no)$/i.test(v) ? null : v)),
  sfx: z.boolean(),
  scenes: z
    .array(z.object({ name: z.string().trim().min(1).max(80), beats: z.array(beat).min(1).max(40) }))
    .min(1)
    .max(20),
});

export const SUBMIT_STORYBOARD: LlmTool = {
  name: 'submit_storyboard',
  description:
    'Submit the whole storyboard (once per answer). The user sees it as a card and approves it or asks for changes; the builder then makes the video from it exactly.',
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'A short title for the video.' },
      idea: { type: 'string', description: 'The ONE visual idea that carries the film (a world, a metaphor, one evolving diagram), in one or two sentences.' },
      look: { type: 'string', description: 'The look in words: background, colours, type, feel. The look the user asked for, if any; otherwise one that suits the topic.' },
      format: { type: 'string', description: 'e.g. "Short 1080x1920", "Long 1920x1080", "Square 1080x1080".' },
      seconds: { type: 'number', description: 'Estimated length in seconds (with narration: spoken words / 150 * 60).' },
      narration: { type: 'boolean' },
      music: { type: 'string', description: '"curious", "calm" or "none".' },
      sfx: { type: 'boolean', description: 'Sound effects on the beats that land.' },
      scenes: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            beats: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  picture: { type: 'string', description: 'What is on screen: the things (as pictograms, shapes, numbers) and where.' },
                  motion: { type: 'string', description: 'The change the viewer sees on this beat: what moves, grows, splits, travels, comes out of what, or the camera move.' },
                  say: { type: 'string', description: 'The narration line for this beat (narration on): 3-14 words, one idea.' },
                  words: { type: 'string', description: 'On-screen words, if any: a name or a number (0-3 words).' },
                  sfx: { type: 'string', description: 'A sound effect name if something lands (pop, whoosh, click, ding, success, error, rise, drop, snap, swoosh-soft).' },
                },
                required: ['picture', 'motion'],
              },
            },
          },
          required: ['name', 'beats'],
        },
      },
    },
    required: ['title', 'idea', 'look', 'format', 'seconds', 'narration', 'music', 'sfx', 'scenes'],
  },
};

export function parseStoryboard(input: unknown): { ok: true; storyboard: Storyboard } | { ok: false; error: string } {
  const r = storyboardSchema.safeParse(input);
  if (r.success) return { ok: true, storyboard: r.data };
  return { ok: false, error: r.error.issues.slice(0, 8).map((i) => `${i.path.join('.') || 'storyboard'}: ${i.message}`).join('; ') };
}

/** The storyboard as text, for the builder and for the planner's next revision. */
export function storyboardText(sb: Storyboard): string {
  const lines = [
    `Title: ${sb.title}`,
    `Idea: ${sb.idea}`,
    `Look: ${sb.look}`,
    `Format: ${sb.format}, about ${Math.round(sb.seconds)} s`,
    `Audio: narration ${sb.narration ? 'on' : 'off'}, music ${sb.music ?? 'off'}, sound effects ${sb.sfx ? 'on' : 'off'}`,
  ];
  let n = 0;
  for (const [i, s] of sb.scenes.entries()) {
    lines.push('', `Scene ${i + 1}: ${s.name}`);
    for (const b of s.beats) {
      n++;
      const parts = [`Picture: ${b.picture}`, `Motion: ${b.motion}`];
      if (b.say) parts.push(`Say: "${b.say}"`);
      if (b.words) parts.push(`On screen: ${b.words}`);
      if (b.sfx) parts.push(`SFX: ${b.sfx}`);
      lines.push(`  ${n}. ${parts.join(' | ')}`);
    }
  }
  return lines.join('\n');
}

/** One line for the model about the request's audio toggles. */
export function audioLine(o: RequestOptions): string {
  const voice = o.narration
    ? 'Narration ON: every narrated keyframe has its spoken line in data-say (data-take on the first keyframe of each scene; no data-duration on narrated keyframes).'
    : 'Narration OFF: no voice at all: no data-say anywhere; every slide has its own data-duration.';
  const sound = o.sound
    ? 'Music and sound effects ON: one data-music="<mood>" on <main data-deck> and data-sfx="<name> [delay]" where something lands.'
    : 'Music and sound effects OFF: no data-music and no data-sfx anywhere.';
  return `${voice} ${sound}`;
}

/** The user's toggles win over what the planner (or director) wrote. */
export function applyOptions(sb: Storyboard, o: RequestOptions): Storyboard {
  return {
    ...sb,
    narration: o.narration,
    music: o.sound ? sb.music : null,
    sfx: o.sound ? sb.sfx : false,
    scenes: sb.scenes.map((sc) => ({
      ...sc,
      beats: sc.beats.map((b) => ({ ...b, say: o.narration ? b.say : undefined, sfx: o.sound ? b.sfx : undefined })),
    })),
  };
}
