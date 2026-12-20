import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostController, HostControllerDeps } from '../../src/core/host-controller';
import type { HostEvent } from '../../src/core/host-state';
import type { SystemActions } from '../../src/core/launcher';
import { DEFAULT_PREFERENCES, savePreferences } from '../../src/core/preferences';
import { SqliteStore } from '../../src/core/store';
import { MemoryVault } from '../../src/test-vaults';
import { FakeOllama } from './fake-ollama';
import { FakeServer } from './fake-server';

/** Waits until something becomes true. Fails with a readable message. */
export async function until(check: () => boolean, what: string, timeoutMs = 30_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > end) throw new Error(`Waited too long for ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

export function tempFolder(prefix = 'ownstream-host-'): string {
  return realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
}

/** The number of every program that is started. */
export const PROGRAM = 500;

/** Writes down what would have been started. */
export class RecordingSystem implements SystemActions {
  readonly launches: { how: string; target: string; folder?: string }[] = [];
  readonly exits: ((code: number | null) => void)[] = [];
  missing = false;
  fail = false;

  async openExternal(url: string): Promise<void> {
    if (this.fail) throw new Error('no program');
    this.launches.push({ how: 'link', target: url });
  }

  async openPath(path: string): Promise<string> {
    this.launches.push({ how: 'shortcut', target: path });
    return this.fail ? 'failed' : '';
  }

  async startProgram(file: string, folder: string) {
    if (this.fail) throw new Error('EACCES');
    this.launches.push({ how: 'program', target: file, folder });
    return { pid: PROGRAM, exited: new Promise<number | null>((done) => this.exits.push(done)) };
  }

  async runCommand(command: string) {
    this.launches.push({ how: 'command', target: command });
    return { pid: PROGRAM, exited: Promise.resolve(this.fail ? 1 : 0) };
  }

  fileExists(): boolean {
    return !this.missing;
  }
}

export interface TestHost {
  server: FakeServer;
  ollama: FakeOllama;
  controller: HostController;
  store: SqliteStore;
  vault: MemoryVault;
  system: RecordingSystem;
  events: HostEvent[];
  workspace: string;
  dataDir: string;
  idle: { seconds: number };
  stop(): Promise<void>;
}

/** The whole host with a real socket, real encryption, a real database file and fake neighbours. */
export async function startHost(
  options: { paired?: boolean; connect?: boolean; prepare?: (parts: { server: FakeServer; ollama: FakeOllama; store: SqliteStore }) => void } & Partial<HostControllerDeps> = {},
): Promise<TestHost> {
  const { paired = true, connect = paired, prepare, ...overrides } = options;
  const server = await FakeServer.start();
  const ollama = await FakeOllama.start();
  const folder = tempFolder();
  const dataDir = join(folder, 'data');
  const workspace = join(folder, 'workspace');
  mkdirSync(workspace);
  const store = new SqliteStore(join(dataDir, 'ownstream.db'));
  // Most tests open a session without a game, which the app refuses unless the person at the PC allowed it.
  savePreferences(store, { ...DEFAULT_PREFERENCES, shareDesktop: true });
  prepare?.({ server, ollama, store });
  const vault = new MemoryVault(paired ? server.token : null);
  const system = new RecordingSystem();
  const events: HostEvent[] = [];
  const idle = { seconds: 0 };
  const controller = new HostController({
    config: { serverUrl: server.url, ollamaUrl: ollama.url, defaultModel: 'qwen2.5:3b', dataDir },
    hostName: 'Desk PC',
    hostOs: 'Windows 11',
    store,
    vault,
    stats: { read: async () => ({ cpu: 12.5, gpu: null, ram: 40 }) },
    system,
    idleSeconds: () => idle.seconds,
    checkWorkspace: () => null,
    onEvent: (event) => events.push(event),
    ...overrides,
    timings: {
      retryDelaysMs: [30, 60],
      heartbeatMs: 100,
      ackTimeoutMs: 1_000,
      pairingRetryDelaysMs: [20],
      outboxRetryMs: 40,
      statusRetryMs: 40,
      sessionGraceMs: 100,
      watchTickMs: 5,
      idleCheckMs: 20,
      ...overrides.timings,
    },
  });
  const host: TestHost = {
    server,
    ollama,
    controller,
    store,
    vault,
    system,
    events,
    workspace,
    dataDir,
    idle,
    stop: async () => {
      await controller.stop();
      await server.stop();
      await ollama.stop();
      store.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
  await controller.start();
  if (connect) await until(() => server.host !== null && controller.state.server === 'connected', 'the host to connect');
  return host;
}

/** The latest open question of one kind. */
export async function question(host: TestHost, kind: 'session' | 'program' | 'agent') {
  await until(() => host.controller.state.approvals.some((a) => a.kind === kind), `a question about a ${kind}`);
  return host.controller.state.approvals.find((a) => a.kind === kind)!;
}
