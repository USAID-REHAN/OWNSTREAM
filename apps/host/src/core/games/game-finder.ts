import { gameProgram, LaunchType } from '@ownstream/shared';
import { execFile } from 'node:child_process';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, win32 } from 'node:path';
import { cleanTitle, titleOfProgram } from './game-title';

/** A game on this PC that can be added to the library. */
export interface FoundGame {
  title: string;
  launch: LaunchType;
  launchTarget: string;
  /** Where it was found, in plain words. */
  from: string;
}

/** Where to look. Everything can be missing. */
export interface GamePlaces {
  steam: string | null;
  epicManifests: string | null;
  gog: { name: string; folder: string; exe: string }[];
  folders: string[];
}

const MAX_GAMES = 200;
const MAX_FILES_PER_GAME = 4_000;
const MAX_DEPTH = 4;
/** Programs that come with a game but are not the game. */
const NOT_A_GAME = /unins|setup|install|redist|crash|report|helper|dxweb|dotnet|directx|vc_|config|settings|benchmark|easyanticheat|battleye|launcher|server|editor|updater?|cleanup|touchup|python|ffmpeg|7z|sfv/i;
const NOT_A_GAME_FOLDER = /^(_?(common)?redist.*|md5|support|tools|docs|prerequisites|directx|__installer)$/i;
const STEAM_TOOLS = /^(steamworks common|proton|steam linux|steamvr)/i;

/** Finds the games of Steam, Epic Games, GOG and the usual folders. A place that cannot be read is skipped. */
export async function findGames(places: GamePlaces): Promise<FoundGame[]> {
  const lists = await Promise.all([
    inSteam(places.steam).catch(() => []),
    inEpic(places.epicManifests).catch(() => []),
    inGog(places.gog).catch(() => []),
    Promise.all(places.folders.map((folder) => inFolder(folder).catch(() => []))).then((found) => found.flat()),
  ]);
  // The stores come first: their links also update the game and start its anti-cheat program.
  const seen = new Set<string>();
  return lists
    .flat()
    .filter((game) => {
      const keys = [game.launchTarget.toLowerCase(), game.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')];
      if (keys.some((key) => seen.has(key))) return false;
      keys.forEach((key) => seen.add(key));
      return true;
    })
    .slice(0, MAX_GAMES);
}

/** The steamapps folders of every Steam library on this PC. */
async function steamLibraries(steam: string): Promise<string[]> {
  const listed = await readFile(join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8').catch(() => '');
  const libraries = [steam, ...valuesIn(listed, 'path')].map((folder) => win32.normalize(folder).replace(/\\$/, ''));
  return [...new Map(libraries.map((folder) => [folder.toLowerCase(), join(folder, 'steamapps')])).values()];
}

async function inSteam(steam: string | null): Promise<FoundGame[]> {
  if (!steam) return [];
  const found = await Promise.all(
    (await steamLibraries(steam)).map(async (apps) => {
      const files = (await names(apps)).filter((name) => /^appmanifest_\d+\.acf$/.test(name));
      return Promise.all(files.map((name) => readFile(join(apps, name), 'utf8').then(steamGame, () => null)));
    }),
  );
  return found.flat().filter((game) => game !== null);
}

/** Every folder that holds games: what the stores installed, and the folders of games themselves. */
export async function gameFolders({ steam, epicManifests, gog, folders }: GamePlaces): Promise<string[]> {
  const inSteam = steam ? (await steamLibraries(steam)).map((apps) => join(apps, 'common')) : [];
  const manifests = epicManifests ? (await names(epicManifests)).filter((name) => name.toLowerCase().endsWith('.item')).map((name) => join(epicManifests, name)) : [];
  const inEpic = await Promise.all(manifests.map((file) => readFile(file, 'utf8').then((text) => (epicGame(text) ? (JSON.parse(text) as { InstallLocation?: unknown }).InstallLocation : null), () => null)));
  return [...inSteam, ...inEpic.filter((folder) => typeof folder === 'string').map((folder) => win32.normalize(folder)), ...gog.map(({ folder }) => folder), ...folders];
}

/** An appmanifest file of Steam. */
export function steamGame(text: string): FoundGame | null {
  const [appId] = valuesIn(text, 'appid');
  const [name] = valuesIn(text, 'name');
  if (!/^\d{1,10}$/.test(appId ?? '') || !name || STEAM_TOOLS.test(name)) return null;
  return { title: name.slice(0, 100), launch: 'steam', launchTarget: `steam://rungameid/${appId}`, from: 'Installed with Steam' };
}

/** Values of a key in Steam's own text format: "key"  "value", with \\ for one backslash. */
function valuesIn(text: string, key: string): string[] {
  return [...text.matchAll(new RegExp(`"${key}"\\s+"((?:[^"\\\\]|\\\\.)*)"`, 'gi'))].map((match) => match[1].replace(/\\(.)/g, '$1'));
}

async function inEpic(folder: string | null): Promise<FoundGame[]> {
  if (!folder) return [];
  const files = (await names(folder)).filter((name) => name.toLowerCase().endsWith('.item'));
  const found = await Promise.all(files.map((name) => readFile(join(folder, name), 'utf8').then(epicGame, () => null)));
  return found.filter((game) => game !== null);
}

/** A manifest of the Epic Games Launcher. */
export function epicGame(text: string): FoundGame | null {
  let item: Record<string, unknown>;
  try {
    item = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  const { DisplayName: title, AppName: app, MainGameAppName: mainApp, CatalogNamespace: space, CatalogItemId: id, bIsApplication: isApp } = item;
  // Add-ons have a manifest of their own that points to the main game.
  if (typeof title !== 'string' || typeof app !== 'string' || isApp === false || (mainApp && mainApp !== app)) return null;
  const parts = typeof space === 'string' && typeof id === 'string' && space && id ? [space, id, app] : [app];
  if (!parts.every((part) => /^[A-Za-z0-9._-]+$/.test(part))) return null;
  const link = `com.epicgames.launcher://apps/${parts.join('%3A')}?action=launch&silent=true`;
  return { title: title.slice(0, 100), launch: 'epic', launchTarget: link, from: 'Installed with Epic Games' };
}

/**
 * The folder a game is installed in. With it the app knows which programs belong to a game that Steam or Epic
 * started. Null when it cannot be told.
 */
export async function folderOfGame({ launch, launchTarget: target }: Pick<FoundGame, 'launch' | 'launchTarget'>, places: Pick<GamePlaces, 'steam' | 'epicManifests'>): Promise<string | null> {
  if (launch === 'steam') {
    const id = /\d+$/.exec(target)?.[0];
    if (!places.steam || !id) return null;
    for (const apps of await steamLibraries(places.steam)) {
      const [folder] = valuesIn(await readFile(join(apps, `appmanifest_${id}.acf`), 'utf8').catch(() => ''), 'installdir');
      if (folder) return join(apps, 'common', folder);
    }
    return null;
  }
  const app = /^com\.epicgames\.launcher:\/\/apps\/([^?]+)/i.exec(target)?.[1];
  if (launch === 'epic' && app) {
    if (!places.epicManifests) return null;
    const wanted = app.split(/%3A/i).at(-1);
    for (const name of (await names(places.epicManifests)).filter((file) => file.toLowerCase().endsWith('.item'))) {
      const text = await readFile(join(places.epicManifests, name), 'utf8').catch(() => '');
      if (epicGame(text)?.launchTarget.split('?')[0].split('%3A').at(-1)?.split('/').at(-1) !== wanted) continue;
      const { InstallLocation: folder } = JSON.parse(text) as { InstallLocation?: unknown };
      return typeof folder === 'string' ? win32.normalize(folder) : null;
    }
    return null;
  }
  const program = gameProgram(launch, target);
  return program ? win32.dirname(program) : null;
}

async function inGog(games: GamePlaces['gog']): Promise<FoundGame[]> {
  const found = await Promise.all(
    games.map(async ({ name, folder, exe }) => {
      const program = (await gogProgram(folder)) ?? exe;
      return (await isFile(program)) ? { title: name.slice(0, 100), launch: 'exe' as const, launchTarget: program, from: 'Installed with GOG' } : null;
    }),
  );
  return found.filter((game) => game !== null);
}

/** GOG games often start a small launcher first. Its info file also names the game itself. */
async function gogProgram(folder: string): Promise<string | null> {
  const info = (await names(folder)).find((name) => /^goggame-\d+\.info$/i.test(name));
  if (!info) return null;
  try {
    const { playTasks } = JSON.parse(await readFile(join(folder, info), 'utf8')) as { playTasks?: { category?: string; type?: string; path?: string; arguments?: string }[] };
    const task = playTasks?.find((t) => t.category === 'game' && t.type === 'FileTask' && t.path?.toLowerCase().endsWith('.exe') && !t.arguments);
    const path = task?.path ? win32.normalize(win32.join(folder, task.path)) : null;
    return path && path.toLowerCase().startsWith(folder.toLowerCase()) && (await isFile(path)) ? path : null;
  } catch {
    return null;
  }
}

/** Every folder inside a games folder counts as one game, when there is a program in it that can be the game. */
async function inFolder(folder: string): Promise<FoundGame[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  const found: FoundGame[] = [];
  for (const entry of entries.filter((e) => e.isDirectory()).slice(0, MAX_GAMES)) {
    const exe = await biggestProgram(win32.join(folder, entry.name));
    if (exe) found.push({ title: cleanTitle(entry.name), launch: 'exe', launchTarget: exe, from: `Found in ${folder}` });
  }
  return found;
}

/** The game itself is nearly always the biggest program in its folder. */
export async function biggestProgram(folder: string): Promise<string | null> {
  let best: { path: string; size: number } | null = null;
  let left = MAX_FILES_PER_GAME;
  let level = [folder];
  for (let depth = 0; depth < MAX_DEPTH && level.length > 0 && left > 0; depth++) {
    const next: string[] = [];
    for (const current of level) {
      for (const entry of await readdir(current, { withFileTypes: true }).catch(() => [])) {
        if (--left <= 0) break;
        const path = win32.join(current, entry.name);
        if (entry.isDirectory()) {
          if (!NOT_A_GAME_FOLDER.test(entry.name)) next.push(path);
        } else if (entry.name.toLowerCase().endsWith('.exe') && !NOT_A_GAME.test(entry.name)) {
          const size = await stat(path).then((s) => s.size, () => 0);
          if (size > (best?.size ?? 0)) best = { path, size };
        }
      }
    }
    level = next;
  }
  return best?.path ?? null;
}

// ---- One file that the person dropped or chose -----------------------------------------------------------

/** What Windows says about a .lnk file. */
export interface Shortcut {
  target: string;
  args?: string;
}

/** Turns a program or shortcut into a game, or gives a reason in plain words why it is none. */
export async function gameFromFile(path: string, readShortcut: (path: string) => Shortcut): Promise<FoundGame | { problem: string }> {
  const type = win32.extname(path).toLowerCase();
  const name = cleanTitle(win32.basename(path, win32.extname(path)));
  if (type === '.exe') return { title: titleOfProgram(path), launch: 'exe', launchTarget: path, from: path };
  if (type === '.bat' || type === '.cmd') return { problem: 'This file can run anything, so Ownstream does not start it. Choose the program (.exe) of the game instead.' };
  if (type === '.url') {
    const link = /^URL=(.+)$/im.exec(await readFile(path, 'utf8').catch(() => ''))?.[1].trim() ?? '';
    return gameFromLink(link, name) ?? { problem: 'This shortcut opens a website, not a game. Choose the game itself, or its Steam or Epic shortcut.' };
  }
  if (type !== '.lnk') return { problem: 'This is not a game. Choose a program (.exe) or the shortcut of a game.' };

  let shortcut: Shortcut;
  try {
    shortcut = readShortcut(path);
  } catch {
    return { problem: 'Windows could not read this shortcut. Choose the program of the game instead.' };
  }
  const { target } = shortcut;
  const args = shortcut.args?.trim() ?? '';
  const steamId = /steam\.exe$/i.test(target) ? /-applaunch\s+(\d{1,10})|steam:\/\/rungameid\/(\d{1,10})/i.exec(args) : null;
  if (steamId) return gameFromLink(`steam://rungameid/${steamId[1] ?? steamId[2]}`, name)!;
  if (!target.toLowerCase().endsWith('.exe')) return { problem: 'This shortcut does not start a program. Choose the program of the game instead.' };
  if (args) return { title: name, launch: 'command', launchTarget: `start "" "${target}" ${args}`, from: path };
  return { title: name, launch: 'exe', launchTarget: target, from: target };
}

function gameFromLink(link: string, title: string): FoundGame | null {
  const steam = /^steam:\/\/(?:rungameid|run|launch)\/(\d{1,10})/i.exec(link);
  if (steam) return { title, launch: 'steam', launchTarget: `steam://rungameid/${steam[1]}`, from: 'Steam' };
  if (/^com\.epicgames\.launcher:\/\/apps\//i.test(link)) return { title, launch: 'epic', launchTarget: link, from: 'Epic Games' };
  return null;
}

// ---- Windows ---------------------------------------------------------------------------------------------

const GOG_KEY = 'HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games';

/** The places of this PC: from the registry, the usual folder names on every drive, and the user's own folders. */
export async function placesOnThisPc(ownFolders: readonly string[]): Promise<GamePlaces> {
  if (process.platform !== 'win32') return { steam: null, epicManifests: null, gog: [], folders: [...ownFolders] };
  const [steam, gog] = await Promise.all([registry('HKCU\\Software\\Valve\\Steam', ['/v', 'SteamPath']), registry(GOG_KEY, ['/s'])]);
  const drives = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((letter) => `${letter}:\\`);
  const usual = drives.flatMap((drive) => ['Games', 'GOG Games', 'XboxGames'].map((name) => drive + name));
  const present = await Promise.all(usual.map(async (folder) => ((await stat(folder).catch(() => null))?.isDirectory() ? folder : null)));
  const folders = [...ownFolders, ...present.filter((folder) => folder !== null)];
  return {
    steam: steam[0]?.values.steampath?.replaceAll('/', '\\') ?? null,
    epicManifests: join(process.env.ProgramData ?? 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests'),
    gog: gog.flatMap(({ values }) => (values.gamename && values.path && values.exe && !values.dependson ? [{ name: values.gamename, folder: values.path, exe: values.exe }] : [])),
    folders: [...new Map(folders.map((folder) => [folder.toLowerCase(), folder])).values()],
  };
}

interface RegistryKey {
  key: string;
  /** By lower case name. */
  values: Record<string, string>;
}

function registry(key: string, options: string[]): Promise<RegistryKey[]> {
  return new Promise((resolve) => {
    execFile('reg.exe', ['query', key, ...options], { windowsHide: true, timeout: 5_000 }, (_err, out) => resolve(parseRegistry(String(out))));
  });
}

/** The output of "reg query": a line with the key, then its values with four spaces in front. */
export function parseRegistry(text: string): RegistryKey[] {
  const keys: RegistryKey[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (/^HKEY_/.test(line)) keys.push({ key: line.trim(), values: {} });
    const value = /^ {4}(.+?) {4}REG_\w+(?: {4}(.*))?$/.exec(line);
    if (value && keys.length > 0) keys.at(-1)!.values[value[1].toLowerCase()] = (value[2] ?? '').trim();
  }
  return keys;
}

const names = (folder: string) => readdir(folder).catch(() => [] as string[]);
const isFile = (path: string) => stat(path).then((s) => s.isFile(), () => false);
