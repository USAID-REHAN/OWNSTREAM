import { Block, plain } from './document';

/** Without the signs of Markdown, for Notepad, a message or an email. */
export const toText = (blocks: Block[]): string => blocks.map(blockText).join('\n\n').trimEnd();

function blockText(block: Block): string {
  switch (block.kind) {
    case 'heading': {
      const text = plain(block.runs);
      return block.level <= 2 ? `${text}\n${(block.level === 1 ? '=' : '-').repeat(Math.min(72, [...text].length))}` : text;
    }
    case 'paragraph':
      return plain(block.runs);
    case 'code':
      return block.text;
    case 'quote':
      return indent(toText(block.blocks), '> ', '> ');
    case 'list':
      return block.items
        .map((item, i) => {
          const mark = block.ordered ? `${block.start + i}. ` : '- ';
          return indent(item.map(blockText).join('\n'), mark, ' '.repeat(mark.length));
        })
        .join('\n');
    case 'table':
      return tableText(block.rows.map((row) => row.map((cell) => plain(cell).replace(/\n/g, ' '))));
    case 'rule':
      return '-'.repeat(40);
  }
}

const indent = (text: string, first: string, rest: string) =>
  text
    .split('\n')
    .map((line, i) => (i === 0 ? first + line : line && rest + line))
    .join('\n');

function tableText(rows: string[][]): string {
  const widths = (rows[0] ?? []).map((_, column) => Math.max(3, ...rows.map((row) => [...(row[column] ?? '')].length)));
  const line = (cells: string[]) => widths.map((width, i) => (cells[i] ?? '') + ' '.repeat(Math.max(0, width - [...(cells[i] ?? '')].length))).join(' | ').trimEnd();
  const [head, ...body] = rows;
  return [line(head ?? []), widths.map((width) => '-'.repeat(width)).join('-+-'), ...body.map(line)].join('\n');
}
