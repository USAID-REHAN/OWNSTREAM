import { spawn } from 'node:child_process';
import { hostname, version as osVersion } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { loadConfig } from './core/config';
import { folderOfGame, placesOnThisPc } from './core/games/game-finder';
import { HostController } from './core/host-controller';
import { parseCommand } from './core/host-state';
import { nodeSystemActions, SystemActions } from './core/launcher';
import { StatsReader } from './core/stats';
import { SqliteStore } from './core/store';
import type { Desktop } from './core/desktop';
import type { StreamEngineFactory } from './core/stream-engine';
import { MemoryVault, PlainFileVault } from './test-vaults';

/**
 * The host without its window, for automated end to end tests. Not part of the installer.
 * It prints one JSON object per line for everything that happens and reads one JSON command per line:
 *   {"cmd":"mode","mode":"streaming"}   {"cmd":"approve","id":"..."}   {"cmd":"reject","id":"..."}
 *   {"cmd":"pause"}   {"cmd":"resume"}   {"cmd":"end_session"}   {"cmd":"unpair"}   {"cmd":"new_code"}
 *   {"cmd":"download_model"}   {"cmd":"forget_program","id":1}
 *   {"cmd":"lock","password":"..."}   {"cmd":"unlock","password":"..."}   without covering the screen
 *   {"cmd":"idle","seconds":600}   pretends nobody touched the PC for that long
 *   {"cmd":"state"}                prints the current state
 *   {"cmd":"quit"}
 * Tokens, chat text, prompts and file contents are never printed.
 */

export function print(line: object): void {
  process.stdout.write(`${JSON.stringify(line)}\n`);
}

/** Prints what would have been started instead of starting it. */
const recorder: SystemActions = {
  openExternal: async (url) => print({ event: 'launch', how: 'link', target: url }),
  startProgram: async (file, folder) => {
    print({ event: 'launch', how: 'program', target: file, folder });
    return { pid: null, exited: new Promise(() => undefined) };
  },
  runCommand: async (command) => {
    print({ event: 'launch', how: 'command', target: command });
    return { pid: null, exited: Promise.resolve(0) };
  },
  fileExists: nodeSystemActions.fileExists,
  realPath: nodeSystemActions.realPath,
};

/** Without Electron, Windows itself is asked to open links. */
const real: SystemActions = {
  ...nodeSystemActions,
  openExternal: (url) => started('rundll32.exe', ['url.dll,FileProtocolHandler', url]),
};

function started(file: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

/** What the streaming test puts in, because it runs in Electron and on Windows. */
export interface HeadlessParts {
  streamEngine?: StreamEngineFactory;
  desktop?: Desktop;
  /** Starts a stand-in for the game of the library. */
  startProgram?: SystemActions['startProgram'];
}

async function main({ streamEngine, desktop, startProgram }: HeadlessParts): Promise<void> {
  const dataDir = process.env.OWNSTREAM_DATA_DIR?.trim();
  if (!dataDir) throw new Error('Set OWNSTREAM_DATA_DIR to an empty folder for this test run');
  const config = loadConfig(process.env, { packaged: false, dataDir });
  const store = new SqliteStore(join(config.dataDir, 'ownstream.db'));
  // "file" keeps the token readable on disk, so a test can restart the host and stay paired.
  const vault = process.env.OWNSTREAM_TEST_VAULT === 'file' ? new PlainFileVault(join(config.dataDir, 'test-token.txt')) : new MemoryVault();
  const lockVault = process.env.OWNSTREAM_TEST_VAULT === 'file' ? new PlainFileVault(join(config.dataDir, 'test-lock.txt')) : new MemoryVault();
  let idleSeconds = 0;

  const controller = new HostController({
    config,
    hostName: process.env.OWNSTREAM_HOST_NAME?.slice(0, 60) || hostname().slice(0, 60),
    hostOs: osVersion().slice(0, 60),
    store,
    vault,
    lockVault,
    lockScreen: { cover: async () => null, uncover: () => undefined },
    stats: new StatsReader(),
    system: { ...(process.env.OWNSTREAM_FAKE_LAUNCH === '1' ? recorder : real), ...(startProgram ? { startProgram } : {}) },
    idleSeconds: () => idleSeconds,
    streamEngine,
    desktop,
    // Only this test program reads it. The installed app has no way to choose another folder.
    agentFolder: process.env.OWNSTREAM_TEST_AGENT_FOLDER?.trim() || `${config.dataDir}-agent`,
    gamePlaces: async (own) => placesOnThisPc([...own, ...(process.env.OWNSTREAM_TEST_GAMES ? [process.env.OWNSTREAM_TEST_GAMES] : [])]),
    gameFolder: async (game) => folderOfGame(game, { steam: null, epicManifests: null }),
    onEvent: print,
  });

  let stopping = false;
  const quit = async () => {
    if (stopping) return;
    stopping = true;
    await controller.stop();
    store.close();
    process.stdout.write(`${JSON.stringify({ event: 'stopped' })}\n`, () => process.exit(0));
  };

  const run = async (value: unknown) => {
    const { cmd, seconds } = (typeof value === 'object' && value !== null ? value : {}) as { cmd?: unknown; seconds?: unknown };
    if (cmd === 'quit') return quit();
    if (cmd === 'state') return print({ event: 'state', ...summary(controller) });
    if (cmd === 'idle' && typeof seconds === 'number') {
      idleSeconds = seconds;
      return print({ event: 'command', cmd, ok: true });
    }
    const command = parseCommand(value);
    const problem = command ? await controller.run(command) : 'Unknown command';
    print({ event: 'command', cmd: typeof cmd === 'string' ? cmd : null, ok: problem === null, ...(problem ? { error: problem } : {}) });
  };

  // When the input closes, the test that started this process is gone and nobody will send "quit".
  if (process.channel) {
    // Electron has no standard input on Windows, so its commands come as messages of the parent process.
    process.on('message', (value) => void run(value));
    process.on('disconnect', () => void quit());
  } else {
    const input = createInterface({ input: process.stdin });
    input.on('line', (line) => {
      if (!line.trim()) return;
      let value: unknown = null;
      try {
        value = JSON.parse(line);
      } catch {
        // Answered as an unknown command below.
      }
      void run(value);
    });
    input.on('close', () => void quit());
  }
  process.on('SIGINT', () => void quit());
  process.on('SIGTERM', () => void quit());

  print({ event: 'ready', server: config.serverUrl, ollama: config.ollamaUrl, model: config.defaultModel, dataDir: config.dataDir });
  await controller.start();
}

/** The state without anything that could hold a secret, a note or a prompt. */
function summary(controller: HostController) {
  const { view, server, mode, switchingTo, pairing, device, browsers, approvals, session, agent, ollama, programs, lock } = controller.state;
  return {
    view,
    server,
    mode,
    switchingTo,
    code: pairing.code,
    device,
    safetyCodes: browsers.map((b) => b.safetyCode),
    approvals: approvals.map(({ id, kind, title }) => ({ id, kind, title })),
    session,
    agent: agent && { taskId: agent.taskId, status: agent.status, steps: agent.steps },
    ollama: { state: ollama.state, modelInstalled: ollama.modelInstalled },
    programs,
    lock,
  };
}

export function runHeadless(parts: HeadlessParts = {}): void {
  main(parts).catch((err: Error) => {
    print({ event: 'fatal', message: err.message });
    process.exit(1);
  });
}
