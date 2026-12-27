// The real host app without its window, controlled over standard input (see apps/host/src/headless.ts).
import { mkdtempSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { run, waitFor } from './stack.mjs';

export const newDataDir = () => mkdtempSync(join(tmpdir(), 'ownstream-host-'));

/** With streaming it runs in Electron, which is needed to capture the screen. Remote input is printed, not carried out. */
export async function startHost({ serverUrl, ollamaUrl, dataDir, name = 'Home gaming PC', streaming = false, games = dirname(process.execPath) }) {
  // Stands in for D:\\OWNSTREAM-LINKWORK, so a test never touches the real one.
  const agentFolder = realpathSync.native(mkdtempSync(join(tmpdir(), 'ownstream-agent-')));
  const [executable, script] = streaming ? [createRequire(import.meta.url)('electron'), 'headless-stream.js'] : [process.execPath, 'headless.js'];
  const program = run('host', executable, [`apps/host/dist/${script}`], {
    env: { OWNSTREAM_SERVER_URL: serverUrl, OLLAMA_URL: ollamaUrl, OWNSTREAM_DATA_DIR: dataDir, OWNSTREAM_TEST_AGENT_FOLDER: agentFolder, OWNSTREAM_TEST_GAMES: games, OWNSTREAM_HOST_NAME: name, OWNSTREAM_FAKE_LAUNCH: '1', OWNSTREAM_TEST_VAULT: 'file' },
    stdio: ['pipe', 'pipe', 'pipe', ...(streaming ? ['ipc'] : [])],
  });
  const events = [];
  let rest = '';
  program.child.stdout.on('data', (data) => {
    const lines = (rest + data).split('\n');
    rest = lines.pop();
    for (const line of lines) if (line.startsWith('{')) events.push(JSON.parse(line));
  });
  const command = (value) => (streaming ? program.child.send(value) : program.child.stdin.write(`${JSON.stringify(value)}\n`));

  return {
    events,
    dataDir,
    agentFolder,
    pid: program.child.pid,
    command,
    output: program.output,
    /** The next event that fits, counted from the moment of the call, or from an earlier events.length. */
    waitForEvent: (what, fits, from = 0, timeoutMs = 30_000) =>
      waitFor(`the host event "${what}"`, () => events.slice(from).find(fits), timeoutMs).catch((error) => {
        throw new Error(`${error.message}\n${program.output().slice(-3_000)}`);
      }),
    async state() {
      const from = events.length;
      command({ cmd: 'state' });
      return waitFor('the host state', () => events.slice(from).find((e) => e.event === 'state'));
    },
    async stop() {
      command({ cmd: 'quit' });
      await waitFor('the host to stop', () => program.child.exitCode !== null, 10_000).catch(() => program.stop());
    },
  };
}
