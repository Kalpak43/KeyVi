import { z } from 'zod';
import { getProject } from '../projects';

export const json = (body: unknown, status = 200) => Response.json(body, { status });
export const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function requireProject(id: string) {
  return getProject(id);
}

export const intParam = (s: string) => z.coerce.number().int().safeParse(s);

export function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** First ~60 chars of the prompt, cut at a word. */
export function titleFromPrompt(prompt: string): string {
  const t = prompt.replace(/\s+/g, ' ').trim();
  if (t.length <= 60) return t || 'Untitled video';
  const cut = t.slice(0, 60);
  const sp = cut.lastIndexOf(' ');
  return (sp > 30 ? cut.slice(0, sp) : cut).replace(/[\s.,;:-]+$/, '') + '…';
}
