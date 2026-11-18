import { ApiError, GoogleGenAI } from '@google/genai';
import type { Content, FunctionResponsePart, Part } from '@google/genai';
import type { LlmMessage, LlmPart, LlmProvider, LlmStop, LlmTurnRequest, LlmTurnResult, LlmUsage } from './types';

interface GeminiData {
  thoughtSignature?: string;
  nativeId?: string;
}

const REFUSAL = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION', 'IMAGE_SAFETY']);

export function geminiProvider(apiKey: string, model: string): LlmProvider {
  const ai = new GoogleGenAI({ apiKey });
  /** set when the API rejected images inside function responses: send them as a following user part instead */
  let imagesInResponse = true;

  function toContents(messages: LlmMessage[], inline: boolean): Content[] {
    const out: Content[] = [];
    for (const m of messages) {
      const parts: Part[] = [];
      const extra: Part[] = [];
      for (const p of m.content) {
        if (p.type === 'text') {
          if (!p.text && !(p.providerData as GeminiData | undefined)?.thoughtSignature) continue;
          const sig = (p.providerData as GeminiData | undefined)?.thoughtSignature;
          parts.push({ text: p.text, ...(sig ? { thoughtSignature: sig } : {}) });
        } else if (p.type === 'image') {
          parts.push({ inlineData: { mimeType: p.mediaType, data: p.data } });
        } else if (p.type === 'tool_call') {
          const d = (p.providerData ?? {}) as GeminiData;
          parts.push({
            functionCall: { name: p.name, args: p.input, ...(d.nativeId ? { id: d.nativeId } : {}) },
            ...(d.thoughtSignature ? { thoughtSignature: d.thoughtSignature } : {}),
          });
        } else {
          const text = p.content
            .filter((c) => c.type === 'text')
            .map((c) => (c as { text: string }).text)
            .join('\n');
          const images = p.content.filter((c) => c.type === 'image') as { mediaType: string; data: string }[];
          const fr: Part = {
            functionResponse: {
              name: p.name,
              response: p.isError ? { error: text } : { output: text },
              ...(inline && images.length
                ? { parts: images.map((i): FunctionResponsePart => ({ inlineData: { mimeType: i.mediaType, data: i.data } })) }
                : {}),
            },
          };
          // the id pairs a response with its call when the API gave one
          const id = (p as { id: string }).id;
          if (id && !id.startsWith('call_')) fr.functionResponse!.id = id;
          parts.push(fr);
          if (!inline) for (const i of images) extra.push({ inlineData: { mimeType: i.mediaType, data: i.data } });
        }
      }
      if (extra.length) parts.push({ text: 'Images returned by the tool call(s) above:' }, ...extra);
      if (parts.length) out.push({ role: m.role === 'assistant' ? 'model' : 'user', parts });
    }
    return out;
  }

  async function once(req: LlmTurnRequest, inline: boolean): Promise<LlmTurnResult> {
    const stream = await ai.models.generateContentStream({
      model,
      contents: toContents(req.messages, inline),
      config: {
        systemInstruction: req.system,
        tools: [
          {
            functionDeclarations: req.tools.map((t) => ({
              name: t.name,
              description: t.description,
              parametersJsonSchema: t.inputSchema,
            })),
          },
        ],
        maxOutputTokens: 32768,
        abortSignal: req.signal,
      },
    });

    const content: LlmPart[] = [];
    let finish: string | undefined;
    let blockReason: string | undefined;
    let calls = 0;
    let usage: LlmUsage | undefined;
    for await (const chunk of stream) {
      const u = chunk.usageMetadata;
      if (u) {
        usage = {
          input: u.promptTokenCount ?? 0,
          cached: u.cachedContentTokenCount ?? 0,
          output: u.candidatesTokenCount ?? 0,
          thoughts: u.thoughtsTokenCount ?? 0,
        };
      }
      if (chunk.promptFeedback?.blockReason) blockReason = chunk.promptFeedback.blockReason;
      const cand = chunk.candidates?.[0];
      if (!cand) continue;
      if (cand.finishReason) finish = cand.finishReason;
      for (const part of cand.content?.parts ?? []) {
        if (part.thought) continue; // thought summaries are not shown; their signatures ride on later parts
        if (part.functionCall) {
          calls++;
          const nativeId = part.functionCall.id;
          content.push({
            type: 'tool_call',
            id: nativeId ?? `call_${calls}_${Math.random().toString(36).slice(2, 8)}`,
            name: part.functionCall.name ?? '',
            input: (part.functionCall.args ?? {}) as Record<string, unknown>,
            providerData: { thoughtSignature: part.thoughtSignature, nativeId } satisfies GeminiData,
          });
          continue;
        }
        if (typeof part.text === 'string') {
          if (part.text) req.onText(part.text);
          const last = content[content.length - 1];
          if (last && last.type === 'text' && !(last.providerData as GeminiData | undefined)?.thoughtSignature) {
            last.text += part.text;
            if (part.thoughtSignature) last.providerData = { thoughtSignature: part.thoughtSignature } satisfies GeminiData;
          } else {
            content.push({
              type: 'text',
              text: part.text,
              ...(part.thoughtSignature ? { providerData: { thoughtSignature: part.thoughtSignature } satisfies GeminiData } : {}),
            });
          }
        }
      }
    }
    let stop: LlmStop = 'end';
    let detail: string | undefined;
    if (calls > 0) stop = 'tool_use';
    else if (finish === 'MAX_TOKENS') stop = 'max_tokens';
    else if (blockReason || (finish && REFUSAL.has(finish))) {
      stop = 'refusal';
      detail = blockReason ?? finish;
    } else if (finish && finish !== 'STOP') {
      stop = 'other';
      detail = finish;
    }
    return { content, stop, detail, usage };
  }

  return {
    id: 'gemini',
    model,
    async runTurn(req) {
      const hasImages = req.messages.some((m) => m.content.some((p) => p.type === 'tool_result' && p.content.some((c) => c.type === 'image')));
      try {
        return await once(req, imagesInResponse);
      } catch (e) {
        if (hasImages && imagesInResponse && e instanceof ApiError && e.status === 400) {
          console.warn('[llm/gemini] API rejected images in function responses; sending them as user parts instead:', e.message.slice(0, 200));
          imagesInResponse = false;
          return once(req, false);
        }
        throw e;
      }
    },
  };
}
