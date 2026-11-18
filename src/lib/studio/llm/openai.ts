import OpenAI from 'openai';
import type { LlmMessage, LlmProvider, LlmStop, LlmTurnRequest, LlmTurnResult } from './types';

/** OpenAI via the Responses API. NOT run in development (no key available): untested. */
export function openaiProvider(apiKey: string, model: string): LlmProvider {
  const client = new OpenAI({ apiKey });

  function toInput(messages: LlmMessage[]): OpenAI.Responses.ResponseInput {
    const input: OpenAI.Responses.ResponseInput = [];
    for (const m of messages) {
      if (m.role === 'user') {
        const content: OpenAI.Responses.ResponseInputContent[] = [];
        const toolImages: OpenAI.Responses.ResponseInputContent[] = [];
        for (const p of m.content) {
          if (p.type === 'text') content.push({ type: 'input_text', text: p.text });
          else if (p.type === 'image') content.push({ type: 'input_image', detail: 'auto', image_url: `data:${p.mediaType};base64,${p.data}` });
          else if (p.type === 'tool_result') {
            const text = p.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
            input.push({ type: 'function_call_output', call_id: p.id, output: p.isError ? `ERROR: ${text}` : text });
            for (const c of p.content) {
              if (c.type === 'image') toolImages.push({ type: 'input_image', detail: 'auto', image_url: `data:${c.mediaType};base64,${c.data}` });
            }
          }
        }
        // function outputs are text only: images from tools follow as a user message
        const all = [...toolImages.length ? [{ type: 'input_text' as const, text: 'Images returned by the tool call(s) above:' }] : [], ...toolImages, ...content];
        if (all.length) input.push({ role: 'user', content: all });
      } else {
        const text = m.content.filter((p) => p.type === 'text').map((p) => (p as { text: string }).text).join('');
        if (text) input.push({ role: 'assistant', content: text });
        for (const p of m.content) {
          if (p.type === 'tool_call') {
            input.push({ type: 'function_call', call_id: p.id, name: p.name, arguments: JSON.stringify(p.input) });
          }
        }
      }
    }
    return input;
  }

  return {
    id: 'openai',
    model,
    async runTurn(req: LlmTurnRequest): Promise<LlmTurnResult> {
      const stream = client.responses.stream(
        {
          model,
          instructions: req.system,
          input: toInput(req.messages),
          store: false,
          tools: req.tools.map((t) => ({
            type: 'function' as const,
            name: t.name,
            description: t.description,
            parameters: t.inputSchema,
            strict: false,
          })),
        },
        { signal: req.signal },
      );
      stream.on('response.output_text.delta', (e) => req.onText(e.delta));
      const res = await stream.finalResponse();
      const content: LlmTurnResult['content'] = [];
      let calls = 0;
      for (const item of res.output) {
        if (item.type === 'message') {
          for (const c of item.content) if (c.type === 'output_text') content.push({ type: 'text', text: c.text });
        } else if (item.type === 'function_call') {
          calls++;
          let input: Record<string, unknown> = {};
          try {
            input = JSON.parse(item.arguments || '{}');
          } catch {
            /* invalid arguments: the tool reports it */
          }
          content.push({ type: 'tool_call', id: item.call_id, name: item.name, input });
        }
      }
      let stop: LlmStop = 'end';
      let detail: string | undefined;
      if (calls > 0) stop = 'tool_use';
      else if (res.status === 'incomplete') {
        detail = res.incomplete_details?.reason;
        stop = detail === 'max_output_tokens' ? 'max_tokens' : detail === 'content_filter' ? 'refusal' : 'other';
      } else if (res.status === 'failed') {
        stop = 'other';
        detail = res.error?.message;
      }
      const u = res.usage;
      const usage = u
        ? {
            input: u.input_tokens,
            cached: u.input_tokens_details?.cached_tokens ?? 0,
            output: u.output_tokens - (u.output_tokens_details?.reasoning_tokens ?? 0),
            thoughts: u.output_tokens_details?.reasoning_tokens ?? 0,
          }
        : undefined;
      return { content, stop, detail, usage };
    },
  };
}
