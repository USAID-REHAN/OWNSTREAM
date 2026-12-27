import type { List, PhrasingContent, RootContent } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

/** A piece of text with one look. "\n" is a line break. */
export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  link?: string;
}

/** An answer of the model in the few parts that Word, PDF, HTML and plain text all have. */
export type Block =
  | { kind: 'heading'; level: number; runs: Run[] }
  | { kind: 'paragraph'; runs: Run[] }
  | { kind: 'code'; lang: string; text: string }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { kind: 'table'; rows: Run[][][] }
  | { kind: 'rule' };

const markdown = unified().use(remarkParse).use(remarkGfm);

export const readAnswer = (text: string): Block[] => markdown.parse(text).children.flatMap(toBlocks);
export const plain = (runs: Run[]): string => runs.map((run) => run.text).join('');
/** Urdu, Arabic and Hebrew are read from the right. The first letter decides. */
export const isRightToLeft = (text: string): boolean => /^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text);

function toBlocks(node: RootContent): Block[] {
  switch (node.type) {
    case 'heading':
      return [{ kind: 'heading', level: node.depth, runs: toRuns(node.children) }];
    case 'paragraph':
      return [{ kind: 'paragraph', runs: toRuns(node.children) }];
    case 'code':
      return [{ kind: 'code', lang: (node.lang ?? '').toLowerCase(), text: node.value }];
    case 'blockquote':
      return [{ kind: 'quote', blocks: node.children.flatMap(toBlocks) }];
    case 'list':
      return [toList(node)];
    case 'table':
      return [{ kind: 'table', rows: node.children.map((row) => row.children.map((cell) => toRuns(cell.children))) }];
    case 'thematicBreak':
      return [{ kind: 'rule' }];
    case 'html':
      // Shown as text, as on the page: HTML in an answer is never run.
      return [{ kind: 'paragraph', runs: [{ text: node.value }] }];
    default:
      return [];
  }
}

function toList(node: List): Block {
  const items = node.children.map((item) => {
    const blocks = item.children.flatMap(toBlocks);
    if (typeof item.checked === 'boolean') {
      const mark: Run = { text: item.checked ? '[x] ' : '[ ] ' };
      if (blocks[0]?.kind === 'paragraph') blocks[0] = { ...blocks[0], runs: [mark, ...blocks[0].runs] };
      else blocks.unshift({ kind: 'paragraph', runs: [mark] });
    }
    return blocks;
  });
  return { kind: 'list', ordered: node.ordered ?? false, start: node.start ?? 1, items };
}

function toRuns(nodes: PhrasingContent[], look: Omit<Run, 'text'> = {}): Run[] {
  return nodes.flatMap((node): Run[] => {
    switch (node.type) {
      case 'text':
        // One line end inside a paragraph is only a space.
        return [{ ...look, text: node.value.replace(/\s*\n\s*/g, ' ') }];
      case 'strong':
        return toRuns(node.children, { ...look, bold: true });
      case 'emphasis':
        return toRuns(node.children, { ...look, italic: true });
      case 'delete':
        return toRuns(node.children, { ...look, strike: true });
      case 'inlineCode':
        return [{ ...look, code: true, text: node.value }];
      case 'break':
        return [{ text: '\n' }];
      case 'link':
        return toRuns(node.children, /^(?:https?:|mailto:)/i.test(node.url) ? { ...look, link: node.url } : look);
      case 'linkReference':
        return toRuns(node.children, look);
      case 'image':
      case 'imageReference':
        // Never the address: opening the file would load it, and it could carry words of the chat to another website.
        return [{ ...look, italic: true, text: node.alt ? `[picture: ${node.alt}]` : '[picture]' }];
      case 'html':
        return [{ ...look, text: /^<br\s*\/?>$/i.test(node.value) ? '\n' : node.value }];
      default:
        return [];
    }
  });
}
