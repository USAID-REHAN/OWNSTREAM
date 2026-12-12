import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { FORMAT_NOTES_SCRIPT } from './format-notes';
import { isInside, ToolError } from './workspace';

/** One entry of approved_scripts/scripts.json. */
export interface ApprovedScript {
  name: string;
  file: string;
  args: string[];
  description: string;
}

export interface ScriptResult {
  exitCode: number | null;
  timedOut: boolean;
  output: string;
}

export const SCRIPT_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_CHARS = 8_000;
const LIST_FILE = 'scripts.json';

const SAMPLE: ApprovedScript[] = [
  {
    name: 'format_notes',
    file: 'format_notes.ps1',
    args: [],
    description: 'Removes spaces at the end of lines in all .md and .txt files of the workspace folder',
  },
];

/**
 * The scripts the agent may run (Implementation Plan section 12.4). The owner of the PC writes the list;
 * the model can only pick a name from it. The file and its arguments never come from the model or the website.
 */
export class ScriptLibrary {
  constructor(
    readonly folder: string,
    private readonly timeoutMs = SCRIPT_TIMEOUT_MS,
  ) {}

  /** Creates the folder with one working example the first time the app runs. */
  prepare(): void {
    mkdirSync(this.folder, { recursive: true });
    if (existsSync(join(this.folder, LIST_FILE))) return;
    writeFileSync(join(this.folder, 'format_notes.ps1'), FORMAT_NOTES_SCRIPT, 'utf8');
    writeFileSync(join(this.folder, LIST_FILE), `${JSON.stringify(SAMPLE, null, 2)}\n`, 'utf8');
  }

  /** Read again every time, so an edit of the list counts at once. Entries that are not valid are left out. */
  list(): ApprovedScript[] {
    let entries: unknown;
    try {
      entries = JSON.parse(readFileSync(join(this.folder, LIST_FILE), 'utf8').replace(/^\uFEFF/, ''));
    } catch {
      return [];
    }
    return Array.isArray(entries) ? entries.map(parseScript).filter((s): s is ApprovedScript => s !== null) : [];
  }

  /** Finds a script by its registered name and checks that its file is really inside the folder. */
  find(name: string): ApprovedScript & { path: string } {
    const script = this.list().find((s) => s.name === name);
    if (!script) throw new ToolError('This script is not in the list of approved scripts');
    let path: string;
    try {
      path = realpathSync.native(join(this.folder, script.file));
      if (!isInside(path, realpathSync.native(this.folder)) || !statSync(path).isFile()) throw new Error('outside');
    } catch {
      throw new ToolError(`The file of the script ${script.name} is not in the approved_scripts folder`);
    }
    if (!commandFor(path, [])) throw new ToolError(`The file type of the script ${script.name} is not supported. Use a .ps1 or .exe file`);
    return { ...script, path };
  }

  /** Runs a script in the workspace folder, without a shell. */
  run(script: ApprovedScript & { path: string }, workspace: string, signal: AbortSignal): Promise<ScriptResult> {
    const command = commandFor(script.path, script.args);
    if (!command) return Promise.reject(new ToolError('The file type of this script is not supported'));
    return new Promise((resolve, reject) => {
      const child = spawn(command.file, command.args, {
        cwd: workspace,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
      let output = '';
      let timedOut = false;
      const collect = (data: Buffer) => {
        if (output.length <= MAX_OUTPUT_CHARS) output += data.toString('utf8');
      };
      child.stdout.on('data', collect);
      child.stderr.on('data', collect);

      const kill = () => child.pid && killTree(child.pid);
      const timer = setTimeout(() => {
        timedOut = true;
        kill();
      }, this.timeoutMs);
      signal.addEventListener('abort', kill, { once: true });
      const cleanUp = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', kill);
      };
      child.once('error', () => {
        cleanUp();
        reject(new ToolError(`The script ${script.name} could not be started`));
      });
      child.once('close', (exitCode) => {
        cleanUp();
        const text = output.trim();
        resolve({ exitCode, timedOut, output: text.length > MAX_OUTPUT_CHARS ? `${text.slice(0, MAX_OUTPUT_CHARS)}\n[The output was longer]` : text });
      });
    });
  }
}

function parseScript(value: unknown): ApprovedScript | null {
  if (typeof value !== 'object' || value === null) return null;
  const { name, file, args = [], description = '' } = value as Record<string, unknown>;
  if (typeof name !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(name) || typeof file !== 'string' || !file) return null;
  if (!Array.isArray(args) || !args.every((a): a is string => typeof a === 'string') || typeof description !== 'string') return null;
  return { name, file, args, description };
}

/**
 * The program that runs a script file. The full path of PowerShell is used, because a file called
 * powershell.exe in the workspace folder must never be picked up instead.
 */
function commandFor(path: string, args: string[]): { file: string; args: string[] } | null {
  const type = extname(path).toLowerCase();
  if (process.platform === 'win32') {
    if (type === '.exe') return { file: path, args };
    if (type !== '.ps1') return null;
    const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return { file: powershell, args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path, ...args] };
  }
  // The app is for Windows; shell scripts let the tests run on other systems too.
  return type === '.sh' ? { file: '/bin/sh', args: [path, ...args] } : null;
}

/** Ends a script together with everything it started. */
function killTree(pid: number): void {
  if (process.platform === 'win32') {
    const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
    spawn(taskkill, ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => undefined);
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // It ended by itself in the meantime.
  }
}
