import type { Block, Run } from './document';

const escape = (text: string) => text.replace(/[&<>"]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign]!);

/** Only the content, for the clipboard: Word and email keep the headings, lists and tables. */
export const toHtml = (blocks: Block[]): string => blocks.map(blockHtml).join('\n');

/** A whole page that needs nothing from the internet. */
export function toHtmlPage(title: string, blocks: Block[]): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>
body { max-width: 46rem; margin: 2.5rem auto; padding: 0 1.25rem; font: 1.05rem/1.6 system-ui, "Segoe UI", sans-serif; color: #1c2230; background: #fff; }
h1, h2, h3 { line-height: 1.25; }
pre { overflow-x: auto; padding: 1rem; border-radius: 8px; background: #f2f4f8; }
code { font-family: Consolas, monospace; font-size: 0.92em; }
table { border-collapse: collapse; }
th, td { padding: 0.4rem 0.7rem; border: 1px solid #c9cfdb; text-align: start; vertical-align: top; }
th { background: #f2f4f8; }
blockquote { margin-inline: 0; padding-inline-start: 1rem; border-inline-start: 3px solid #c9cfdb; color: #4a5366; }
</style>
</head>
<body>
${toHtml(blocks)}
</body>
</html>
`;
}

function blockHtml(block: Block): string {
  switch (block.kind) {
    case 'heading':
      return `<h${block.level} dir="auto">${runsHtml(block.runs)}</h${block.level}>`;
    case 'paragraph':
      return `<p dir="auto">${runsHtml(block.runs)}</p>`;
    case 'code':
      return `<pre><code>${escape(block.text)}</code></pre>`;
    case 'quote':
      return `<blockquote>${toHtml(block.blocks)}</blockquote>`;
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul';
      // A short item is only text. A paragraph in it would add space.
      const items = block.items.map((item) => `<li dir="auto">${item.map((part, i) => (i === 0 && part.kind === 'paragraph' ? runsHtml(part.runs) : blockHtml(part))).join('')}</li>`);
      return `<${tag}${block.ordered && block.start !== 1 ? ` start="${block.start}"` : ''}>${items.join('')}</${tag}>`;
    }
    case 'table': {
      const [head, ...body] = block.rows;
      const row = (cells: Run[][], tag: string) => `<tr>${cells.map((cell) => `<${tag} dir="auto">${runsHtml(cell)}</${tag}>`).join('')}</tr>`;
      return `<table><thead>${row(head ?? [], 'th')}</thead><tbody>${body.map((cells) => row(cells, 'td')).join('')}</tbody></table>`;
    }
    case 'rule':
      return '<hr>';
  }
}

function runsHtml(runs: Run[]): string {
  return runs
    .map((run) => {
      let html = escape(run.text).replace(/\n/g, '<br>');
      if (run.code) html = `<code>${html}</code>`;
      if (run.bold) html = `<strong>${html}</strong>`;
      if (run.italic) html = `<em>${html}</em>`;
      if (run.strike) html = `<s>${html}</s>`;
      return run.link ? `<a href="${escape(run.link)}">${html}</a>` : html;
    })
    .join('');
}

