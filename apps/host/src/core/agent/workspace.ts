import { lstatSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { AGENT_FOLDER, AgentRefusal } from '@ownstream/shared';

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

/**
 * The one folder an agent task may touch (Implementation Plan section 12.4). Every path the model asks
 * for goes through resolve(), and again right before a write, because a folder can be swapped for a link
 * while the user is still reading the approval.
 */
export class Workspace {
  private constructor(readonly root: string) {}

  /** Opens the agent folder, and makes it when it is missing. Throws a ToolError when it cannot be used safely. */
  static open(folder: string, forbidden: readonly string[] = []): Workspace {
    let root: string;
    try {
      // Not recursive: a missing drive must be an error, and nothing else is ever created.
      if (!lstatOrNull(folder)) mkdirSync(folder);
      root = realpathSync.native(folder);
      if (!statSync(root).isDirectory()) throw new Error('not a folder');
    } catch {
      throw new ToolError(`The agent folder ${folder} does not exist on this PC and could not be created`);
    }
    // A link or a mapped drive could lead anywhere, so the folder has to be where its name says.
    if (root.toLowerCase() !== folder.replace(/[\\/]$/, '').toLowerCase()) throw new ToolError(`${folder} is a link to another place, so the agent may not use it`);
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
    // The folder could have been swapped for a link since the task started, for example during an approval.
    if (realOrNull(this.root) !== this.root) throw new RefusedError('path', 'The agent folder was moved or replaced, so this step was refused');
    const parts = checkedParts(this.withoutRoot(path));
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

  /** People type the full path into a task and the model repeats it. Below the agent folder that is fine. */
  private withoutRoot(path: string): string {
    const text = path.replaceAll('/', '\\').toLowerCase();
    for (const root of [AGENT_FOLDER, this.root]) {
      const start = root.replaceAll('/', '\\').toLowerCase();
      if (text === start || text.startsWith(`${start}\\`)) return path.slice(root.length + 1);
    }
    return path;
  }
}

/** Checks the text of a path before the disk is touched. The same rules apply on every system. */
export function checkedParts(path: string): string[] {
  if (path.length > MAX_PATH) throw new ToolError('This path is too long');
  if (/^[\\/]/.test(path) || /^[A-Za-z]:/.test(path) || isAbsolute(path)) {
    throw new RefusedError('path', 'Only files inside the workspace folder are allowed. Use the name of the file, without a drive in front');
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
