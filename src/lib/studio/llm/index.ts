import { env } from '../../env';
import type { Tier } from '../types';
import { anthropicProvider } from './anthropic';
import { fakeProvider } from './fake';
import { geminiProvider } from './gemini';
import { openaiProvider } from './openai';
import type { LlmProvider, ProviderId } from './types';

export type { LlmProvider, ProviderId } from './types';

/** Adding a provider = one adapter file + one line here. */
const REGISTRY: Record<ProviderId, { key: () => string; defaultModel: string; make: (key: string, model: string) => LlmProvider }> = {
  gemini: { key: () => env.geminiApiKey, defaultModel: 'gemini-3.8-flash', make: geminiProvider },
  anthropic: { key: () => env.anthropicApiKey, defaultModel: 'claude-fable-5-2', make: anthropicProvider },
  // dev only: LLM_PROVIDER=fake (never auto-selected, see fake.ts)
  fake: { key: () => (env.llmProvider === 'fake' ? 'fake' : ''), defaultModel: 'fake-scripted', make: fakeProvider },
  openai: { key: () => env.openaiApiKey, defaultModel: 'gpt-6-astra', make: openaiProvider },
};
const ORDER: ProviderId[] = ['gemini', 'anthropic', 'openai'];

/**
 * The model of each tier, per provider. Steer is the provider's default (or LLM_MODEL); Cruise and Autopilot come from
 * LLM_MODEL_CRUISE / LLM_MODEL_AUTOPILOT, else this table, else Steer's model. Gemini (2026-12): Hydrogen is Google's
 * suggested step up from 3.8 Flash (2x its price), Carbon its most capable reasoning model (about 5x).
 */
const TIER_MODELS: Partial<Record<ProviderId, Partial<Record<Tier, string>>>> = {
  gemini: { cruise: 'gemini-4-hydrogen', autopilot: 'gemini-4-carbon' },
};

export function configuredProvider(): { id: ProviderId; model: string } | null {
  if (!env.studioAgent) return null;
  const want = env.llmProvider as ProviderId | '';
  const id = want && REGISTRY[want] ? want : ORDER.find((p) => REGISTRY[p].key());
  if (!id || !REGISTRY[id].key()) return null;
  return { id, model: env.llmModel || REGISTRY[id].defaultModel };
}

/** The model a tier runs on with the configured provider (Steer: the configured model). */
export function modelForTier(id: ProviderId, steer: string, tier: Tier = 'steer'): string {
  if (tier === 'steer') return steer;
  const fromEnv = tier === 'cruise' ? process.env.LLM_MODEL_CRUISE?.trim() : process.env.LLM_MODEL_AUTOPILOT?.trim();
  return fromEnv || TIER_MODELS[id]?.[tier] || steer;
}

export function getProvider(tier: Tier = 'steer'): LlmProvider | null {
  const c = configuredProvider();
  if (!c) return null;
  return REGISTRY[c.id].make(REGISTRY[c.id].key(), modelForTier(c.id, c.model, tier));
}
