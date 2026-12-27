import pdfMake from 'pdfmake/build/pdfmake';
import fonts from 'pdfmake/build/vfs_fonts';
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import { Block, plain, Run } from './document';

/** The letters of Roboto, the font inside every PDF: Latin, Greek, Cyrillic and common signs. */
const HAS = /[\t\n\u0020-\u007e\u00a0-\u017f\u018f\u0192\u01a0\u01a1\u01af\u01b0\u01fa-\u01ff\u0218-\u021b\u02c6\u02c7\u0384-\u038a\u038c\u038e-\u03a1\u03a3-\u03ce\u0400-\u0482\u048a-\u0513\u1e80-\u1e85\u1e9e\u1ea0-\u1ef9\u200b\u2010\u2011\u2013-\u2015\u2017-\u201e\u2020-\u2022\u2026\u2030\u2032\u2033\u2039\u203a\u2044\u2074-\u208e\u20a3\u20a4\u20a6-\u20ac\u20b1\u20b9\u20ba\u2116\u2122\u2126\u215b-\u215e\u2202\u2206\u220f\u2211\u2212\u221a\u221e\u222b\u2248\u2260\u2264\u2265\u25a0\u25ca\u25cb\u25cf]/u;
const INSTEAD: Record<string, string> = {
  '→': '->', '⇒': '=>', '←': '<-', '⇐': '<=', '↔': '<->', '⇔': '<=>', '✓': '[x]', '✔': '[x]', '✅': '[x]', '☑': '[x]', '☐': '[ ]', '❌': '[ ]', '✗': 'x', '✘': 'x',
  '▪': '■', '◦': '○', '★': '*', '☆': '*', '⋅': '·', '∙': '·', '∗': '*', '─': '-', '━': '-', '│': '|', '├': '+', '└': '+', '┌': '+', '┐': '+', '┘': '+', '┤': '+', '┬': '+', '┴': '+', '┼': '+',
  '\u2003': ' ', '\u2002': ' ', '\u2009': ' ', '\u202f': ' ', '\u2007': ' ',
};

/** The person can do something about it: the message says what. */
export class LettersMissing extends Error {}

export function pdfText(text: string): string {
  let result = '';
  for (const sign of text.normalize('NFC')) {
    if (HAS.test(sign)) result += sign;
    else if (INSTEAD[sign] !== undefined) result += INSTEAD[sign];
    // An Urdu or Chinese text without its letters would be a broken file. A missing emoji is only a missing picture.
    else if (/\p{L}|\p{N}/u.test(sign)) throw new LettersMissing('A PDF from here cannot show the letters of this language yet. Download it as Word, which can also save it as PDF.');
  }
  return result;
}

const COLOURS = { text: '#1c2230', soft: '#4a5366', line: '#c9cfdb', field: '#f2f4f8' };
const HEADING = [20, 15.5, 13, 11.5, 11, 11];
const TEXT_WIDTH = 595.28 - 2 * 60;

export async function toPdf(title: string, blocks: Block[]): Promise<Blob> {
  pdfMake.addVirtualFileSystem(fonts);
  const definition: TDocumentDefinitions = {
    pageSize: 'A4',
    pageMargins: [60, 60, 60, 60],
    info: { title },
    content: blocks.map(blockContent),
    footer: (page, pages) => ({ text: `${page} / ${pages}`, alignment: 'center', fontSize: 9, color: COLOURS.soft, margin: [0, 20, 0, 0] }),
    defaultStyle: { font: 'Roboto', fontSize: 11, lineHeight: 1.25, color: COLOURS.text },
    // A heading at the end of a page belongs to the text on the next one.
    pageBreakBefore: (node, { getFollowingNodesOnPage }) => node.headlineLevel !== undefined && getFollowingNodesOnPage().length === 0 && node.startPosition.top > 600,
  };
  return pdfMake.createPdf(definition).getBlob();
}

function blockContent(block: Block): Content {
  switch (block.kind) {
    case 'heading':
      return { text: runTexts(block.runs), fontSize: HEADING[block.level - 1], bold: true, headlineLevel: block.level, lineHeight: 1.15, margin: [0, block.level === 1 ? 0 : 10, 0, 6] };
    case 'paragraph':
      return { text: runTexts(block.runs), margin: [0, 0, 0, 7] };
    case 'code':
      return {
        table: { widths: ['*'], body: [[{ text: pdfText(block.text) || ' ', fontSize: 9.5, preserveLeadingSpaces: true, margin: [6, 4, 6, 4] }]] },
        layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => COLOURS.field },
        margin: [0, 2, 0, 9],
      };
    case 'quote':
      return {
        table: { widths: ['*'], body: [[{ stack: block.blocks.map(blockContent), color: COLOURS.soft, margin: [8, 2, 0, 0] }]] },
        layout: { hLineWidth: () => 0, vLineWidth: (i) => (i === 0 ? 2 : 0), vLineColor: () => COLOURS.line },
        margin: [0, 2, 0, 9],
      };
    case 'list': {
      const items: Content[] = block.items.map((item) => ({ stack: item.map((part) => (part.kind === 'paragraph' ? { text: runTexts(part.runs), margin: [0, 0, 0, 3] } : blockContent(part))) }));
      return block.ordered ? { ol: items, start: block.start, margin: [0, 0, 0, 6] } : { ul: items, margin: [0, 0, 0, 6] };
    }
    case 'table': {
      const columns = Math.max(1, ...block.rows.map((row) => row.length));
      // A long address has no place to break, and would run out of its column.
      const letters = Math.max(6, Math.floor(TEXT_WIDTH / columns / 6.5));
      return {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: Array.from({ length: columns }, () => '*'),
          body: block.rows.map((row, i) =>
            Array.from({ length: columns }, (_, c) => ({
              text: runTexts((row[c] ?? []).map((run) => ({ ...run, text: breakLongWords(run.text, letters) }))),
              bold: i === 0,
              ...(i === 0 ? { fillColor: COLOURS.field } : {}),
              margin: [3, 3, 3, 1] as [number, number, number, number],
            })),
          ),
        },
        layout: { hLineColor: () => COLOURS.line, vLineColor: () => COLOURS.line, hLineWidth: () => 0.7, vLineWidth: () => 0.7 },
        margin: [0, 2, 0, 10],
      };
    }
    case 'rule':
      return { canvas: [{ type: 'line', x1: 0, y1: 0, x2: TEXT_WIDTH, y2: 0, lineWidth: 0.7, lineColor: COLOURS.line }], margin: [0, 6, 0, 10] };
  }
}

const breakLongWords = (text: string, letters: number) => text.replace(new RegExp(`\\S{${letters}}(?=\\S)`, 'g'), '$&\u200b');

const runTexts = (runs: Run[]) =>
  plain(runs) === ''
    ? ' '
    : runs.map((run) => ({
        text: pdfText(run.text),
        ...(run.bold ? { bold: true } : {}),
        ...(run.italic ? { italics: true } : {}),
        ...(run.strike ? { decoration: 'lineThrough' as const } : {}),
        ...(run.code ? { background: COLOURS.field } : {}),
        ...(run.link ? { link: run.link, color: '#1f5fbf', decoration: 'underline' as const } : {}),
      }));
