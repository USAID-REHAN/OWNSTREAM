import { lstatSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import type { AgentRefusal } from '@ownstream/shared';

/** A refused or failed tool call. The message goes to the log and to the model. */
export class ToolError extends Error {}

/** The agent asked for something it may never do. The server hears about it, so it is in the user's history. */
export class RefusedError extends ToolError {
  constructor(
    readonly reason: AgentRefusal,
    message: string,
  ) {
    super(message);
  }
}

export interface WorkspacePath {
  /** Inside the workspace folder, with forward slashes, for logs and the model. "." is the folder itself. */
  name: string;
  /** The real location on disk, with every link followed. */
  full: string;
  exists: boolean;
}

const MAX_PATH = 300;
const DEVICE_NAMES = /^(con|prn|aux|nul|conin\$|conout\$|clock\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])(\..*)?$/i;
const SYSTEM_FOLDERS = new Set(['windows', 'program files', 'program files (x86)', 'programdata', '$recycle.bin', 'system volume information', 'recovery']);

/**
 * The one folder an agent task may touch (Implementation Plan section 12.4). Every path the model asks
 * for goes through resolve(), and again right before a write, because a folder can be swapped for a link
 * while the user is still reading the approval.
 */
export class Workspace {
  private constructor(readonly root: string) {}

  /** Throws a ToolError when the folder does not exist or is a place the agent must not work in. */
  static open(folder: string, forbidden: readonly string[] = [], check = workspaceFolderError): Workspace {
    const problem = check(folder);
    if (problem) throw new ToolError(problem);
    let root: string;
    try {
      root = realpathSync.native(folder);
      if (!statSync(root).isDirectory()) throw new Error('not a folder');
    } catch {
      throw new ToolError('The workspace folder does not exist on this PC');
    }
    // The folder itself can be a link, so the place it leads to is checked as well.
    const realProblem = check(root);
    if (realProblem) throw new ToolError(realProblem);
    for (const place of forbidden) {
      const real = realOrNull(place);
      if (real && (isInside(real, root) || isInside(root, real))) {
        throw new ToolError('The agent may not work in the folder where Ownstream Host keeps its own files');
      }
    }
    return new Workspace(root);
  }

  /** Turns a path from the model into a real location, or throws a ToolError when it could leave the folder. */
  resolve(path: string): WorkspacePath {
    const parts = checkedParts(path);
    let full = this.root;
    for (const [i, part] of parts.entries()) {
      const next = join(full, part);
      if (!lstatOrNull(next)) {
        // Nothing here yet, so nothing below it can be a link either.
        return { name: parts.join('/'), full: join(full, ...parts.slice(i)), exists: false };
      }
      const real = realOrNull(next);
      if (!real) throw new ToolError(`${parts.join('/')} is a link that leads nowhere`);
      if (!isInside(real, this.root)) throw new RefusedError('path', 'This path is a link that leaves the workspace folder, so it was refused');
      full = real;
    }
    return { name: parts.join('/') || '.', full, exists: true };
  }
}

/** Checks the text of a path before the disk is touched. The same rules apply on every system. */
export function checkedParts(path: string): string[] {
  if (path.length > MAX_PATH) throw new ToolError('This path is too long');
  if (/^[\\/]/.test(path) || /^[A-Za-z]:/.test(path) || isAbsolute(path)) {
    throw new RefusedError('path', 'Only paths inside the workspace folder are allowed, such as notes/today.md');
  }
  const parts = path.split(/[\\/]+/).filter((p) => p !== '' && p !== '.');
  for (const part of parts) {
    if (part === '..') throw new RefusedError('path', 'A path with ".." could leave the workspace folder, so it was refused');
    if (part.includes(':')) throw new ToolError('A path must not contain ":"');
    if (hasForbiddenCharacter(part)) throw new ToolError('This path contains characters Windows does not allow');
    // Windows drops these, so "notes.md." and "notes.md" would be the same file under two names.
    if (/[. ]$/.test(part)) throw new ToolError('A file or folder name must not end with a dot or a space');
    if (DEVICE_NAMES.test(part)) throw new ToolError('This is a reserved Windows device name, not a file');
  }
  return parts;
}

function hasForbiddenCharacter(part: string): boolean {
  for (let i = 0; i < part.length; i++) if (part.charCodeAt(i) < 32 || part.charCodeAt(i) === 127) return true;
  return /[<>"|?*]/.test(part);
}

/** True when child is parent itself or somewhere below it. */
export function isInside(child: string, parent: string): boolean {
  const path = relative(parent, child);
  return path === '' || (!isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`));
}

/** The server refuses these folders too; the host checks again because it is the one that opens the files. */
export function workspaceFolderError(folder: string): string | null {
  if (!/^[A-Za-z]:\\/.test(folder)) return 'The workspace must be a full Windows folder path, such as D:\\Notes';
  const parts = folder.slice(3).split('\\').filter(Boolean);
  if (parts.length === 0) return 'The agent may not work on a whole drive';
  if (parts.some((p) => p === '.' || p === '..' || /[<>:"/|?*]/.test(p))) return 'The workspace folder path is not valid';
  if (SYSTEM_FOLDERS.has(parts[0].toLowerCase())) return `The agent may not work inside ${folder.slice(0, 3)}${parts[0]}`;
  if (parts.some((p) => p.toLowerCase() === 'appdata')) return 'The agent may not work inside AppData';
  return null;
}

function realOrNull(path: string): string | null {
  try {
    return realpathSync.native(path);
  } catch {
    return null;
  }
}

function lstatOrNull(path: string) {
  try {
    return lstatSync(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new ToolError('Windows did not allow access to this path');
  }
}
