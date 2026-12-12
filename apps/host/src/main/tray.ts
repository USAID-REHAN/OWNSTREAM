import { Menu, nativeImage, Tray } from 'electron';
import { join } from 'node:path';
import type { HostCommand, HostState } from '../core/host-state';

export interface TrayHandlers {
  open: () => void;
  command: (command: HostCommand) => void;
  quit: () => void;
}

type Look = 'normal' | 'active' | 'paused';

/** The icon next to the clock. It shows at a glance whether somebody is connected (section 10.8). */
export class HostTray {
  private readonly tray: Tray;
  private readonly icons: Record<Look, Electron.NativeImage>;
  private shown = '';

  constructor(
    assets: string,
    private readonly handlers: TrayHandlers,
  ) {
    const icon = (name: string) => nativeImage.createFromPath(join(assets, name));
    this.icons = { normal: icon('tray.ico'), active: icon('tray-active.ico'), paused: icon('tray-paused.ico') };
    this.tray = new Tray(this.icons.normal);
    this.tray.setToolTip('Ownstream Host');
    this.tray.on('click', handlers.open);
    this.tray.on('double-click', handlers.open);
  }

  update(state: HostState): void {
    const { session, server, view } = state;
    const paused = server === 'paused';
    const active = session?.status === 'active' || state.browsers.length > 0;
    const look: Look = paused ? 'paused' : active ? 'active' : 'normal';
    const status = describe(state);

    // The menu closes when it is replaced, so it is only built again when something in it changed.
    const key = JSON.stringify([look, status, view, session?.sessionId]);
    if (key === this.shown) return;
    this.shown = key;

    this.tray.setImage(this.icons[look]);
    this.tray.setToolTip(`Ownstream Host\n${status}`);
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: status, enabled: false },
        { type: 'separator' },
        { label: 'Open Ownstream Host', click: this.handlers.open },
        ...(session ? [{ label: 'End session', click: () => this.handlers.command({ cmd: 'end_session' }) }] : []),
        ...(view === 'main'
          ? [
              paused
                ? { label: 'Resume sharing', click: () => this.handlers.command({ cmd: 'resume' }) }
                : { label: 'Pause sharing', click: () => this.handlers.command({ cmd: 'pause' }) },
            ]
          : []),
        { type: 'separator' },
        { label: 'Quit', click: this.handlers.quit },
      ]),
    );
  }

  destroy(): void {
    this.tray.destroy();
  }
}

function describe({ view, server, session, browsers }: HostState): string {
  if (view === 'pairing') return 'Not paired yet';
  if (server === 'paused') return 'Sharing is paused';
  if (session?.status === 'active') return `Someone is connected: ${(session.gameTitle ?? 'desktop').slice(0, 40)}`;
  if (browsers.length > 0) return `${browsers.length} ${browsers.length === 1 ? 'browser' : 'browsers'} connected`;
  return server === 'connected' ? 'Connected to the server' : 'Not connected to the server';
}
