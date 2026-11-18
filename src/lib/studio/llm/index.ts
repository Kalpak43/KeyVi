import { env } from '../../env';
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

export function configuredProvider(): { id: ProviderId; model: string } | null {
  const want = env.llmProvider as ProviderId | '';
  const id = want && REGISTRY[want] ? want : ORDER.find((p) => REGISTRY[p].key());
  if (!id || !REGISTRY[id].key()) return null;
  return { id, model: env.llmModel || REGISTRY[id].defaultModel };
}

export function getProvider(): LlmProvider | null {
  const c = configuredProvider();
  if (!c) return null;
  return REGISTRY[c.id].make(REGISTRY[c.id].key(), c.model);
}
