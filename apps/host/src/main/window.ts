import { BrowserWindow, ipcMain, IpcMainEvent, IpcMainInvokeEvent, session } from 'electron';
import { join } from 'node:path';
import { HostCommand, parseCommand } from '../core/host-state';
import { Ipc, parseShellAction, ShellAction, WindowState } from './window-api';

export interface WindowHandlers {
  state: () => WindowState;
  command: (command: HostCommand) => Promise<string | null>;
  shell: (action: ShellAction) => Promise<string | null>;
}

/** The one window of the app (Figure 12 of the proposal). Closing it only hides it; the app goes on in the tray. */
export class HostWindow {
  private readonly window: BrowserWindow;
  private quitting = false;

  constructor(
    assets: string,
    private readonly handlers: WindowHandlers,
  ) {
    this.window = new BrowserWindow({
      width: 560,
      height: 720,
      minWidth: 460,
      minHeight: 520,
      show: false,
      title: 'Ownstream Host',
      icon: join(assets, 'icon.ico'),
      backgroundColor: '#10141f',
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#0a0d15', symbolColor: '#8b96b3', height: 36 },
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
      this.window.hide();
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

  /** Puts the window on top of a game or browser for a moment, because somebody has to answer a question. */
  demandAttention(): void {
    this.window.setAlwaysOnTop(true);
    this.show();
    this.window.setAlwaysOnTop(false);
    this.window.flashFrame(true);
  }

  hide(): void {
    this.window.hide();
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
      const local = details.url.startsWith('file:') || details.url.startsWith('devtools:');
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
  }
}
