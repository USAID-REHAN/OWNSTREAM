import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { ToolError, Workspace } from './workspace';

export const MAX_LISTED = 200;
/** About 3000 tokens: enough for a page of notes, small enough to leave the model room to think. */
export const MAX_READ_CHARS = 12_000;
const MAX_READ_BYTES = MAX_READ_CHARS * 4;
/** The whole note is shown for approval in one encrypted message, so it has a limit. */
export const MAX_NOTE_CHARS = 20_000;
const NOTE_TYPES = ['.md', '.txt'];

/** A note the model wants to write. It is written exactly like this after the user approves it. */
export interface PreparedNote {
  name: string;
  content: string;
  replaces: boolean;
}

/** Names and sizes in one folder of the workspace. */
export function listFiles(workspace: Workspace, path: string): { name: string; count: number; text: string } {
  const folder = workspace.resolve(path);
  if (!folder.exists) throw new ToolError(`There is no folder called ${folder.name}`);
  if (!statSync(folder.full).isDirectory()) throw new ToolError(`${folder.name} is a file, not a folder. Use read_file to read it`);

  const entries = readdirSync(folder.full, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const lines = entries.slice(0, MAX_LISTED).map((entry) => {
    if (entry.isDirectory()) return `${entry.name}/ (folder)`;
    if (entry.isSymbolicLink()) return `${entry.name} (link)`;
    return `${entry.name} (${sizeOf(join(folder.full, entry.name))})`;
  });
  if (entries.length > MAX_LISTED) lines.push(`... and ${entries.length - MAX_LISTED} more`);
  return { name: folder.name, count: entries.length, text: lines.join('\n') || 'This folder is empty' };
}

/** The notes and text files at the top of the workspace folder. */
export function noteNames(workspace: Workspace): string[] {
  const entries = readdirSync(workspace.resolve('').full, { withFileTypes: true });
  return entries.filter((entry) => entry.isFile() && NOTE_TYPES.includes(extname(entry.name).toLowerCase())).map((entry) => entry.name);
}

export function readTextFile(workspace: Workspace, path: string): { name: string; text: string; shortened: boolean } {
  const file = workspace.resolve(path);
  if (!file.exists) throw new ToolError(`There is no file called ${file.name}`);
  const stats = statSync(file.full);
  if (stats.isDirectory()) throw new ToolError(`${file.name} is a folder. Use list_files to look inside`);
  if (!stats.isFile()) throw new ToolError(`${file.name} is not a normal file`);

  const bytes = Buffer.alloc(Math.min(stats.size, MAX_READ_BYTES));
  const handle = openSync(file.full, 'r');
  let length = 0;
  try {
    for (let read = -1; read !== 0 && length < bytes.length; length += read) {
      read = readSync(handle, bytes, length, bytes.length - length, length);
    }
  } finally {
    closeSync(handle);
  }
  const text = decode(bytes.subarray(0, length), length < stats.size);
  if (text === null) throw new ToolError(`${file.name} is not a text file`);

  const shortened = length < stats.size || text.length > MAX_READ_CHARS;
  const shown = text.slice(0, MAX_READ_CHARS);
  return {
    name: file.name,
    shortened,
    text: shortened ? `${shown}\n\n[The file is longer. Only the first ${shown.length} characters are shown.]` : shown,
  };
}

/** Checks a note before the user is asked about it. Nothing is written yet. */
export function prepareNote(workspace: Workspace, path: string, content: string): PreparedNote {
  const file = workspace.resolve(path);
  if (!NOTE_TYPES.includes(extname(file.name).toLowerCase())) throw new ToolError('Only .md and .txt files can be written');
  if (content.length > MAX_NOTE_CHARS) throw new ToolError(`A note can have at most ${MAX_NOTE_CHARS} characters`);
  if (content.includes('\0')) throw new ToolError('A note can only contain text');
  if (file.exists && !statSync(file.full).isFile()) throw new ToolError(`${file.name} is a folder, not a file`);
  return { name: file.name, content, replaces: file.exists };
}

/** Writes an approved note. The path is checked again, because time has passed since it was prepared. */
export function writeNote(workspace: Workspace, note: PreparedNote): void {
  const file = workspace.resolve(note.name);
  if (file.exists !== note.replaces) {
    throw new ToolError(`${note.name} ${file.exists ? 'was created' : 'was deleted'} after the approval was asked, so nothing was written`);
  }
  const folder = dirname(file.full);
  // Written next to the target and then renamed, so a crash never leaves half a note, and a hard link to a
  // file outside the workspace is replaced instead of followed.
  const temporary = join(folder, `.ownstream-${randomUUID()}.tmp`);
  try {
    mkdirSync(folder, { recursive: true });
    // Creating the folders took a moment too: the place must still be the one that was checked.
    if (workspace.resolve(note.name).full !== file.full) throw new ToolError('The folder changed while the note was written, so it was refused');
    writeFileSync(temporary, note.content, { encoding: 'utf8', flag: 'wx' });
    renameSync(temporary, file.full);
  } catch (err) {
    rmSync(temporary, { force: true });
    if (err instanceof ToolError) throw err;
    throw new ToolError(`${note.name} could not be written. The file may be open in another program or read only`);
  }
}

/** Text in UTF-8 or UTF-16 (older Notepad files), or null for anything else. */
function decode(bytes: Buffer, cutOff: boolean): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes.includes(0)) return null;
  try {
    // With stream: true a character that was cut in half at the end is left out instead of refused.
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: cutOff });
  } catch {
    return null;
  }
}

function sizeOf(path: string): string {
  try {
    const bytes = statSync(path).size;
    if (bytes < 1024) return `${bytes} bytes`;
    return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  } catch {
    return 'size unknown';
  }
}
