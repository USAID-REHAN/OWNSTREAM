import { app, dialog, Notification, powerMonitor, shell } from 'electron';
import { existsSync } from 'node:fs';
import { hostname, version as osVersion } from 'node:os';
import { join } from 'node:path';
import { HostConfig, loadConfig } from '../core/config';
import { HostController } from '../core/host-controller';
import type { HostCommand } from '../core/host-state';
import { nodeSystemActions, SystemActions } from '../core/launcher';
import { StatsReader } from '../core/stats';
import { SqliteStore } from '../core/store';
import { atMost } from '../core/wait';
import { createStreamEngine } from '../stream/stream-engine';
import { SafeStorageVault } from './safe-storage-vault';
import { HostTray } from './tray';
import { HostWindow } from './window';
import type { ShellAction } from './window-api';

const APP_ID = 'pk.edu.au.ownstream.host';
const OLLAMA_DOWNLOAD_PAGE = 'https://ollama.com/download';
/** Windows starts the app with this after a login, so it goes straight to the tray. */
const HIDDEN = '--hidden';
const QUIT_MS = 5_000;
const FORCED_EXIT_MS = 3_000;

const assets = join(app.getAppPath(), 'assets');

/** Links and shortcuts are opened by Windows; programs are started by the core itself. */
const systemActions: SystemActions = {
  ...nodeSystemActions,
  openExternal: async (url) => {
    // Without this check Windows would show its own "look for an app" window on an empty PC.
    if (!app.getApplicationNameForProtocol(url)) throw new Error('No program opens this link');
    await shell.openExternal(url);
  },
  openPath: (path) => shell.openPath(path),
};

function readConfig(): HostConfig {
  const envFile = join(app.getAppPath(), '.env');
  if (!app.isPackaged && existsSync(envFile)) process.loadEnvFile(envFile);
  return loadConfig(process.env, { packaged: app.isPackaged, dataDir: app.getPath('userData') });
}

async function run(config: HostConfig): Promise<void> {
  const store = new SqliteStore(join(config.dataDir, 'ownstream.db'));
  let stopping = false;

  const controller = new HostController({
    config,
    hostName: hostname().slice(0, 60) || 'Windows PC',
    hostOs: osVersion().slice(0, 60),
    store,
    vault: new SafeStorageVault(join(config.dataDir, 'device-token.bin')),
    stats: new StatsReader(),
    system: systemActions,
    idleSeconds: () => powerMonitor.getSystemIdleTime(),
    streamEngine: createStreamEngine({ files: join(__dirname, 'stream'), log: (text) => console.log(text) }),
    onChange: (state) => {
      if (stopping) return;
      window.update();
      tray.update(state);
    },
    onAttention: (approval) => {
      window.demandAttention();
      notify(approval.title, approval.message);
    },
  });

  const command = (value: HostCommand) => controller.run(value);
  const window = new HostWindow(assets, {
    state: () => ({ ...controller.state, version: app.getVersion(), startWithWindows: startsWithWindows() }),
    command,
    shell: doShellAction,
  });
  const open = () => {
    window.show();
    controller.wake();
  };
  const tray = new HostTray(assets, { open, command: (value) => void command(value), quit: () => app.quit() });

  function notify(title: string, body: string): void {
    if (!Notification.isSupported()) return;
    const notification = new Notification({ title, body, icon: join(assets, 'icon.png') });
    notification.on('click', () => window.show());
    notification.show();
  }

  async function doShellAction(action: ShellAction): Promise<string | null> {
    switch (action.action) {
      case 'minimise':
        window.hide();
        return null;
      case 'get_ollama':
        await shell.openExternal(OLLAMA_DOWNLOAD_PAGE);
        return null;
      case 'open_scripts':
        return (await shell.openPath(controller.scripts.folder)) || null;
      case 'start_with_windows':
        if (!app.isPackaged) return 'This works only in the installed app';
        app.setLoginItemSettings({ openAtLogin: action.enabled, args: [HIDDEN] });
        window.update();
        return null;
    }
  }

  process.off('uncaughtException', logError);
  process.on('uncaughtException', (err) => {
    logError(err);
    if (!stopping) controller.noteUnexpectedError();
  });
  process.on('unhandledRejection', logError);

  app.on('second-instance', open);
  app.on('activate', open);
  powerMonitor.on('resume', () => controller.wake());
  app.on('before-quit', (event) => {
    window.allowClose();
    if (stopping) return;
    // The server has to hear that the session and the task ended, so quitting waits a moment for that.
    event.preventDefault();
    stopping = true;
    void atMost(QUIT_MS, controller.stop()).then(() => {
      tray.destroy();
      store.close();
      // quit() also saves the key of the encrypted token, exit() does not, so exit() is only the way out
      // when something holds quit() up. Otherwise the app would go on without a tray icon.
      app.quit();
      setTimeout(() => app.exit(0), FORCED_EXIT_MS);
    });
  });

  await controller.start();
  tray.update(controller.state);
  if (!process.argv.includes(HIDDEN)) window.show();
}

/** Only where it happened: the message of an error can hold a piece of the text that caused it. */
function logError(err: unknown): void {
  const { name = 'Error', stack = '' } = err instanceof Error ? err : {};
  const places = stack.split('\n').filter((line) => line.startsWith('    at '));
  console.error([`Unexpected ${name}`, ...places].join('\n'));
}

/** Null while the app runs from the source folder: Windows would start the bare Electron program. */
function startsWithWindows(): boolean | null {
  return app.isPackaged ? app.getLoginItemSettings({ args: [HIDDEN] }).openAtLogin : null;
}

// Without this Electron shows every unexpected error in a window that stops the whole app until somebody
// closes it. run() replaces it as soon as there is an activity log.
process.on('uncaughtException', logError);

// Tests give every copy of the app its own folder; the lock below is per folder.
if (process.env.OWNSTREAM_DATA_DIR) app.setPath('userData', process.env.OWNSTREAM_DATA_DIR);
app.setAppUserModelId(APP_ID);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // The window only hides when it is closed, so the app never ends because of that.
  app.on('window-all-closed', () => undefined);
  app
    .whenReady()
    .then(() => run(readConfig()))
    .catch((err: Error) => {
      dialog.showErrorBox('Ownstream Host could not start', err.message);
      app.exit(1);
    });
}
