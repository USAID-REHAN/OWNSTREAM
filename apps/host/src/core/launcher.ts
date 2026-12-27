import { LaunchType, SessionRequestPayload, launchTargetError } from '@ownstream/shared';
import { spawn } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { win32 } from 'node:path';
import { notAGame } from './games/only-games';

export type Game = NonNullable<SessionRequestPayload['game']>;

export interface StartedProgram {
  pid: number | null;
  /** Resolves with the exit code when the program ends. */
  exited: Promise<number | null>;
}

/**
 * The ways the host can start something on this PC. The Electron app uses the real ones; tests and the
 * headless shell can put a recorder in their place.
 */
export interface SystemActions {
  /** Opens a steam:// or Epic link. Throws an error with a plain message when no program handles it. */
  openExternal(url: string): Promise<void>;
  /** Starts a program that keeps running when this app closes. Throws when it cannot be started. */
  startProgram(file: string, folder: string, args?: string[]): Promise<StartedProgram>;
  /** Runs the program of a game with its options, through cmd. */
  runCommand(command: string): Promise<StartedProgram>;
  fileExists(path: string): boolean;
  /** Where a file or folder really is, with every link followed. Null when it is not there. */
  realPath(path: string): string | null;
}

/** A launch that did not work. The message is shown on the website. */
export class LaunchError extends Error {}

/** A command that fails at once (for example a typing mistake) ends within this time. */
const COMMAND_CHECK_MS = 1_500;

/** Starts the game of a session (Implementation Plan section 10.7). */
export class Launcher {
  constructor(
    private readonly system: SystemActions,
    /** The folders that hold games on this PC. */
    private readonly gameFolders: () => Promise<string[]>,
  ) {}

  /**
   * A store link can only open a game in Steam or Epic. Everything else starts a file on this PC, so
   * the person at the PC has to allow each one once.
   */
  needsPermission(game: Pick<Game, 'launch'>): boolean {
    return game.launch === 'exe' || game.launch === 'command';
  }

  /** Returns a reason in plain words when the game cannot be started, or null. Nothing is started yet. */
  async check({ launch, launchTarget }: Pick<Game, 'launch' | 'launchTarget'>): Promise<string | null> {
    if (launchTargetError(launch, launchTarget)) return 'The launch target of this game is not valid';
    if (launch === 'exe' && !this.system.fileExists(launchTarget)) return 'The file of this game does not exist on the PC. Check its path in the library';
    return notAGame(launch, launchTarget, await this.gameFolders(), (path) => this.system.realPath(path));
  }

  /** Tells whether a running program is a game. The folders are looked up only once, because this is asked every second. */
  async gameCheck(): Promise<(path: string) => boolean> {
    const folders = await this.gameFolders();
    const known = new Map<string, boolean>();
    return (path) => {
      const answer = known.get(path) ?? notAGame('exe', path, folders, (file) => this.system.realPath(file)) === null;
      known.set(path, answer);
      return answer;
    };
  }

  /**
   * Starts the game. Returns the program when the app started one itself; Steam and Epic start the game
   * themselves, so for those it is null.
   */
  async launch(game: Game): Promise<StartedProgram | null> {
    const problem = await this.check(game);
    if (problem) throw new LaunchError(problem);
    const starters: Record<LaunchType, () => Promise<StartedProgram | null>> = {
      steam: () => this.openLink(game.launchTarget, 'Steam'),
      epic: () => this.openLink(game.launchTarget, 'The Epic Games Launcher'),
      exe: () => this.startProgram(game.launchTarget),
      command: () => this.runCommand(game.launchTarget),
    };
    return starters[game.launch]();
  }

  private async openLink(link: string, program: string): Promise<null> {
    try {
      await this.system.openExternal(link);
      return null;
    } catch {
      throw new LaunchError(`${program} could not be opened on the PC. Check that it is installed`);
    }
  }

  private async startProgram(path: string): Promise<StartedProgram> {
    try {
      return await this.system.startProgram(path, win32.dirname(path));
    } catch {
      throw new LaunchError('Windows could not start this game. It may need administrator rights');
    }
  }

  private async runCommand(command: string): Promise<StartedProgram> {
    let started: StartedProgram;
    try {
      started = await this.system.runCommand(command);
    } catch {
      throw new LaunchError('Windows could not run this command');
    }
    const code = await Promise.race([started.exited, new Promise<undefined>((r) => setTimeout(r, COMMAND_CHECK_MS))]);
    if (code) throw new LaunchError(`The command ended with an error (code ${code})`);
    return started;
  }
}

/** The parts that work without Electron. The Electron app and the headless shell add the other one. */
export const nodeSystemActions: Pick<SystemActions, 'startProgram' | 'runCommand' | 'fileExists' | 'realPath'> = {
  startProgram: (file, folder, args = []) => start(file, args, { cwd: folder }),
  // Only the form that launchTargetError allows comes here: one program and its options.
  runCommand: (command) =>
    start(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${command}"`], {
      cwd: homedir(),
      windowsVerbatimArguments: true,
      windowsHide: true,
    }),
  fileExists: existsSync,
  realPath: (path) => {
    try {
      return realpathSync.native(path);
    } catch {
      return null;
    }
  },
};

function start(
  file: string,
  args: string[],
  options: { cwd: string; windowsVerbatimArguments?: boolean; windowsHide?: boolean },
): Promise<StartedProgram> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { ...options, detached: true, stdio: 'ignore', shell: false });
    const exited = new Promise<number | null>((done) => child.once('exit', done));
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve({ pid: child.pid ?? null, exited });
    });
  });
}
