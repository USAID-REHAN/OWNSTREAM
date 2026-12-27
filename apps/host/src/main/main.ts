import { app, dialog, Notification, powerMonitor, powerSaveBlocker, shell } from 'electron';
import { existsSync } from 'node:fs';
import { hostname, version as osVersion } from 'node:os';
import { join } from 'node:path';
import { HostConfig, loadConfig, PRODUCTION_SERVER_URL } from '../core/config';
import { CoverCache } from '../core/games/covers';
import { findGames, folderOfGame, gameFromFile, placesOnThisPc } from '../core/games/game-finder';
import { HostController } from '../core/host-controller';
import type { HostCommand, HostState } from '../core/host-state';
import { nodeSystemActions, SystemActions } from '../core/launcher';
import { StatsReader } from '../core/stats';
import type { Desktop } from '../core/desktop';
import { SqliteStore } from '../core/store';
import { atMost } from '../core/wait';
import { ollamaOnThisPc } from '../core/ollama-program';
import { createStreamEngine, useFastCapture } from '../stream/stream-engine';
import { windowsDesktop } from '../stream/windows-desktop';
import { LockWindows } from './lock-windows';
import { SafeStorageVault } from './safe-storage-vault';
import { HostTray } from './tray';
import { HostWindow } from './window';
import type { HostAnswers, HostQuery, ShellAction } from './window-api';

const APP_ID = 'pk.edu.au.ownstream.host';
const OLLAMA_DOWNLOAD_PAGE = 'https://ollama.com/download';
const WEBSITE = 'https://ownstream-7v2p.onrender.com';
const DEVELOPMENT_WEBSITE = 'http://localhost:5173';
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
};

function readConfig(): HostConfig {
  const envFile = join(app.getAppPath(), '.env');
  if (!app.isPackaged && existsSync(envFile)) process.loadEnvFile(envFile);
  return loadConfig(process.env, { packaged: app.isPackaged, dataDir: app.getPath('userData') });
}

async function run(config: HostConfig): Promise<void> {
  const store = new SqliteStore(join(config.dataDir, 'ownstream.db'));
  const windows = windowsDesktop();
  // While somebody types the password at the locked PC, the keyboard stays there and does not go back to the game.
  const desktop: Desktop = { ...windows, focus: (handle) => void (lock.hasKeyboard || windows.focus(handle)) };
  const lock: LockWindows = new LockWindows({
    files: join(__dirname, 'lock'),
    state: () => controller.state,
    unlock: (password) => controller.run({ cmd: 'unlock', password }),
    focus: windows.focus,
    onCovered: () => window.hide(),
    // Showing the window would take the keyboard from a game somebody is playing.
    onOpened: () => {
      if (!controller.state.session) window.show();
    },
  });
  let stopping = false;

  const controller: HostController = new HostController({
    config,
    hostName: hostname().slice(0, 60) || 'Windows PC',
    hostOs: osVersion().slice(0, 60),
    store,
    vault: new SafeStorageVault(join(config.dataDir, 'device-token.bin')),
    lockVault: new SafeStorageVault(join(config.dataDir, 'lock-password.bin')),
    lockScreen: lock,
    stats: new StatsReader(),
    system: systemActions,
    idleSeconds: () => powerMonitor.getSystemIdleTime(),
    streamEngine: createStreamEngine({ files: join(__dirname, 'stream'), log: (text) => console.log(text), desktop }),
    desktop,
    gamePlaces: placesOnThisPc,
    gameFolder: async (game) => folderOfGame(game, await placesOnThisPc([])),
    ollamaProgram: ollamaOnThisPc(),
    onChange: (state) => {
      if (stopping) return;
      window.update();
      tray.update(state);
      lock.update(state);
      keepAwake(state);
    },
    onAttention: (approval) => {
      window.demandAttention();
      if (controller.state.preferences.notifications) notify(approval.title, approval.message);
    },
  });

  const command = (value: HostCommand) => controller.run(value);
  const window = new HostWindow(assets, {
    state: () => ({ ...controller.state, version: app.getVersion(), startWithWindows: startsWithWindows() }),
    command,
    shell: doShellAction,
    ask: answer,
    closed: () => void (isLocked() || app.quit()),
  });
  const isLocked = () => controller.state.lock.locked;
  const open = () => {
    if (isLocked()) return;
    window.show();
    controller.wake();
  };
  const tray = new HostTray(assets, { open, command: (value) => void command(value), quit: () => void (isLocked() || app.quit()) });

  function notify(title: string, body: string): void {
    if (!Notification.isSupported()) return;
    const notification = new Notification({ title, body, icon: join(assets, 'icon.png') });
    notification.on('click', () => window.show());
    notification.show();
  }

  async function doShellAction(action: ShellAction): Promise<string | null> {
    if (isLocked()) return 'This PC is locked';
    switch (action.action) {
      case 'get_ollama':
        await shell.openExternal(OLLAMA_DOWNLOAD_PAGE);
        return null;
      case 'open_agent_folder':
        try {
          return (await shell.openPath(controller.openAgentFolder().root)) || null;
        } catch (err) {
          return (err as Error).message;
        }
      case 'open_data':
        return (await shell.openPath(config.dataDir)) || null;
      case 'open_website':
        await shell.openExternal(config.serverUrl === PRODUCTION_SERVER_URL ? WEBSITE : DEVELOPMENT_WEBSITE);
        return null;
      case 'start_with_windows':
        if (!app.isPackaged) return 'This works only in the installed app';
        app.setLoginItemSettings({ openAtLogin: action.enabled, args: [HIDDEN] });
        window.update();
        return null;
    }
  }

  const covers = new CoverCache(join(config.dataDir, 'covers'));
  const readGameFile = (path: string) => gameFromFile(path, (file) => shell.readShortcutLink(file));

  async function answer(query: HostQuery): Promise<HostAnswers[HostQuery['ask']]> {
    switch (query.ask) {
      case 'find_games':
        return findGames(await placesOnThisPc(controller.state.preferences.gameFolders));
      case 'choose_game': {
        const filters = [{ name: 'Games and shortcuts', extensions: ['exe', 'lnk', 'url'] }];
        // Otherwise Windows gives the program behind a shortcut, without its name and its options.
        const path = await window.choose({ title: 'Choose a game', properties: ['openFile', 'noResolveAliases', 'dontAddToRecent'], filters });
        return path && readGameFile(path);
      }
      case 'choose_folder':
        return window.choose({ title: 'Choose a folder with games', properties: ['openDirectory'] });
      case 'read_file':
        return readGameFile(query.path);
      case 'search':
        return controller.library.search(query.text);
      case 'cover':
        return covers.get(query.url);
    }
  }

  let blocker: number | null = null;
  let blocked: Parameters<typeof powerSaveBlocker.start>[0] | null = null;
  /** Keeps Windows from sleeping while the website can reach this PC, when the person wants that. */
  function keepAwake({ preferences, server, lock: { locked } }: HostState): void {
    // A locked PC also keeps its screen on: when Windows turns it off, it can go to its own lock screen, and that stops every game stream.
    const wanted = locked ? 'prevent-display-sleep' : preferences.keepAwake && server === 'connected' ? 'prevent-app-suspension' : null;
    if (wanted === blocked) return;
    if (blocker !== null) powerSaveBlocker.stop(blocker);
    blocker = wanted && powerSaveBlocker.start(wanted);
    blocked = wanted;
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
  keepAwake(controller.state);
  if (!process.argv.includes(HIDDEN) && !isLocked()) window.show();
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
useFastCapture(app);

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
