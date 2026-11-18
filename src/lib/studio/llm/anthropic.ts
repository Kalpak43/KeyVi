import Anthropic from '@anthropic-ai/sdk';
import type { LlmMessage, LlmProvider, LlmStop, LlmTurnRequest, LlmTurnResult } from './types';

type Block = Anthropic.ContentBlockParam;

export function anthropicProvider(apiKey: string, model: string): LlmProvider {
  const client = new Anthropic({ apiKey });

  function toMessages(messages: LlmMessage[]): Anthropic.MessageParam[] {
    const out: Anthropic.MessageParam[] = messages.map((m) => {
      const blocks: Block[] = [];
      for (const p of m.content) {
        if (p.type === 'text') {
          // assistant turns replay the exact blocks the API returned (thinking blocks included)
          const raw = p.providerData as Block | undefined;
          if (m.role === 'assistant' && raw) blocks.push(raw);
          else if (p.text) blocks.push({ type: 'text', text: p.text });
        } else if (p.type === 'image') {
          blocks.push({ type: 'image', source: { type: 'base64', media_type: p.mediaType as 'image/png', data: p.data } });
        } else if (p.type === 'tool_call') {
          const raw = p.providerData as Block | undefined;
          blocks.push(raw ?? { type: 'tool_use', id: p.id, name: p.name, input: p.input });
        } else {
          blocks.push({
            type: 'tool_result',
            tool_use_id: p.id,
            is_error: p.isError,
            content: p.content.map((c) =>
              c.type === 'text'
                ? { type: 'text' as const, text: c.text }
                : { type: 'image' as const, source: { type: 'base64' as const, media_type: c.mediaType as 'image/png', data: c.data } },
            ),
          });
        }
      }
      return { role: m.role, content: blocks };
    });
    // cache the conversation so far: a breakpoint on the last block of the last message
    const last = out[out.length - 1];
    if (last && Array.isArray(last.content) && last.content.length) {
      const b = last.content[last.content.length - 1] as { cache_control?: unknown };
      b.cache_control = { type: 'ephemeral' };
    }
    return out;
  }

  return {
    id: 'anthropic',
    model,
    async runTurn(req: LlmTurnRequest): Promise<LlmTurnResult> {
      const tools: Anthropic.Tool[] = req.tools.map((t, i) => ({
        name: t.name,
        description: t.description,
        input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
        // one breakpoint after the (static) tool list
        ...(i === req.tools.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}),
      }));
      // Thinking is always on or adaptive by default on current models: `thinking` is deliberately omitted.
      const stream = client.messages.stream(
        {
          model,
          max_tokens: 64000,
          system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
          tools,
          messages: toMessages(req.messages),
          output_config: { effort: 'high' },
        },
        { signal: req.signal },
      );
      stream.on('text', (d) => req.onText(d));
      const msg = await stream.finalMessage();
      const content: LlmTurnResult['content'] = [];
      for (const b of msg.content) {
        if (b.type === 'text') content.push({ type: 'text', text: b.text, providerData: b });
        else if (b.type === 'tool_use') {
          content.push({ type: 'tool_call', id: b.id, name: b.name, input: (b.input ?? {}) as Record<string, unknown>, providerData: b });
        } else if (b.type === 'thinking' || b.type === 'redacted_thinking') {
          // must come back unchanged; carry it on an empty text part so it stays first in the turn
          content.push({ type: 'text', text: '', providerData: b });
        }
      }
      const map: Record<string, LlmStop> = {
        tool_use: 'tool_use',
        end_turn: 'end',
        stop_sequence: 'end',
        max_tokens: 'max_tokens',
        refusal: 'refusal',
      };
      const stop = map[msg.stop_reason ?? ''] ?? 'other';
      const sd = (msg as { stop_details?: { category?: string | null; explanation?: string | null } | null }).stop_details;
      const u = msg.usage;
      const cached = (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
      const usage = { input: u.input_tokens + cached, cached: u.cache_read_input_tokens ?? 0, output: u.output_tokens, thoughts: 0 };
      return { content, stop, usage, detail: sd ? [sd.category, sd.explanation].filter(Boolean).join(': ') : (msg.stop_reason ?? undefined) };
    },
  };
}
