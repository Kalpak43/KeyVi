/**
 * DEV ONLY: scripted provider for exercising Studio's running UI without an API key.
 * Enabled only by LLM_PROVIDER=fake (never auto-selected). It drives the real tools (files, lint, render).
 * Prompt words: "slow" (long pauses, for cancelling), "fail" (the run errors), "square" / "portrait" (canvas).
 */
import type { LlmMessage, LlmProvider, LlmTurnRequest, LlmTurnResult } from './types';

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('aborted', 'AbortError'));
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(t), reject(new DOMException('aborted', 'AbortError'))), { once: true });
  });

async function say(req: LlmTurnRequest, text: string, ms: number) {
  for (const word of text.split(/(?<= )/)) {
    await sleep(ms, req.signal);
    req.onText(word);
  }
}

function userText(messages: LlmMessage[]): string {
  const first = messages.find((m) => m.role === 'user' && m.content.some((p) => p.type === 'text' && p.text.startsWith('User request:')));
  const p = first?.content.find((c) => c.type === 'text' && c.text.startsWith('User request:')) as { text: string } | undefined;
  // the latest request is the last "User request:" turn
  const all = messages.flatMap((m) => m.content).filter((c) => c.type === 'text' && c.text.startsWith('User request:')) as { text: string }[];
  return (all[all.length - 1] ?? p)?.text.slice('User request:'.length).trim().split('\n\n')[0].trim() ?? '';
}

function deck(title: string, w: number, h: number) {
  const slide = (bg: string, n: number, extra: string) =>
    `<section data-slide class="s" style="background:${bg}" data-duration="1"${extra}><h1 data-id="t${n}">${n}. ${title.replace(/[<&]/g, '')}</h1></section>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>.s{display:flex;align-items:center;justify-content:center;color:#fff;font-family:sans-serif}h1{font-size:${Math.round(h / 12)}px;margin:0;text-align:center}</style></head><body>
<main data-deck data-width="${w}" data-height="${h}" data-fps="30" data-background="#000">
${slide('#c8102e', 1, ' data-transition="cut"')}
${slide('#0b3d91', 2, ' data-transition="fade 0.5"')}
${slide('#0a7a3d', 3, '')}
</main></body></html>`;
}

export function fakeProvider(_key: string, model: string): LlmProvider {
  return {
    id: 'fake',
    model,
    async runTurn(req: LlmTurnRequest): Promise<LlmTurnResult> {
      const text = userText(req.messages);
      const slow = /\bslow\b/i.test(text);
      const ms = slow ? 900 : 60;
      const step = req.messages.filter((m) => m.content.some((p) => p.type === 'tool_result')).length;
      const call = (name: string, input: Record<string, unknown>): LlmTurnResult => ({
        content: [{ type: 'tool_call', id: `fake_${step}_${name}`, name, input }],
        stop: 'tool_use',
      });
      const [w, h] = /portrait/i.test(text) ? [1080, 1920] : /square/i.test(text) ? [1080, 1080] : [1280, 720];
      switch (step) {
        case 0:
          await say(req, 'Let me look at what is in the workspace first. ', ms);
          return { ...call('list_files', {}), content: [{ type: 'text', text: 'Let me look at what is in the workspace first. ' }, ...call('list_files', {}).content] };
        case 1:
          await sleep(ms, req.signal);
          return { content: [{ type: 'text', text: 'Looking at the current video. ' }, ...call('contact_sheet', {}).content], stop: 'tool_use' };
        case 2:
          await sleep(ms, req.signal);
          if (/\bfail\b/i.test(text)) throw new Error('Fake provider: scripted failure');
          await say(req, 'Writing the deck. ', ms);
          return { content: [{ type: 'text', text: 'Writing the deck. ' }, ...call('write_file', { path: 'deck.html', content: deck(text.slice(0, 40) || 'Fake video', w, h) }).content], stop: 'tool_use' };
        case 3:
          await sleep(ms, req.signal);
          return call('lint', {});
        case 4:
          await say(req, 'Lint is clean, rendering. ', ms);
          return { content: [{ type: 'text', text: 'Lint is clean, rendering. ' }, ...call('render', { note: `fake: ${text.slice(0, 60)}` }).content], stop: 'tool_use' };
        default:
        {
          // dev check: how many images reached the provider (first turn + tool results)
          const images = req.messages.flatMap((m) => m.content.flatMap((p) => (p.type === 'tool_result' ? p.content : [p]))).filter((p) => p.type === 'image').length;
          // dev check of "Send now": updates added to the run, and whether a render came after the last one
          const hasText = (m: LlmMessage, re: RegExp) => m.content.some((p) => p.type === 'text' && re.test(p.text));
          const updates = req.messages.flatMap((m) => m.content).filter((p) => p.type === 'text' && /^Update \d+:/.test(p.text)).length;
          const lastUpdate = req.messages.findLastIndex((m) => hasText(m, /^Update \d+:/));
          const lastRender = req.messages.findLastIndex((m) => m.content.some((p) => p.type === 'tool_result' && p.name === 'render'));
          if (updates > 0 && lastUpdate >= lastRender) {
            await say(req, 'Applying the update, rendering again. ', ms);
            return { content: [{ type: 'text', text: 'Applying the update, rendering again. ' }, ...call('render', { note: `fake: update ${updates}` }).content], stop: 'tool_use' };
          }
          const msg = `Done: three slides, a cut and a fade. The new version is ready. [fake provider received ${images} image(s), ${updates} update(s)]`;
          await say(req, msg, ms);
          return { content: [{ type: 'text', text: msg }], stop: 'end' };
        }
      }
    },
  };
}
