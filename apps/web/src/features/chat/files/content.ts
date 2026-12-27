import { Block, plain, readAnswer } from './document';

export interface FileContent {
  name: string;
  blocks: Block[];
  /** A web page that the model wrote itself. */
  page: string | null;
}

const GREETING = /^(?:sure|certainly|of course|absolutely|okay|ok|here(?:'s|’s| is| are))\b[^]{0,200}[:!.]$/i;
const FAREWELL = /^(?:let me know|i hope|feel free|would you like|do you want|if you (?:need|have|want|would)|you can (?:copy|save|download))\b/i;
const FILE_LINE = /^file(?: ?name)?:.{1,80}\.(?:docx?|pdf|txt|html?)$/i;
/** The model may write "Plan.docx" as the title. */
const ENDING = /\.(?:docx?|pdf|txt|html?)\s*$/i;
const isPage = (text: string) => /^\s*(?:<!doctype html|<html[\s>])/i.test(text);

/** What belongs in the file: without the wrapping and the small talk that a model likes to add around it. */
export function fileContent(answer: string, title: string): FileContent {
  let blocks = readAnswer(answer);
  const codes = blocks.filter((block) => block.kind === 'code');
  const page = isPage(answer) ? answer.trim() : (codes.find((code) => isPage(code.text) || (code.lang === 'html' && blocks.length <= 3))?.text ?? null);

  const wrapped = codes.find((code) => ['', 'markdown', 'md', 'text', 'txt', 'plaintext'].includes(code.lang));
  if (codes.length === 1 && wrapped && blocks.length <= 3 && wrapped.text.length > answer.length / 2) blocks = readAnswer(wrapped.text);
  const says = (block: Block | undefined, pattern: RegExp) => (block?.kind === 'paragraph' || (block?.kind === 'heading' && pattern === FILE_LINE)) && pattern.test(plain(block.runs).trim());
  if (blocks.length > 1 && says(blocks[0], GREETING)) blocks = blocks.slice(1);
  if (blocks.length > 1 && blocks[0]?.kind === 'rule') blocks = blocks.slice(1);
  while (blocks.length > 1 && (blocks.at(-1)?.kind === 'rule' || says(blocks.at(-1), FAREWELL) || says(blocks.at(-1), FILE_LINE))) blocks = blocks.slice(0, -1);

  const [first] = blocks;
  if (first?.kind === 'heading') blocks = [{ ...first, runs: first.runs.map((run, i) => (i === first.runs.length - 1 ? { ...run, text: run.text.replace(ENDING, '') } : run)) }, ...blocks.slice(1)];
  const heading = blocks.find((block) => block.kind === 'heading');
  // Some answers end with the whole document again, as Markdown in a code block.
  const again = (block: Block) => {
    const start = block.kind === 'code' && heading ? readAnswer(block.text)[0] : null;
    return start?.kind === 'heading' && plain(start.runs) === plain(heading!.runs);
  };
  blocks = blocks.filter((block, i) => i === 0 || !again(block));
  const pageTitle = page && /<title>([^<]+)<\/title>/i.exec(page)?.[1];
  return { name: fileName(pageTitle || (heading ? plain(heading.runs) : title)), blocks, page };
}

/** Works as a file name in Windows, too. */
export function fileName(title: string): string {
  const name = title
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(ENDING, '');
  const short = [...name].slice(0, 60).join('').replace(/[. ]+$/, '').replace(/^[. ]+/, '');
  if (!short) return 'Ownstream answer';
  return /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(short) ? `${short.replace('.', ' ')} file` : short;
}

const ENDINGS: Record<string, string> = {
  bash: 'sh', c: 'c', 'c#': 'cs', 'c++': 'cpp', cpp: 'cpp', cs: 'cs', csharp: 'cs', css: 'css', csv: 'csv', dart: 'dart', go: 'go', html: 'html', java: 'java',
  javascript: 'js', js: 'js', json: 'json', jsx: 'jsx', kotlin: 'kt', markdown: 'md', md: 'md', php: 'php', powershell: 'ps1', py: 'py', python: 'py', r: 'r', ruby: 'rb',
  rust: 'rs', sh: 'sh', shell: 'sh', sql: 'sql', svg: 'svg', swift: 'swift', ts: 'ts', tsx: 'tsx', typescript: 'ts', xml: 'xml', yaml: 'yaml', yml: 'yml',
};
export const codeFileName = (lang: string): string => `code.${ENDINGS[lang.toLowerCase()] ?? 'txt'}`;
