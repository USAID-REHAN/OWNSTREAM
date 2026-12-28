import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chooseMode } from '../src/core/desktop';
import { GameWatch, isGameFolder, Picture } from '../src/core/game-watch';
import { GameInput } from '../src/stream/game-input';
import type { RemoteInput } from '../src/stream/remote-input';
import { FakeDesktop } from './helpers/fake-desktop';

const FOLDER = 'D:\\Games\\Mafia';
const GAME = `${FOLDER}\\mafia.exe`;
const isGame = (path: string) => /^[DE]:\\Games\\/.test(path);

describe('GameWatch', () => {
  let desktop: FakeDesktop;
  let pictures: Picture[];
  let closed: string[];
  let watch: GameWatch;
  const seconds = (count: number) => vi.advanceTimersByTime(count * 1_000);
  const shown = () => pictures.map((picture) => [picture.shown, picture.window?.handle ?? null]);

  beforeEach(() => {
    vi.useFakeTimers();
    desktop = new FakeDesktop();
    pictures = [];
    closed = [];
    watch = new GameWatch(desktop, { fill: true, isGame, onPicture: (picture) => pictures.push(picture), onClosed: (reason) => closed.push(reason) });
  });
  afterEach(() => {
    watch.stop();
    vi.useRealTimers();
  });

  it('shows nothing until the game has a window, and then only that window', () => {
    desktop.start(500, process.pid, GAME);
    desktop.open(1, 4, 3840, 2160);
    watch.follow({ root: 500, folder: FOLDER });
    expect(shown()).toEqual([['starting', null]]);
    desktop.open(10, 500);
    seconds(1);
    expect(shown().at(-1)).toEqual(['game', 10]);
    expect([...pictures.at(-1)!.window!.pids]).toEqual([500]);
    expect(desktop.calls).toEqual(['focus 10']);
    seconds(2);
    expect(desktop.calls).toEqual(['focus 10', 'fill 10']);
  });

  it('follows a launcher to the game that it starts, and does not stretch the launcher', () => {
    desktop.start(500, process.pid, 'D:\\Games\\Mafia\\launcher.exe');
    desktop.open(10, 500);
    watch.follow({ root: 500, folder: FOLDER });
    seconds(10);
    expect(desktop.calls).toEqual(['focus 10']);
    desktop.start(501, 500, 'E:\\Games\\Real\\real.exe');
    desktop.end(500);
    seconds(3);
    expect(shown().at(-1)).toEqual(['starting', null]);
    desktop.open(11, 501);
    seconds(1);
    expect(shown().at(-1)).toEqual(['game', 11]);
    expect(closed).toEqual([]);
  });

  it('finds a game that Steam started by its folder', () => {
    desktop.start(700, 4, 'C:\\Program Files (x86)\\Steam\\steam.exe');
    desktop.open(1, 700);
    watch.follow({ root: null, folder: 'D:\\SteamLibrary\\steamapps\\common\\Days Gone' });
    seconds(60);
    expect(shown()).toEqual([['starting', null]]);
    desktop.start(701, 700, 'D:\\SteamLibrary\\steamapps\\common\\Days Gone\\BendGame\\Binaries\\Win64\\DaysGone.exe');
    desktop.open(2, 701);
    seconds(1);
    expect(shown().at(-1)).toEqual(['game', 2]);
  });

  it('does not show a browser or another app that the game opens', () => {
    desktop.start(500, process.pid, GAME);
    desktop.open(10, 500);
    watch.follow({ root: 500, folder: FOLDER });
    desktop.start(501, 500, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
    desktop.start(502, 501, null);
    desktop.open(11, 501, 3840, 2160);
    desktop.open(12, 502, 3840, 2160);
    seconds(5);
    expect(shown().at(-1)).toEqual(['game', 10]);
    expect([...pictures.at(-1)!.window!.pids]).toEqual([500]);
  });

  it('does not take the command line for the game that it starts', () => {
    desktop.start(500, process.pid, 'C:\\Windows\\System32\\cmd.exe');
    desktop.open(1, 500);
    watch.follow({ root: 500, folder: FOLDER, shell: true });
    expect(shown()).toEqual([['starting', null]]);
    desktop.start(501, 500, GAME);
    desktop.open(2, 501);
    seconds(1);
    expect(shown().at(-1)).toEqual(['game', 2]);
    expect([...pictures.at(-1)!.window!.pids]).toEqual([501]);
  });

  it('does not take a program for the game because it has the number of an old one', () => {
    desktop.start(600, 500, 'C:\\Program Files\\Browser\\browser.exe');
    watch = new GameWatch(desktop, { fill: true, isGame, onPicture: (picture) => pictures.push(picture), onClosed: () => undefined });
    desktop.start(500, process.pid, GAME);
    desktop.open(1, 600, 3840, 2160);
    watch.follow({ root: 500, folder: FOLDER });
    expect(shown()).toEqual([['starting', null]]);
  });

  it('keeps a minimised game and says so', () => {
    desktop.start(500, process.pid, GAME);
    const window = desktop.open(10, 500);
    watch.follow({ root: 500, folder: FOLDER });
    Object.assign(window, { minimized: true, width: 160, height: 28 });
    seconds(1);
    expect(shown()).toEqual([
      ['game', 10],
      ['hidden', 10],
    ]);
    seconds(600);
    expect(closed).toEqual([]);
  });

  it('ends a few seconds after the game was closed, however long it ran', () => {
    desktop.start(500, process.pid, GAME);
    desktop.open(10, 500);
    watch.follow({ root: 500, folder: FOLDER });
    seconds(3_600);
    expect(closed).toEqual([]);
    desktop.end(500);
    seconds(4);
    expect(closed).toEqual([]);
    seconds(1);
    expect(closed).toEqual(['the game was closed']);
  });

  it('says it when the PC had no memory left', () => {
    desktop.free = 2.8;
    desktop.start(500, process.pid, GAME);
    watch.follow({ root: 500, folder: FOLDER });
    expect(pictures[0]).toMatchObject({ shown: 'starting', freeGb: 3 });
    desktop.open(10, 500);
    seconds(5);
    expect(pictures.at(-1)).not.toHaveProperty('freeGb');
    desktop.free = 0.4;
    seconds(1);
    expect(pictures.at(-1)).toMatchObject({ shown: 'game', freeGb: 0.5 });
    desktop.end(500);
    desktop.free = 12;
    seconds(5);
    expect(closed[0]).toMatch(/almost no memory left \(0\.4 GB\)/);
  });

  it('gives up on a game that never opens a window', () => {
    desktop.start(500, process.pid, GAME);
    watch.follow({ root: 500, folder: FOLDER });
    desktop.end(500);
    seconds(20);
    expect(closed).toEqual(['the game closed again before its window opened']);

    closed = [];
    const steam = new GameWatch(desktop, { fill: true, isGame, onPicture: () => undefined, onClosed: (reason) => closed.push(reason) });
    steam.follow({ root: null, folder: FOLDER });
    seconds(290);
    expect(closed).toEqual([]);
    seconds(10);
    expect(closed).toEqual(['the game did not open a window within 5 minutes']);
  });

  describe('closing the game', () => {
    const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    const running = () => desktop.programs.map(({ pid }) => pid);
    const closes = () => desktop.calls.filter((call) => /^(close|force)/.test(call));
    /** Ends the game while the clock runs on, and says how that went. */
    const close = async (after = 60, signal?: AbortSignal) => {
      let end: string | null = null;
      void watch.closeGame(signal).then((how) => (end = how));
      await vi.advanceTimersByTimeAsync(after * 1_000);
      return end;
    };
    const play = () => {
      desktop.start(500, process.pid, GAME);
      desktop.open(10, 500);
      watch.follow({ root: 500, folder: FOLDER });
    };

    it('asks the game to close, as its X does, and does not force it', async () => {
      play();
      expect(await close()).toBe('closed');
      expect(closes()).toEqual(['close 10']);
      expect(closed).toEqual([]);
    });

    it('forces a game that is still open after 15 seconds', async () => {
      play();
      desktop.stubborn.add(500);
      expect(await close(14)).toBeNull();
      expect(closes()).toEqual(['close 10']);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(closes()).toEqual(['close 10', 'force 500']);
      expect(running()).toEqual([4]);
    });

    it('says so when Windows does not let it end the game', async () => {
      play();
      desktop.stubborn.add(500);
      desktop.untouchable.add(500);
      expect(await close()).toBe('failed');
    });

    it('never closes another program that got the number of the game', async () => {
      play();
      desktop.end(500);
      desktop.start(500, 4, CHROME);
      desktop.open(14, 500);
      await close();
      expect(closes()).toEqual([]);
      expect(running()).toContain(500);
    });

    it('nor one that got the number after a while', async () => {
      play();
      desktop.end(500);
      seconds(2);
      desktop.start(500, 4, CHROME);
      desktop.open(14, 500);
      await close();
      expect(closes()).toEqual([]);
    });

    it('nor one that got the number of a helper in the folder of the game', async () => {
      play();
      desktop.start(503, 500, `${FOLDER}\\helper.exe`);
      seconds(2);
      desktop.end(503);
      desktop.start(503, 4, CHROME);
      desktop.open(15, 503);
      expect(await close()).toBe('closed');
      expect(closes()).toEqual(['close 10']);
      expect(running()).toContain(503);
    });

    it('closes a game that got the number of an older program', async () => {
      desktop.start(400, 4, CHROME);
      watch = new GameWatch(desktop, { fill: true, isGame, onPicture: () => undefined, onClosed: () => undefined });
      desktop.end(400);
      watch.follow({ root: null, folder: FOLDER });
      desktop.start(400, 4, GAME);
      desktop.open(16, 400);
      expect(await close()).toBe('closed');
    });

    it('says when it never found the game', async () => {
      watch.follow({ root: null, folder: null });
      expect(await close()).toBe('unknown');
    });

    it('gives up when a call to Windows breaks, so that the next session can start', async () => {
      play();
      desktop.askToClose = () => {
        throw new Error('no such window');
      };
      expect(await close(1)).toBe('failed');
      expect(vi.getTimerCount()).toBe(0);
    });

    it('leaves a game alone that was open before the session', async () => {
      desktop.start(400, 4, GAME);
      desktop.open(9, 400);
      watch = new GameWatch(desktop, { fill: true, isGame, onPicture: () => undefined, onClosed: () => undefined });
      watch.follow({ root: null, folder: FOLDER });
      expect(await close()).toBe('kept');
      expect(closes()).toEqual([]);
      expect(running()).toContain(400);
    });

    it('leaves a browser alone that the game opened', async () => {
      play();
      desktop.start(501, 500, CHROME);
      desktop.open(11, 501);
      expect(await close()).toBe('closed');
      expect(closes()).toEqual(['close 10']);
      expect(running()).toContain(501);
    });

    it('also closes the game that a launcher opens in the meantime', async () => {
      play();
      desktop.stubborn.add(500);
      void close(3);
      await vi.advanceTimersByTimeAsync(0);
      desktop.start(502, 500, `${FOLDER}\\real.exe`);
      desktop.open(12, 502);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(closes()).toEqual(['close 10', 'close 12']);
    });

    it('waits for a game that Steam is still starting', async () => {
      watch.follow({ root: null, folder: FOLDER });
      expect(await close(20)).toBeNull();
      desktop.start(701, 700, GAME);
      desktop.open(13, 701);
      await vi.advanceTimersByTimeAsync(3_000);
      expect(closes()).toEqual(['close 13']);
      expect(running()).toEqual([4]);
    });

    it('does not wait for a late game when the next session begins', async () => {
      watch.follow({ root: null, folder: FOLDER });
      const next = new AbortController();
      expect(await close(3, next.signal)).toBeNull();
      let gone = false;
      next.abort();
      void vi.advanceTimersByTimeAsync(1_000).then(() => (gone = true));
      await vi.waitFor(() => expect(gone).toBe(true));
      expect(vi.getTimerCount()).toBe(0);
    });

    it('is done at once when the game is already closed', async () => {
      play();
      seconds(2);
      desktop.end(500);
      expect(await close(2)).toBe('gone');
    });
  });

  it('never takes a folder of Windows or a folder with many programs for a game', () => {
    const bad = ['C:\\', 'C:\\Windows', 'C:\\Windows\\System32', 'C:\\Program Files', 'C:\\Program Files (x86)\\', 'C:\\Users\\me\\Desktop', 'D:\\Games', '\\\\server\\share\\game'];
    expect(bad.filter(isGameFolder)).toEqual([]);
    expect([FOLDER, 'C:\\Program Files\\Epic Games\\Fortnite', 'D:\\SteamLibrary\\steamapps\\common\\Days Gone'].every(isGameFolder)).toBe(true);
  });
});

describe('GameInput', () => {
  const game = { handle: 10, pid: 500, pids: new Set([500, 501]) };
  let desktop: FakeDesktop;
  let reached: unknown[];
  let input: GameInput;
  const key = (code: string, down = true) => input.handle({ type: 'key', code, down });
  const codes = () => reached.map((message) => (typeof message === 'string' ? message : `${(message as { code: string }).code} ${(message as { down: boolean }).down ? 'down' : 'up'}`));

  beforeEach(() => {
    desktop = new FakeDesktop();
    desktop.front = desktop.underPointer = 500;
    reached = [];
    const remote = { handle: (message: unknown) => reached.push(message), releaseAll: () => reached.push('release') };
    input = new GameInput(remote as unknown as RemoteInput, desktop);
    input.use(game);
    reached = [];
  });

  it('lets everything through to a game that is in front', () => {
    key('KeyW');
    input.handle({ type: 'mouse_move', dx: 4, dy: 1 });
    input.handle({ type: 'mouse_button', button: 0, down: true });
    desktop.front = 501;
    input.handle({ type: 'wheel', dy: 120 });
    expect(reached).toHaveLength(4);
  });

  it('sends nothing when another window is in front, and brings the game back', () => {
    key('KeyW');
    desktop.front = 4;
    key('KeyR');
    input.handle({ type: 'mouse_move', dx: 4, dy: 1 });
    input.handle({ type: 'mouse_button', button: 0, down: true });
    expect(codes()).toEqual(['KeyW down', 'release', 'release', 'release']);
    expect(desktop.calls).toEqual(['focus 10']);
  });

  it('does not send the release of something whose press was kept away', () => {
    desktop.front = desktop.underPointer = 4;
    key('KeyR');
    input.handle({ type: 'mouse_button', button: 0, down: true });
    desktop.front = desktop.underPointer = 500;
    reached = [];
    key('KeyR', false);
    input.handle({ type: 'mouse_button', button: 0, down: false });
    expect(reached).toEqual([]);
    key('KeyR');
    key('KeyR', false);
    input.handle({ type: 'mouse_button', button: 0, down: true });
    desktop.underPointer = 4;
    input.handle({ type: 'mouse_button', button: 0, down: false });
    expect(reached).toHaveLength(4);
  });

  it('does not click on something in front of the game', () => {
    desktop.underPointer = 4;
    input.handle({ type: 'mouse_button', button: 0, down: true });
    input.handle({ type: 'wheel', dy: 120 });
    expect(reached).toEqual([]);
  });

  it('keeps the keys of Windows away', () => {
    ['MetaLeft', 'MetaRight', 'PrintScreen'].forEach((code) => key(code));
    key('AltLeft');
    key('Tab');
    expect(codes()).toEqual(['AltLeft down']);
    key('AltLeft', false);
    key('Tab');
    key('ControlLeft');
    key('ShiftLeft');
    key('Escape');
    expect(codes().slice(1)).toEqual(['AltLeft up', 'Tab down', 'ControlLeft down', 'ShiftLeft down', 'ControlLeft up', 'Escape down']);
    // Shift is still held. With Tab it would open the overlay of Steam.
    key('Tab', false);
    key('Tab');
    expect(codes().slice(-3)).toEqual(['Tab up', 'ShiftLeft up', 'Tab down']);
  });

  it('sends nothing while there is no game', () => {
    input.use(null);
    reached = [];
    key('KeyW');
    input.handle({ type: 'mouse_button', button: 0, down: true });
    expect(reached).toEqual([]);
  });
});

describe('chooseMode', () => {
  const now = { width: 3840, height: 2160, hz: 60 };
  const modes = [
    { width: 1600, height: 900, hz: 60 },
    { width: 1920, height: 1080, hz: 59 },
    { width: 1920, height: 1080, hz: 60 },
    { width: 1920, height: 1200, hz: 60 },
    now,
  ];
  const wanted = { width: 1920, height: 1080 };

  it('takes the biggest size that fits, in the shape of the screen', () => {
    expect(chooseMode(modes, now, wanted)).toEqual({ width: 1920, height: 1080, hz: 60 });
    expect(chooseMode(modes, now, { width: 1920, height: 1200 })).toEqual({ width: 1920, height: 1080, hz: 60 });
  });

  it('leaves a screen alone that is small enough or has no such size', () => {
    expect(chooseMode(modes, { width: 1920, height: 1080, hz: 144 }, wanted)).toBeNull();
    expect(chooseMode([now], now, wanted)).toBeNull();
  });
});
