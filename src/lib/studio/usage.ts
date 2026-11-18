import type { StoredUsage } from '@/db/schema';
import type { LlmUsage } from './llm/types';

/** USD per million tokens, from the environment; null when LLM_PRICE_INPUT / LLM_PRICE_OUTPUT are not set. */
function prices(): { input: number; cached: number; output: number } | null {
  const num = (v: string | undefined) => (v && Number.isFinite(Number(v)) ? Number(v) : null);
  const input = num(process.env.LLM_PRICE_INPUT);
  const output = num(process.env.LLM_PRICE_OUTPUT);
  if (input === null || output === null) return null;
  return { input, output, cached: num(process.env.LLM_PRICE_CACHED) ?? input };
}

export function emptyUsage(provider: string, model: string): StoredUsage {
  return { provider, model, calls: 0, input: 0, cached: 0, output: 0, thoughts: 0, costUsd: null, turns: [] };
}

/** Adds one model call to the run's totals and recomputes the cost. */
export function addUsage(total: StoredUsage, u: LlmUsage): void {
  total.calls++;
  total.input += u.input;
  total.cached += u.cached;
  total.output += u.output;
  total.thoughts += u.thoughts;
  total.turns.push({ ...u });
  const p = prices();
  total.costUsd = p
    ? Math.round((((total.input - total.cached) * p.input + total.cached * p.cached + (total.output + total.thoughts) * p.output) / 1e6) * 1e6) / 1e6
    : null;
}
