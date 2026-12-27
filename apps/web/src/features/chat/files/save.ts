import type { FileContent } from './content';
import { readAnswer } from './document';
import { toHtml, toHtmlPage } from './to-html';
import { toText } from './to-text';
import type { FileKind } from './wanted';

/** Makes the file in this browser. The chat is private, so its text goes to no server for this. */
export async function makeFile(kind: FileKind, { name, blocks, page }: FileContent): Promise<File> {
  // The two big libraries are only loaded when somebody needs them.
  const file = (content: BlobPart, type: string) => new File([content], `${name}.${kind}`, { type });
  switch (kind) {
    case 'txt':
      return file(`${toText(blocks).replace(/\r?\n/g, '\r\n')}\r\n`, 'text/plain;charset=utf-8');
    case 'html':
      return file(page ?? toHtmlPage(name, blocks), 'text/html;charset=utf-8');
    case 'docx':
      return file(await (await import('./to-docx')).toDocx(name, blocks), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    case 'pdf':
      return file(await (await import('./to-pdf')).toPdf(name, blocks), 'application/pdf');
  }
}

/** Always as a download. A page that the model wrote must never open on the address of Ownstream, where the login is. */
export function save(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** With its headings, lists and tables for Word and email, and as plain text for everything else. */
export async function copyAnswer(answer: string): Promise<void> {
  const blocks = readAnswer(answer);
  const text = toText(blocks);
  if (typeof ClipboardItem === 'undefined') return navigator.clipboard.writeText(text);
  const part = (content: string, type: string) => new Blob([content], { type });
  await navigator.clipboard.write([new ClipboardItem({ 'text/plain': part(text, 'text/plain'), 'text/html': part(toHtml(blocks), 'text/html') })]);
}
