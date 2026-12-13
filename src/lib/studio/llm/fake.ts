/**
 * DEV ONLY: scripted provider for exercising Studio's running UI without an API key.
 * Enabled only by LLM_PROVIDER=fake (never auto-selected). It drives the real tools: in generator mode one generate with
 * a tiny free generator (media animations, beats.json); otherwise files, lint, render.
 * Prompt words: "slow" (long pauses, for cancelling), "fail" (the run errors), "square" / "portrait" (canvas), "defect"
 * (the first output review finds one hard problem, so the fix round runs).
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
      // planner: one storyboard (the toggles come back from the platform as it applies them)
      if (req.tools.some((t) => t.name === 'submit_storyboard')) {
        if (step === 0) {
          await say(req, 'Planning the video. ', ms);
          const sb = {
            title: text.slice(0, 40) || 'Fake video',
            idea: 'One dot that sends out copies of itself.',
            look: 'Kit default: dark background, two accents.',
            format: h > w ? 'Short 1080x1920' : w === h ? 'Square 1080x1080' : `Long ${w}x${h}`,
            seconds: 6,
            narration: true,
            music: 'calm',
            sfx: true,
            scenes: [
              { name: 'The dot', beats: [{ picture: 'One big dot in the middle.', motion: 'It grows in from nothing.', say: 'It starts with one dot.', sfx: 'pop' }] },
              { name: 'Copies', beats: [{ picture: 'The dot and three small copies below it.', motion: 'Three copies come out of the dot and fan out.', say: 'Then it makes three copies.' }, { picture: 'The copies, close up.', motion: 'The camera pushes in on the copies.', say: 'Each one is the same.', words: 'x 3' }] },
            ],
          };
          return { content: [{ type: 'text', text: 'Here is the plan. ' }, ...call('submit_storyboard', sb).content], stop: 'tool_use' };
        }
        const msg = 'Storyboard ready. [fake provider, planner]';
        await say(req, msg, ms);
        return { content: [{ type: 'text', text: msg }], stop: 'end' };
      }
      // the output reviewer: with the word "defect" in the request, round 1 finds one hard problem, otherwise it passes
      if (req.tools.some((t) => t.name === 'submit_review')) {
        await sleep(ms, req.signal);
        const round1 = req.messages.some((m) => m.content.some((p) => p.type === 'text' && /Review round 1 of/.test(p.text)));
        const defects = /\bdefect\b/i.test(text) && round1 ? [{ where: 'K1', severity: 'hard', problem: 'fake: the dot is too close to the top edge.', fix: 'fake: move it down 40 px.' }] : [];
        return call('submit_review', { defects, verdict: defects.length ? 'fix' : 'pass' });
      }
      // generator mode (no file tools offered): one generate with a tiny free generator, then a closing message
      if (!req.tools.some((t) => t.name === 'write_file')) {
        // a review sent problems back: move the dot down 40 px, as the fake review asked
        const last = req.messages[req.messages.length - 1];
        if (step > 0 && last?.role === 'user' && last.content.some((p) => p.type === 'text' && p.text.startsWith('QA REVIEW'))) {
          await say(req, 'Fixing what the review found. ', ms);
          return { content: [{ type: 'text', text: 'Fixing what the review found. ' }, ...call('generate', { note: 'fake: review fix', edits: [{ old_string: 'W // 2, H // 2', new_string: 'W // 2, H // 2 + 40' }] }).content], stop: 'tool_use' };
        }
        if (step === 0) {
          if (/\bfail\b/i.test(text)) throw new Error('Fake provider: scripted failure');
          await say(req, 'Writing gen.py. ', ms);
          // one 3 s slide: a dot blurs in, three copies come out of it, then a slow push in; media animations only
          const code = [
            'import json',
            `W, H = ${w}, ${h}`,
            'cx, cy = W // 2, H // 2',
            'css = ".a{position:absolute;border-radius:50%}@keyframes dot{0%{opacity:0;transform:scale(1.6);filter:blur(12px)}20%{opacity:1;transform:scale(1);filter:blur(0)}100%{transform:scale(1)}}"',
            'css += "".join("@keyframes c%d{0%%,%d%%{opacity:0;transform:translate(%dpx,-220px) scale(.2)}%d%%,100%%{opacity:1;transform:none}}" % (i, 30 + i * 4, (1 - i) * 200, 45 + i * 4) for i in range(3))',
            'css += "@keyframes cam{0%,60%{transform:none}100%{transform:scale(1.25)}}"',
            'dots = \'<div class="a" style="left:%dpx;top:%dpx;width:120px;height:120px;background:#A99BFF;animation:dot 3s cubic-bezier(.16,1,.3,1) both"></div>\' % (cx - 60, cy - 60)',
            'dots += "".join(\'<div class="a" style="left:%dpx;top:%dpx;width:80px;height:80px;background:#74E0C1;animation:c%d 3s cubic-bezier(.16,1,.3,1) both"></div>\' % (cx + (i - 1) * 200 - 40, cy + 180, i) for i in range(3))',
            'slide = \'<section data-slide data-duration="3" data-sfx="pop 0.1"><div data-media style="position:absolute;inset:0;transform-origin:50%% 60%%;animation:cam 3s ease-in-out both">%s</div></section>\' % dots',
            'open("deck.html", "w").write(\'<!doctype html><html><head><meta charset="utf-8"><style>%s</style></head><body><main data-deck data-width="%d" data-height="%d" data-fps="30" data-background="#0B0D12" data-music="calm pulse">%s</main></body></html>\' % (css, W, H, slide))',
            'json.dump([0.4, 1.6, 2.8], open("beats.json", "w"))',
            'print("1 slide, 3 s")',
          ].join('\n');
          return { content: [{ type: 'text', text: 'Writing gen.py. ' }, ...call('generate', { code, note: `fake: ${text.slice(0, 60)}` }).content], stop: 'tool_use' };
        }
        const msg = 'Done: a dot that sends out three copies, then the camera pushes in on them. [fake provider, generator mode]';
        await say(req, msg, ms);
        return { content: [{ type: 'text', text: msg }], stop: 'end' };
      }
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
