import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  IParagraphOptions,
  LevelFormat,
  Packer,
  Paragraph,
  ParagraphChild,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { Block, isRightToLeft, plain, Run } from './document';

/** The text width of an A4 page with margins of 2.54 cm, in the unit of Word (1440 is one inch). */
const PAGE = { width: 11_906, height: 16_838, margin: 1_440 };
const TEXT_WIDTH = PAGE.width - 2 * PAGE.margin;
const STEP = 500;
const FONT = 'Calibri';
const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
const heading = (size: number, before: number) => ({ run: { font: FONT, size, bold: true, color: '1F2A44' }, paragraph: { spacing: { before, after: 100 }, keepNext: true } });
const grey = { type: ShadingType.CLEAR, color: 'auto', fill: 'F2F4F8' };

type Place = Pick<IParagraphOptions, 'numbering' | 'indent' | 'border'>;

export async function toDocx(title: string, blocks: Block[]): Promise<Blob> {
  // Every list has numbers of its own, or the second one would go on where the first one stopped.
  const lists: { ordered: boolean; start: number }[] = [];
  const children = blocks.flatMap((block) => blockParts(block, 0, {}, lists));
  const document = new Document({
    title,
    styles: {
      default: {
        document: { run: { font: FONT, size: 22 }, paragraph: { spacing: { after: 120, line: 276 } } },
        heading1: heading(34, 0),
        heading2: heading(27, 260),
        heading3: heading(24, 200),
        heading4: heading(22, 160),
        heading5: heading(22, 160),
        heading6: heading(22, 160),
      },
    },
    numbering: {
      config: lists.map(({ ordered, start }, i) => ({
        reference: `list-${i}`,
        levels: Array.from({ length: 9 }, (_, level) => ({
          level,
          start,
          format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
          text: ordered ? `%${level + 1}.` : '•',
          alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: STEP * (level + 1), hanging: 360 } } },
        })),
      })),
    },
    sections: [
      {
        properties: { page: { size: { width: PAGE.width, height: PAGE.height }, margin: { top: PAGE.margin, right: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin } } },
        children: children.length > 0 ? children : [new Paragraph('')],
      },
    ],
  });
  return Packer.toBlob(document);
}

function blockParts(block: Block, depth: number, place: Place, lists: { ordered: boolean; start: number }[]): (Paragraph | Table)[] {
  const indent = place.indent ?? (depth > 0 && !place.numbering ? { left: STEP * depth } : undefined);
  const paragraph = (runs: Run[], options: IParagraphOptions = {}) => {
    const bidirectional = isRightToLeft(plain(runs));
    return new Paragraph({ ...place, indent, ...options, bidirectional, children: runParts(runs, bidirectional) });
  };
  switch (block.kind) {
    case 'heading':
      return [paragraph(block.runs, { heading: HEADINGS[block.level - 1] })];
    case 'paragraph':
      return [paragraph(block.runs)];
    case 'code':
      return [
        new Paragraph({
          ...place,
          indent,
          shading: grey,
          spacing: { after: 160, line: 252 },
          children: block.text.split('\n').map((line, i) => new TextRun({ text: line, font: 'Consolas', size: 19, break: i === 0 ? 0 : 1 })),
        }),
      ];
    case 'quote':
      return block.blocks.flatMap((part) =>
        blockParts(part, depth, { indent: { left: STEP * (depth + 1) }, border: { left: { style: BorderStyle.SINGLE, size: 12, color: 'C9CFDB', space: 8 } } }, lists),
      );
    case 'list': {
      const reference = `list-${lists.push(block) - 1}`;
      return block.items.flatMap((item) =>
        item.flatMap((part, i) =>
          // Only the first part of an item has the number. The others stand below its text.
          i === 0 && part.kind === 'paragraph' ? blockParts(part, depth, { numbering: { reference, level: Math.min(8, depth) } }, lists) : blockParts(part, depth + 1, {}, lists),
        ),
      );
    }
    case 'table': {
      const columns = Math.max(1, ...block.rows.map((row) => row.length));
      const width = Math.floor(TEXT_WIDTH / columns);
      const line = { style: BorderStyle.SINGLE, size: 4, color: 'C9CFDB' };
      const cell = (runs: Run[], head: boolean) =>
        new TableCell({
          width: { size: width, type: WidthType.DXA },
          margins: { top: 60, bottom: 60, left: 110, right: 110 },
          borders: { top: line, bottom: line, left: line, right: line },
          ...(head ? { shading: grey } : {}),
          children: [new Paragraph({ spacing: { after: 0 }, bidirectional: isRightToLeft(plain(runs)), children: runParts(head ? runs.map((run) => ({ ...run, bold: true })) : runs, isRightToLeft(plain(runs))) })],
        });
      return [
        new Table({
          columnWidths: Array.from({ length: columns }, () => width),
          width: { size: width * columns, type: WidthType.DXA },
          rows: block.rows.map((row, i) => new TableRow({ tableHeader: i === 0, cantSplit: true, children: Array.from({ length: columns }, (_, c) => cell(row[c] ?? [], i === 0)) })),
        }),
        new Paragraph({ spacing: { after: 60 }, children: [] }),
      ];
    }
    case 'rule':
      return [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'C9CFDB', space: 1 } }, children: [] })];
  }
}

function runParts(runs: Run[], rightToLeft: boolean): ParagraphChild[] {
  return runs.flatMap((run): ParagraphChild[] => {
    const texts = run.text.split('\n').map(
      (text, i) =>
        new TextRun({
          text,
          rightToLeft,
          break: i === 0 ? 0 : 1,
          bold: run.bold,
          italics: run.italic,
          strike: run.strike,
          ...(run.code ? { font: 'Consolas', size: 20, shading: grey } : {}),
          ...(run.link ? { color: '1F5FBF', underline: {} } : {}),
        }),
    );
    return run.link ? [new ExternalHyperlink({ link: run.link, children: texts })] : texts;
  });
}
