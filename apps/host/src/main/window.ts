import { THEMES } from '@ownstream/look';
import { BrowserWindow, dialog, ipcMain, IpcMainEvent, IpcMainInvokeEvent, OpenDialogOptions, session } from 'electron';
import { join } from 'node:path';
import { HostCommand, parseCommand } from '../core/host-state';
import { HostAnswers, HostQuery, Ipc, parseQuery, parseShellAction, ShellAction, WindowState } from './window-api';

export interface WindowHandlers {
  state: () => WindowState;
  command: (command: HostCommand) => Promise<string | null>;
  shell: (action: ShellAction) => Promise<string | null>;
  ask: (query: HostQuery) => Promise<HostAnswers[HostQuery['ask']]>;
  /** Called instead of hiding the window when the person wants the app to end with its window. */
  closed: () => void;
}

/** The one window of the app. Closing it only hides it, unless the person chose otherwise on the Settings page. */
export class HostWindow {
  private readonly window: BrowserWindow;
  private quitting = false;

  constructor(
    assets: string,
    private readonly handlers: WindowHandlers,
  ) {
    this.window = new BrowserWindow({
      width: 1140,
      height: 740,
      minWidth: 820,
      minHeight: 600,
      show: false,
      title: 'Ownstream Host',
      icon: join(assets, 'icon.ico'),
      backgroundColor: THEMES[handlers.state().preferences.theme].base,
      titleBarStyle: 'hidden',
      // See-through, so the buttons of Windows stand on the page in every colour scheme.
      titleBarOverlay: { color: '#00000000', symbolColor: '#c4cbd9', height: 48 },
      webPreferences: {
        preload: join(__dirname, 'preload.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webviewTag: false,
        spellcheck: false,
      },
    });
    this.window.removeMenu();
    this.lockDown();
    this.connect();
    this.window.on('close', (event) => {
      if (this.quitting) return;
      event.preventDefault();
      if (handlers.state().preferences.closeToTray) this.window.hide();
      else handlers.closed();
    });
    void this.window.loadFile(join(__dirname, 'renderer', 'index.html'));
  }

  get isVisible(): boolean {
    return this.window.isVisible() && !this.window.isMinimized();
  }

  show(): void {
    if (this.window.isMinimized()) this.window.restore();
    this.window.show();
    this.window.focus();
  }

  hide(): void {
    this.window.hide();
  }

  /** Puts the window on top of a game or browser for a moment, because somebody has to answer a question. */
  demandAttention(): void {
    this.window.setAlwaysOnTop(true);
    this.show();
    this.window.setAlwaysOnTop(false);
    this.window.flashFrame(true);
  }

  /** A window of Windows to choose a file or folder. Null when it was closed without a choice. */
  async choose(options: OpenDialogOptions): Promise<string | null> {
    const { canceled, filePaths } = await dialog.showOpenDialog(this.window, options);
    return canceled ? null : (filePaths[0] ?? null);
  }

  update(): void {
    if (!this.window.isDestroyed()) this.window.webContents.send(Ipc.State, this.handlers.state());
  }

  /** From now on, closing the window really closes it. */
  allowClose(): void {
    this.quitting = true;
  }

  /** The page is part of the app and never shows anything from the internet. */
  private lockDown(): void {
    const { webContents } = this.window;
    webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    webContents.on('will-navigate', (event) => event.preventDefault());
    webContents.on('will-attach-webview', (event) => event.preventDefault());
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    session.defaultSession.webRequest.onBeforeRequest((details, answer) => {
      const local = /^(file|devtools|data|blob):/.test(details.url);
      answer({ cancel: details.webContentsId === webContents.id && !local });
    });
  }

  private connect(): void {
    const isOurs = (event: IpcMainEvent | IpcMainInvokeEvent) =>
      event.sender === this.window.webContents && event.senderFrame === this.window.webContents.mainFrame;

    ipcMain.on(Ipc.Ready, (event) => {
      if (isOurs(event)) this.update();
    });
    ipcMain.handle(Ipc.Command, (event, value: unknown) => {
      const command = isOurs(event) ? parseCommand(value) : null;
      return command ? this.handlers.command(command) : 'This command is not known';
    });
    ipcMain.handle(Ipc.Shell, (event, value: unknown) => {
      const action = isOurs(event) ? parseShellAction(value) : null;
      return action ? this.handlers.shell(action) : 'This command is not known';
    });
    ipcMain.handle(Ipc.Ask, (event, value: unknown) => {
      const query = isOurs(event) ? parseQuery(value) : null;
      return query ? this.handlers.ask(query) : null;
    });
  }
}
