import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * The essence of motion graphics (docs/video-pipeline/motion-essence.md): what makes a video a video and not a
 * presentation, for the models that write decks. Shared by the Studio agent's system prompt and the MCP platform note
 * so both get the same idea; the s2v mechanics follow it in each. Read fresh whenever the file changes, so editing the
 * guide changes the agent without a restart.
 */
const FILE = path.join(process.cwd(), 'docs', 'video-pipeline', 'motion-essence.md');
/** Where a prompt template takes the guide; replaced by videoCraft() when the prompt is built. */
export const CRAFT_MARK = '@@VIDEO_CRAFT@@';

let cache: { mtimeMs: number; text: string } | null = null;

export function videoCraft(): string {
  try {
    const mtimeMs = statSync(FILE).mtimeMs;
    if (cache?.mtimeMs !== mtimeMs) {
      // markdown headings become plain upper-case section titles, like the rest of the prompt
      const text = readFileSync(FILE, 'utf8')
        .replace(/^# (.+)$/m, (_, t: string) => t.toUpperCase())
        .replace(/^## (.+)$/gm, (_, t: string) => t.toUpperCase())
        .trim();
      cache = { mtimeMs, text };
    }
    return cache.text;
  } catch {
    return cache?.text ?? FALLBACK;
  }
}

const FALLBACK = `THE ESSENCE OF MOTION GRAPHICS
A motion graphic is an idea acted out by things on screen: the narrator says it, the picture does it. Show the verb of every line (splits, multiplies, travels, fails, grows) as a physical change; draw things as what they are instead of labelling boxes; keep on-screen text to a few words and never repeat the narration; make something move, grow, split, draw on or travel on every beat; keep one world that changes shape; push in and pull back with the camera; one big focal point at a time.`;
