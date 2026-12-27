import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { imageType } from '../src/core/games/covers';
import { epicGame, findGames, folderOfGame, gameFolders, gameFromFile, GamePlaces, parseRegistry, steamGame } from '../src/core/games/game-finder';
import { canHoldGames, notAGame } from '../src/core/games/only-games';
import { cleanTitle, titleOfProgram } from '../src/core/games/game-title';
import { parseCommand } from '../src/core/host-state';
import { startHost, tempFolder, TestHost, until } from './helpers/host';

const EXE = 'D:\\Games\\Mafia\\mafia.exe';
const onWindows = process.platform === 'win32';

describe('the library of this PC', () => {
  let host: TestHost;
  afterEach(() => host.stop());
  const library = () => host.controller.state.library;

  it('adds a game, and the website may then start it without another question (T06)', async () => {
    host = await startHost();
    expect(await host.controller.run({ cmd: 'add_game', game: { title: 'Mafia', rawgId: 7, launch: 'exe', launchTarget: EXE } })).toBeNull();
    expect(library().games).toMatchObject([{ title: 'Mafia', launch: 'exe', launchTarget: EXE }]);
    expect(host.server.games).toMatchObject([{ title: 'Mafia', rawgId: 7 }]);

    await host.controller.run({ cmd: 'mode', mode: 'streaming' });
    const id = host.server.requestSession({ game: host.server.game('exe', EXE) });
    await until(() => host.server.sessions.get(id)?.status === 'active', 'the session to start');
    expect(host.system.launches).toEqual([{ how: 'program', target: EXE, folder: 'D:\\Games\\Mafia' }]);
  });

  it('takes the permission back when the game is removed or starts another program', async () => {
    host = await startHost();
    await host.controller.run({ cmd: 'add_game', game: { title: 'Mafia', launch: 'exe', launchTarget: EXE } });
    const { id } = library().games[0];
    const other = 'D:\\Games\\Mafia\\launcher.exe';
    expect(await host.controller.run({ cmd: 'change_game', id, change: { launch: 'exe', launchTarget: other } })).toBeNull();
    expect(host.controller.state.programs.map((p) => p.target)).toEqual([other]);
    expect(await host.controller.run({ cmd: 'remove_game', id })).toBeNull();
    expect(host.controller.state.programs).toEqual([]);
    expect(library()).toMatchObject({ games: [], loaded: true, problem: null });
  });

  it('does not need a permission for a store link', async () => {
    host = await startHost();
    await host.controller.run({ cmd: 'add_game', game: { title: 'Mafia', launch: 'steam', launchTarget: 'steam://rungameid/1030840' } });
    expect(host.controller.state.programs).toEqual([]);
  });

  it('shows what the server says when a game is already there, and refuses a wrong target itself', async () => {
    host = await startHost();
    const game = { title: 'Mafia', launch: 'exe' as const, launchTarget: EXE };
    await host.controller.run({ cmd: 'add_game', game });
    expect(await host.controller.run({ cmd: 'add_game', game })).toBe('This is already in your library as Mafia');
    // Windows does not care about upper and lower case, so this is the same program.
    expect(await host.controller.run({ cmd: 'add_game', game: { ...game, title: 'Mafia again', launchTarget: EXE.toUpperCase() } })).toBe('This is already in your library as Mafia');
    expect(await host.controller.run({ cmd: 'add_game', game: { ...game, launchTarget: 'mafia' } })).toEqual(expect.any(String));
    expect(host.server.games).toHaveLength(1);
  });

  it('searches by name and drops answers it cannot read', async () => {
    host = await startHost();
    host.server.searchResults = [{ rawgId: 7, title: 'Mafia', coverUrl: null, released: '2020-09-25' }, { title: 'broken' }];
    expect(await host.controller.library.search('mafia')).toEqual({ results: [{ rawgId: 7, title: 'Mafia', coverUrl: null, released: '2020-09-25' }] });
    expect(host.server.requests).toContain('GET /api/host/games/search?q=mafia');
  });

  it('forgets the list when the PC leaves the account', async () => {
    host = await startHost();
    await host.controller.run({ cmd: 'add_game', game: { title: 'Mafia', launch: 'exe', launchTarget: EXE } });
    await host.controller.run({ cmd: 'unpair' });
    expect(library()).toMatchObject({ games: [], loaded: false });
    expect(host.controller.state.programs).toEqual([]);
  });
});

describe('only games', () => {
  const same = (path: string) => path;
  const inGames = (target: string, launch: 'exe' | 'command' = 'exe') => notAGame(launch, target, ['D:\\Games', 'C:\\Program Files', 'E:\\'], same);

  it('are programs inside a folder of games, and store links', () => {
    expect(inGames(EXE)).toBeNull();
    expect(inGames(EXE.toLowerCase())).toBeNull();
    expect(inGames(`"${EXE}" -dx11`, 'command')).toBeNull();
    expect(notAGame('steam', 'steam://rungameid/1', [], same)).toBeNull();
    for (const bad of ['D:\\Games2\\a.exe', 'D:\\a.exe', 'C:\\Program Files\\Google\\chrome.exe', 'E:\\Tools\\a.exe', 'D:\\Games\\cmd.exe']) expect(inGames(bad), bad).not.toBeNull();
    expect(notAGame('exe', EXE, ['D:\\Games'], () => null)).toMatch(/does not exist/);
    // The games folder is a link to a folder with every program.
    expect(notAGame('exe', EXE, ['D:\\Games'], (path) => path.replace('D:\\Games', 'C:\\Windows'))).toMatch(/only games/);
  });

  it('do not make a folder with every program a folder of games', async () => {
    for (const good of ['D:\\Games', 'D:\\My stuff\\Mafia', 'C:\\Program Files\\Epic Games', 'C:\\Users\\me\\Games']) expect(canHoldGames(good), good).toBe(true);
    for (const bad of ['D:\\', 'C:\\Windows\\System32', 'c:\\program files', 'C:\\Program Files (x86)\\', 'C:\\Program Files\\WindowsApps', 'C:\\Users', 'C:\\Users\\me', 'C:\\Users\\me\\AppData\\Local', '\\\\pc\\games', 'D:\\Games\\..\\..\\Windows']) {
      expect(canHoldGames(bad), bad).toBe(false);
    }
  });

  it('are checked when they are added, and when a folder of games is added', async () => {
    const host = await startHost();
    try {
      const chrome = 'E:\\Google\\chrome.exe';
      const add = () => host.controller.run({ cmd: 'add_game', game: { title: 'Chrome', launch: 'exe', launchTarget: chrome } });
      expect(await add()).toMatch(/not in a folder of games/);
      expect(await host.controller.run({ cmd: 'set', preferences: { gameFolders: ['E:\\'] } })).toMatch(/holds more than games/);
      expect(host.controller.state.preferences.gameFolders).toEqual([]);
      expect(await host.controller.run({ cmd: 'set', preferences: { gameFolders: ['E:\\Google'] } })).toBeNull();
      expect(await add()).toBeNull();
      const { id } = host.controller.state.library.games[0];
      expect(await host.controller.run({ cmd: 'change_game', id, change: { launch: 'exe', launchTarget: 'C:\\Windows\\notepad.exe' } })).toMatch(/not in a folder of games/);
      expect(await host.controller.run({ cmd: 'change_game', id, change: { title: 'My game' } })).toBeNull();
    } finally {
      await host.stop();
    }
  });
});

describe('commands about games', () => {
  it('accepts only complete games with known fields', () => {
    const game = { title: ' Mafia ', launch: 'exe', launchTarget: EXE, isAdmin: true };
    expect(parseCommand({ cmd: 'add_game', game })).toEqual({ cmd: 'add_game', game: { title: 'Mafia', launch: 'exe', launchTarget: EXE } });
    expect(parseCommand({ cmd: 'add_game', game: { title: 'Mafia' } })).toBeNull();
    expect(parseCommand({ cmd: 'add_game', game: { ...game, launch: 'ftp' } })).toBeNull();
    expect(parseCommand({ cmd: 'change_game', id: 'x', change: { title: 'A' } })).toBeNull();
    expect(parseCommand({ cmd: 'remove_game', id: '../device' })).toBeNull();
  });
});

describe('titles', () => {
  it('makes a readable title from the name of a folder', () => {
    expect(cleanTitle('GTA IV - Complete Edition [FitGirl Repack]')).toBe('GTA IV - Complete Edition');
    expect(cleanTitle('Days_Gone_v1.07')).toBe('Days Gone');
    expect(cleanTitle('Mafia - Shortcut')).toBe('Mafia');
    expect(cleanTitle('Doom (2016)')).toBe('Doom (2016)');
  });

  it('looks past the folders that only hold the program', () => {
    expect(titleOfProgram('D:\\Games\\Days Gone\\Binaries\\Win64\\BendGame.exe')).toBe('Days Gone');
    expect(titleOfProgram('D:\\MafiaDefinitiveEdition.exe')).toBe('Mafia Definitive Edition');
  });
});

describe('the folder of a game', () => {
  let folder: string;
  beforeEach(() => void (folder = tempFolder()));
  afterEach(() => rmSync(folder, { recursive: true, force: true }));
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  };

  it.runIf(onWindows)('comes from Steam, also in a second library', async () => {
    const escape = (path: string) => path.replaceAll('\\', '\\\\');
    write('steam/steamapps/libraryfolders.vdf', `"path"  "${escape(join(folder, 'second'))}"`);
    write('second/steamapps/appmanifest_1259420.acf', '"appid" "1259420"\n"name" "Days Gone"\n"installdir" "Days Gone"');
    const places = { steam: join(folder, 'steam'), epicManifests: null };
    const at = (id: number) => folderOfGame({ launch: 'steam', launchTarget: `steam://rungameid/${id}` }, places);
    expect((await at(1259420))?.endsWith(join('second', 'steamapps', 'common', 'Days Gone'))).toBe(true);
    expect(await at(50130)).toBeNull();
  });

  it('comes from Epic Games', async () => {
    const item = { DisplayName: 'Fortnite', AppName: 'Fortnite', CatalogNamespace: 'fn', CatalogItemId: 'abc', InstallLocation: 'D:/Epic/Fortnite' };
    write('manifests/one.item', JSON.stringify({ ...item, DisplayName: 'Other', AppName: 'Other', CatalogItemId: 'x', InstallLocation: 'D:/Epic/Other' }));
    write('manifests/two.item', JSON.stringify(item));
    const places = { steam: null, epicManifests: join(folder, 'manifests') };
    for (const path of ['fn%3Aabc%3AFortnite', 'Fortnite']) {
      const launchTarget = `com.epicgames.launcher://apps/${path}?action=launch&silent=true`;
      expect(await folderOfGame({ launch: 'epic', launchTarget }, places)).toBe('D:\\Epic\\Fortnite');
    }
  });

  it('is known for every store, so their games count as games', async () => {
    write('steam/steamapps/x', '');
    write('manifests/one.item', JSON.stringify({ DisplayName: 'Fortnite', AppName: 'Fortnite', InstallLocation: 'D:/Epic/Fortnite' }));
    write('manifests/broken.item', '{');
    const gog = [{ name: 'Mafia', folder: 'D:\\GOG\\Mafia', exe: 'D:\\GOG\\Mafia\\launcher.exe' }];
    const found = await gameFolders({ steam: join(folder, 'steam'), epicManifests: join(folder, 'manifests'), gog, folders: ['E:\\Mine'] });
    expect(found.slice(1)).toEqual(['D:\\Epic\\Fortnite', 'D:\\GOG\\Mafia', 'E:\\Mine']);
    expect(found[0].endsWith(join('steamapps', 'common'))).toBe(true);
    expect(await gameFolders({ steam: null, epicManifests: null, gog: [], folders: [] })).toEqual([]);
  });

  it('is the folder of a program, also inside a command', async () => {
    const none = { steam: null, epicManifests: null };
    expect(await folderOfGame({ launch: 'exe', launchTarget: EXE }, none)).toBe('D:\\Games\\Mafia');
    expect(await folderOfGame({ launch: 'command', launchTarget: `start "" "${EXE}" -skip` }, none)).toBe('D:\\Games\\Mafia');
    expect(await folderOfGame({ launch: 'command', launchTarget: 'start notepad' }, none)).toBeNull();
    expect(await folderOfGame({ launch: 'epic', launchTarget: 'C:\\Users\\me\\Fortnite.lnk' }, none)).toBeNull();
  });
});

describe('finding games', () => {
  let folder: string;
  beforeEach(() => (folder = tempFolder('ownstream-games-')));
  afterEach(() => rmSync(folder, { recursive: true, force: true }));
  const none: GamePlaces = { steam: null, epicManifests: null, gog: [], folders: [] };
  const write = (path: string, text: string | Buffer) => {
    const file = join(folder, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    return file;
  };

  it('reads the games of Steam and leaves out its tools', async () => {
    expect(steamGame('"AppState" { "appid" "1030840" "name" "Mafia: Definitive Edition" }')).toEqual({
      title: 'Mafia: Definitive Edition',
      launch: 'steam',
      launchTarget: 'steam://rungameid/1030840',
      from: 'Installed with Steam',
    });
    expect(steamGame('"appid" "228980" "name" "Steamworks Common Redistributables"')).toBeNull();
    expect(steamGame('"appid" "12; calc" "name" "Bad"')).toBeNull();
  });

  it('reads the games of Epic Games and leaves out add-ons', () => {
    const item = { DisplayName: 'Rocket League', AppName: 'Sugar', CatalogNamespace: '9773aa1aa54f', CatalogItemId: '530145df', bIsApplication: true, MainGameAppName: 'Sugar' };
    expect(epicGame(JSON.stringify(item))?.launchTarget).toBe('com.epicgames.launcher://apps/9773aa1aa54f%3A530145df%3ASugar?action=launch&silent=true');
    expect(epicGame(JSON.stringify({ ...item, AppName: 'SugarDLC' }))).toBeNull();
    expect(epicGame(JSON.stringify({ ...item, AppName: 'a&b' }))).toBeNull();
    expect(epicGame('not json')).toBeNull();
  });

  it('reads what the registry says', () => {
    const text = '\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\GOG.com\\Games\\1\r\n    gameName    REG_SZ    Mafia: Definitive Edition\r\n    DLC    REG_SZ    \r\n';
    expect(parseRegistry(text)).toEqual([{ key: 'HKEY_LOCAL_MACHINE\\SOFTWARE\\GOG.com\\Games\\1', values: { gamename: 'Mafia: Definitive Edition', dlc: '' } }]);
  });

  it.runIf(onWindows)('takes the biggest program of a folder and skips folders without a game', async () => {
    write('Days Gone [Repack]/unins000.exe', Buffer.alloc(900));
    write('Days Gone [Repack]/Binaries/BendGame.exe', Buffer.alloc(500));
    write('Days Gone [Repack]/tool.exe', Buffer.alloc(20));
    write('Only an installer/setup.exe', Buffer.alloc(900));
    const found = await findGames({ ...none, folders: [folder, 'Q:\\missing'] });
    expect(found).toEqual([{ title: 'Days Gone', launch: 'exe', launchTarget: join(folder, 'Days Gone [Repack]', 'Binaries', 'BendGame.exe'), from: `Found in ${folder}` }]);
  });

  it.runIf(onWindows)('starts a GOG game itself and not its launcher, and lists a game only once', async () => {
    const tasks = [{ category: 'launcher', type: 'FileTask', path: 'launcher.exe' }, { category: 'game', type: 'FileTask', path: 'mafia.exe' }];
    write('Mafia/goggame-1.info', JSON.stringify({ playTasks: tasks }));
    write('Mafia/mafia.exe', Buffer.alloc(10));
    write('Mafia/launcher.exe', Buffer.alloc(10));
    const gog = [{ name: 'Mafia: Definitive Edition', folder: join(folder, 'Mafia'), exe: join(folder, 'Mafia', 'launcher.exe') }];
    const found = await findGames({ ...none, gog, folders: [folder] });
    expect(found).toEqual([{ title: 'Mafia: Definitive Edition', launch: 'exe', launchTarget: join(folder, 'Mafia', 'mafia.exe'), from: 'Installed with GOG' }]);
  });

  it('understands the file that was dropped on the window', async () => {
    const shortcut = (target: string, args = '') => gameFromFile('C:\\Desktop\\Mafia II.lnk', () => ({ target, args }));
    expect(await shortcut('D:\\Games\\Mafia\\mafia2.exe')).toMatchObject({ title: 'Mafia II', launch: 'exe', launchTarget: 'D:\\Games\\Mafia\\mafia2.exe' });
    expect(await shortcut('D:\\Games\\a.exe', '-dx11')).toMatchObject({ launch: 'command', launchTarget: 'start "" "D:\\Games\\a.exe" -dx11' });
    expect(await shortcut('C:\\Steam\\steam.exe', '-applaunch 50130')).toMatchObject({ launch: 'steam', launchTarget: 'steam://rungameid/50130' });
    expect(await shortcut('C:\\notes.txt')).toHaveProperty('problem');
    expect(await gameFromFile('C:\\notes.txt', () => ({ target: '' }))).toHaveProperty('problem');
    for (const file of ['D:\\Games\\run.bat', 'D:\\Games\\run.cmd']) expect(await gameFromFile(file, () => ({ target: '' }))).toHaveProperty('problem');
    expect(await gameFromFile('D:\\Games\\Days Gone\\game.exe', () => ({ target: '' }))).toMatchObject({ title: 'Days Gone', launch: 'exe' });

    const steam = write('Mafia II.url', '[InternetShortcut]\r\nURL=steam://rungameid/50130\r\n');
    expect(await gameFromFile(steam, () => ({ target: '' }))).toMatchObject({ launch: 'steam', launchTarget: 'steam://rungameid/50130' });
    const website = write('Shop.url', '[InternetShortcut]\r\nURL=https://example.com\r\n');
    expect(await gameFromFile(website, () => ({ target: '' }))).toHaveProperty('problem');
  });
});

it('takes only real pictures as a cover', () => {
  expect(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
  expect(imageType(Buffer.from('<html>'))).toBeNull();
});
