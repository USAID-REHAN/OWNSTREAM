import { LaunchType, SessionRequestPayload, launchTargetError } from '@ownstream/shared';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { win32 } from 'node:path';

export type Game = NonNullable<SessionRequestPayload['game']>;

export interface StartedProgram {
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
  /** Opens a shortcut. Returns an error text, or an empty string. */
  openPath(path: string): Promise<string>;
  /** Starts a program that keeps running when this app closes. Throws when it cannot be started. */
  startProgram(file: string, folder: string): Promise<StartedProgram>;
  /** Runs a command line the user saved, through cmd. */
  runCommand(command: string): Promise<StartedProgram>;
  fileExists(path: string): boolean;
}

/** A launch that did not work. The message is shown on the website. */
export class LaunchError extends Error {}

/** A command that fails at once (for example a typing mistake) ends within this time. */
const COMMAND_CHECK_MS = 1_500;

/** Starts the game of a session (Implementation Plan section 10.7). */
export class Launcher {
  constructor(private readonly system: SystemActions) {}

  /**
   * A store link can only open a game in Steam or Epic. Everything else starts a file on this PC, so
   * the person at the PC has to allow each one once. An Epic target can be a file path too.
   */
  needsPermission(game: Game): boolean {
    return game.launch === 'exe' || game.launch === 'command' || (game.launch === 'epic' && !isEpicLink(game.launchTarget));
  }

  /** Returns a reason in plain words when the game cannot be started, or null. Nothing is started yet. */
  check(game: Game): string | null {
    if (launchTargetError(game.launch, game.launchTarget)) return 'The launch target of this game is not valid';
    const isFile = game.launch === 'exe' || (game.launch === 'epic' && !isEpicLink(game.launchTarget));
    if (isFile && !this.system.fileExists(game.launchTarget)) return 'The file of this game does not exist on the PC. Check its path in the library';
    return null;
  }

  /**
   * Starts the game. Returns the program when it was started directly, so the session can end with it;
   * Steam and Epic start the game themselves, so for those it is null.
   */
  async launch(game: Game): Promise<StartedProgram | null> {
    const problem = this.check(game);
    if (problem) throw new LaunchError(problem);
    const starters: Record<LaunchType, () => Promise<StartedProgram | null>> = {
      steam: () => this.openLink(game.launchTarget, 'Steam'),
      epic: () => (isEpicLink(game.launchTarget) ? this.openLink(game.launchTarget, 'The Epic Games Launcher') : this.openShortcut(game.launchTarget)),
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

  private async openShortcut(path: string): Promise<null> {
    if (await this.system.openPath(path)) throw new LaunchError('Windows could not open the shortcut of this game');
    return null;
  }

  private async startProgram(path: string): Promise<StartedProgram> {
    try {
      return await this.system.startProgram(path, win32.dirname(path));
    } catch {
      throw new LaunchError('Windows could not start this game. It may need administrator rights');
    }
  }

  private async runCommand(command: string): Promise<null> {
    let started: StartedProgram;
    try {
      started = await this.system.runCommand(command);
    } catch {
      throw new LaunchError('Windows could not run this command');
    }
    const code = await Promise.race([started.exited, new Promise<undefined>((r) => setTimeout(r, COMMAND_CHECK_MS))]);
    if (code) throw new LaunchError(`The command ended with an error (code ${code})`);
    // A command often only starts something else, so its end says nothing about the game.
    return null;
  }
}

function isEpicLink(target: string): boolean {
  return target.startsWith('com.epicgames.launcher://');
}

/** The parts that work without Electron. The Electron app and the headless shell add the other two. */
export const nodeSystemActions: Pick<SystemActions, 'startProgram' | 'runCommand' | 'fileExists'> = {
  startProgram: (file, folder) => start(file, [], { cwd: folder }),
  // The command line is the user's own, so it goes to cmd exactly as it was saved.
  runCommand: (command) =>
    start(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${command}"`], {
      cwd: homedir(),
      windowsVerbatimArguments: true,
      windowsHide: true,
    }),
  fileExists: existsSync,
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
      resolve({ exited });
    });
  });
}
