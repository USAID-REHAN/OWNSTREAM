import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isElevated } from './elevation';
import { FORMAT_NOTES_SCRIPT } from './format-notes';
import { RefusedError, ToolError } from './workspace';

/** A script that is part of the app. */
export interface AppScript {
  name: string;
  description: string;
  body: string;
}

export interface ScriptResult {
  exitCode: number | null;
  timedOut: boolean;
  output: string;
}

export const SCRIPT_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_CHARS = 8_000;

/**
 * Everything the agent can run. A script can reach the whole PC, whatever folder it starts in, and no list of
 * forbidden words can change that. So only scripts that were read and tested with the app are here, and each
 * of them stays inside the folder it starts in. A new one is added in the code, never on the PC.
 */
export const APP_SCRIPTS: readonly AppScript[] = [
  {
    name: 'format_notes',
    description: 'Removes spaces at the end of lines in all .md and .txt files of the workspace folder',
    body: FORMAT_NOTES_SCRIPT,
  },
];

export interface ScriptOptions {
  /** Tests only: other scripts than those of the app. */
  scripts?: readonly AppScript[];
  timeoutMs?: number;
  elevated?: () => Promise<boolean>;
}

/** The scripts of the agent. The model can only pick a name; it never gives a file, a command or an argument. */
export class ScriptLibrary {
  private readonly scripts: readonly AppScript[];
  private readonly timeoutMs: number;
  private readonly elevated: () => Promise<boolean>;

  constructor(
    /** Where a script is written just before it runs. The agent cannot reach this folder. */
    private readonly folder: string,
    { scripts = APP_SCRIPTS, timeoutMs = SCRIPT_TIMEOUT_MS, elevated = isElevated }: ScriptOptions = {},
  ) {
    this.scripts = scripts;
    this.timeoutMs = timeoutMs;
    this.elevated = elevated;
  }

  list(): readonly AppScript[] {
    return this.scripts;
  }

  /** The script with this name, when it may run now. */
  async find(name: string): Promise<AppScript> {
    const script = this.scripts.find((s) => s.name === name);
    if (!script) throw new RefusedError('tool', 'Only the scripts that come with Ownstream Host can be run');
    if (await this.elevated()) {
      throw new RefusedError('tool', 'Ownstream Host runs with administrator rights, so no script is run. Start it again in the normal way');
    }
    return script;
  }

  /** Runs a script in the workspace folder, without a shell. */
  async run(script: AppScript, workspace: string, signal: AbortSignal): Promise<ScriptResult> {
    const command = commandFor(this.writeOut(script));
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

  /** Written again for every run, so a changed file on the disk is never what runs. */
  private writeOut(script: AppScript): string {
    const path = join(this.folder, `${script.name}.${process.platform === 'win32' ? 'ps1' : 'sh'}`);
    try {
      mkdirSync(this.folder, { recursive: true });
      rmSync(path, { force: true });
      writeFileSync(path, script.body, { encoding: 'utf8', flag: 'wx' });
    } catch {
      throw new ToolError(`The script ${script.name} could not be prepared`);
    }
    return path;
  }
}

/**
 * The program that runs a script file. The full path of PowerShell is used, because a file called
 * powershell.exe in the workspace folder must never be picked up instead.
 */
function commandFor(path: string): { file: string; args: string[] } {
  // The app is for Windows; shell scripts let the tests run on other systems too.
  if (process.platform !== 'win32') return { file: '/bin/sh', args: [path] };
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return { file: powershell, args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path] };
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
