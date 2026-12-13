import type { StoredUsage } from '@/db/schema';
import type { LlmUsage } from './llm/types';

type Prices = { input: number; cached: number; output: number };

/**
 * USD per million tokens of models other than the configured one (the Cruise and Autopilot tiers). Standard tier, from
 * a vendor price list dated 2026-12-01 (not Google's page); LLM_PRICE_<MODEL> ("input,cached,output", the model id in
 * capitals with - and . as _) overrides an entry.
 */
const PRICE_TABLE: Record<string, Prices> = {
  'gemini-3.8-flash': { input: 0.75, cached: 0.075, output: 3.75 },
  'gemini-4-hydrogen': { input: 1.5, cached: 0.075, output: 7.5 },
  'gemini-4-neon': { input: 3, cached: 0.15, output: 15 },
  'gemini-4-carbon': { input: 4, cached: 0.2, output: 20 },
  'gemini-4-argon': { input: 4, cached: 0.2, output: 20 },
};

const num = (v: string | undefined) => (v && Number.isFinite(Number(v)) ? Number(v) : null);

/** Prices of a model: LLM_PRICE_<MODEL>, else LLM_PRICE_* for the configured (Steer) model, else the table; null when unknown. */
function prices(model: string): Prices | null {
  const own = process.env[`LLM_PRICE_${model.toUpperCase().replace(/[-.]/g, '_')}`];
  if (own) {
    const [input, cached, output] = own.split(',').map((x) => num(x.trim()));
    if (input !== null && cached !== null && output !== null) return { input, cached, output };
  }
  const steer = process.env.LLM_MODEL?.trim() || 'gemini-3.8-flash';
  if (model === steer) {
    const input = num(process.env.LLM_PRICE_INPUT);
    const output = num(process.env.LLM_PRICE_OUTPUT);
    if (input !== null && output !== null) return { input, output, cached: num(process.env.LLM_PRICE_CACHED) ?? input };
  }
  return PRICE_TABLE[model] ?? null;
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
  const p = prices(total.model);
  total.costUsd = p
    ? Math.round((((total.input - total.cached) * p.input + total.cached * p.cached + (total.output + total.thoughts) * p.output) / 1e6) * 1e6) / 1e6
    : null;
}
