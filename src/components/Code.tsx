import hljs from 'highlight.js/lib/core';
import css from 'highlight.js/lib/languages/css';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import xml from 'highlight.js/lib/languages/xml';

hljs.registerLanguage('xml', xml);
hljs.registerLanguage('css', css);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('json', json);

const LANG: Record<string, string> = {
  html: 'xml', htm: 'xml', xml: 'xml', svg: 'xml',
  css: 'css', js: 'javascript', mjs: 'javascript', json: 'json',
};

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Split highlighted HTML into lines, closing spans at a line end and reopening them on the next. */
function splitLines(html: string): string[] {
  const open: string[] = [];
  return html.split('\n').map((line) => {
    const prefix = open.join('');
    for (const m of line.matchAll(/<span[^>]*>|<\/span>/g)) {
      if (m[0] === '</span>') open.pop();
      else open.push(m[0]);
    }
    return prefix + line + '</span>'.repeat(open.length);
  });
}

/** A highlighted, line-numbered code block (server component). */
export function Code({ code, filename }: { code: string; filename: string }) {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  const lang = LANG[ext];
  let html: string;
  try {
    html = lang ? hljs.highlight(code, { language: lang, ignoreIllegals: true }).value : escapeHtml(code);
  } catch {
    html = escapeHtml(code);
  }
  const lines = splitLines(html);
  return (
    <pre className="hljs overflow-x-auto rounded-lg border border-line bg-card py-3 font-mono text-[12.5px] leading-5">
      <code>
        {lines.map((l, i) => (
          <div key={i} className="flex">
            <span className="w-12 shrink-0 select-none pr-3 text-right text-muted/70">{i + 1}</span>
            <span className="whitespace-pre pr-4" dangerouslySetInnerHTML={{ __html: l || ' ' }} />
          </div>
        ))}
      </code>
    </pre>
  );
}
