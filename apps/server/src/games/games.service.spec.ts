import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FindOperator, Repository } from 'typeorm';
import { STEAM_COVER_BASE } from '@ownstream/shared';
import { GameEntity, StreamProfileEntity } from '../database/entities';
import type { HostRegistry } from '../realtime/host-registry.service';
import { CoversService } from './covers.service';
import { GamesService, MAX_GAMES } from './games.service';
import { launchTargetError } from './launch-target';
import { RawgService } from './rawg.service';
import { steamAppId, SteamCoversService } from './steam-covers.service';

const HOST = '11111111-1111-4111-8111-111111111111';
const RAWG_PICTURE = 'https://media.rawg.io/media/games/a/b.jpg';
const COVER = `${STEAM_COVER_BASE}steam/apps/1259420/library_600x900_2x.jpg?t=1`;

describe('launch target checks', () => {
  it.each([
    ['steam', 'steam://rungameid/1259420'],
    ['epic', 'com.epicgames.launcher://apps/Fortnite?action=launch&silent=true'],
    ['exe', 'C:\\Games\\Mafia\\game.exe'],
    ['command', '"C:\\Games\\Tool\\run.exe" --windowed'],
  ] as const)('accepts a valid %s target', (launch, target) => {
    expect(launchTargetError(launch, target)).toBeNull();
  });

  it.each([
    ['steam', 'steam://install/1259420'],
    ['steam', 'https://store.steampowered.com/app/1259420'],
    ['exe', 'game.exe'],
    ['exe', 'C:\\Games\\..\\Windows\\System32\\cmd.exe'],
    ['exe', 'C:\\Games\\Mafia\\game.bat'],
    ['epic', 'https://example.com/fortnite'],
    ['command', '   '],
    ['command', 'start notepad'],
    ['command', '"C:\\Games\\a.exe" & calc'],
    ['epic', 'C:\\Users\\Usaid\\Desktop\\Fortnite.lnk'],
    ['command', 'start game\r\ndel C:\\important'],
  ] as const)('refuses an invalid %s target: %s', (launch, target) => {
    expect(launchTargetError(launch, target)).not.toBeNull();
  });
});

describe('GamesService', () => {
  const PC = { id: HOST, userId: 'user-1' };
  const ADD = { title: 'Days Gone', launch: 'steam', launchTarget: 'steam://rungameid/1259420' } as const;
  let games: { find: jest.Mock; findOneBy: jest.Mock; count: jest.Mock; create: jest.Mock; save: jest.Mock; update: jest.Mock; delete: jest.Mock };
  let profiles: { findOneBy: jest.Mock };
  let rawg: { search: jest.Mock; detail: jest.Mock };
  let covers: { find: jest.Mock; onResults: jest.Mock; needsCover: jest.Mock };
  let registry: { emitToUser: jest.Mock };
  let service: GamesService;

  beforeEach(() => {
    games = {
      find: jest.fn(async () => []),
      findOneBy: jest.fn(async () => null),
      count: jest.fn(async () => 0),
      create: jest.fn((d: Partial<GameEntity>) => ({ ...d })),
      save: jest.fn(async (d: Partial<GameEntity>) => ({ id: 'g1', ...d })),
      update: jest.fn(async () => undefined),
      delete: jest.fn(async () => ({ affected: 1 })),
    };
    profiles = { findOneBy: jest.fn(async () => ({ id: 'p1' })) };
    rawg = {
      search: jest.fn(),
      detail: jest.fn(async () => ({
        rawgId: 3328,
        title: 'Days Gone',
        coverUrl: RAWG_PICTURE,
        released: '2019-04-26',
        description: 'Ride and survive.',
        genres: ['Action', 'Adventure'],
      })),
    };
    covers = { find: jest.fn(async () => null), onResults: jest.fn(async (_q, r) => r), needsCover: jest.fn(() => false) };
    registry = { emitToUser: jest.fn() };
    service = new GamesService(
      games as unknown as Repository<GameEntity>,
      profiles as unknown as Repository<StreamProfileEntity>,
      rawg as unknown as RawgService,
      covers as unknown as CoversService,
      registry as unknown as HostRegistry,
    );
  });

  it('adds a game to the PC that asks, with the details of RAWG and the real cover', async () => {
    covers.find.mockResolvedValue(COVER);
    const game = await service.add(PC, { ...ADD, title: undefined, rawgId: 3328 });

    expect(game).toMatchObject({ title: 'Days Gone', genres: ['Action', 'Adventure'], released: '2019-04-26', coverUrl: COVER, hostDeviceId: HOST });
    expect(game).not.toHaveProperty('userId');
    expect(registry.emitToUser).toHaveBeenCalledWith('user-1', 'games:changed', {});
  });

  it('keeps the RAWG picture when there is no real cover', async () => {
    await expect(service.add(PC, { ...ADD, rawgId: 3328 })).resolves.toMatchObject({ coverUrl: RAWG_PICTURE });
  });

  it('still adds the game by hand when RAWG is down and a title is given', async () => {
    rawg.detail.mockRejectedValue(new ServiceUnavailableException());
    await expect(service.add(PC, { ...ADD, rawgId: 3328 })).resolves.toMatchObject({ title: 'Days Gone', rawgId: 3328, genres: [] });
  });

  it('needs a title when RAWG cannot help', async () => {
    rawg.detail.mockRejectedValue(new ServiceUnavailableException());
    await expect(service.add(PC, { ...ADD, title: undefined, rawgId: 3328 })).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(service.add(PC, { ...ADD, title: undefined })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a launch target that does not match its type, and a game that is already there', async () => {
    await expect(service.add(PC, { title: 'X', launch: 'exe', launchTarget: 'notepad' })).rejects.toBeInstanceOf(BadRequestException);
    games.find.mockResolvedValue([{ id: 'g0', title: 'Days Gone' }]);
    await expect(service.add(PC, ADD)).rejects.toThrow('already in your library as Days Gone');
    expect(games.save).not.toHaveBeenCalled();
  });

  it('counts a game saved for any PC, and the same game of the search, as already there', async () => {
    games.find.mockResolvedValue([{ id: 'g0', title: 'Grand Theft Auto: Vice City' }]);
    await expect(service.add(PC, { ...ADD, rawgId: 3328 })).rejects.toBeInstanceOf(ConflictException);
    const { where } = games.find.mock.calls[0][0];
    expect(where).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: 'user-1', hostDeviceId: HOST, launchTarget: expect.anything() }),
        expect.objectContaining({ userId: 'user-1', hostDeviceId: expect.objectContaining({ _type: 'isNull' }), launchTarget: expect.anything() }),
        expect.objectContaining({ userId: 'user-1', hostDeviceId: HOST, rawgId: 3328 }),
        expect.objectContaining({ userId: 'user-1', hostDeviceId: expect.objectContaining({ _type: 'isNull' }), rawgId: 3328 }),
      ]),
    );
  });

  it('lets a game keep its own launch target when it is changed', async () => {
    const saved = { id: 'g1', userId: 'user-1', hostDeviceId: HOST, title: 'Days Gone', launch: 'steam', launchTarget: 'steam://rungameid/1', rawgId: null };
    games.findOneBy.mockResolvedValue(saved);
    games.find.mockResolvedValue([{ id: 'g1', title: 'Days Gone' }]);
    await expect(service.change(PC, 'g1', { launchTarget: 'steam://rungameid/2' })).resolves.toBeDefined();
    games.find.mockResolvedValue([{ id: 'g2', title: 'Other game' }]);
    await expect(service.change(PC, 'g1', { launchTarget: 'steam://rungameid/3' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('limits the size of the library', async () => {
    games.count.mockResolvedValue(MAX_GAMES);
    await expect(service.add(PC, ADD)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('shows a PC only its own games and those saved for any PC', async () => {
    await service.listOn(PC);
    const { where } = games.find.mock.calls[0][0];
    expect(where).toHaveLength(2);
    expect(where[0]).toEqual({ userId: 'user-1', hostDeviceId: HOST });
    expect(where[1]).toMatchObject({ userId: 'user-1', hostDeviceId: { _type: 'isNull' } });
  });

  it('checks a changed launch target against the saved launch type', async () => {
    const saved = { id: 'g1', userId: 'user-1', hostDeviceId: null, launch: 'steam', launchTarget: 'steam://rungameid/1' };
    games.findOneBy.mockImplementation(async (where: unknown) => (Array.isArray(where) ? { ...saved } : null));

    await expect(service.change(PC, 'g1', { launchTarget: 'C:\\Games\\x.exe' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.change(PC, 'g1', { launch: 'exe', launchTarget: 'C:\\Games\\x.exe' })).resolves.toMatchObject({
      launch: 'exe',
      launchTarget: 'C:\\Games\\x.exe',
      hostDeviceId: HOST,
    });
  });

  it('filters the library by title, favourite, genre and host', async () => {
    await service.list('user-1', { q: '50%_off', favorite: true, genre: 'Action', hostDeviceId: HOST });

    const { where, order } = games.find.mock.calls[0][0];
    expect(where.userId).toBe('user-1');
    expect((where.title as FindOperator<string>).value).toBe('%50\\%\\_off%');
    expect(where.isFavorite).toBe(true);
    expect((where.genres as FindOperator<string[]>).value).toEqual(['Action']);
    expect(where.hostDeviceId).toBe(HOST);
    expect(order).toEqual({ isFavorite: 'DESC', title: 'ASC' });
  });

  it('gives older games their real cover, and looks each one up only once', async () => {
    covers.needsCover.mockReturnValue(true);
    covers.find.mockResolvedValueOnce(COVER);
    games.find.mockResolvedValue([{ id: 'g1', title: 'Days Gone', coverUrl: RAWG_PICTURE }, { id: 'g2', title: 'My own game', coverUrl: null }]);

    const [first, second] = await service.list('user-1', {});
    expect([first.coverUrl, second.coverUrl]).toEqual([COVER, null]);
    expect(games.update).toHaveBeenCalledWith({ id: 'g1' }, { coverUrl: COVER });
    await service.list('user-1', {});
    expect(covers.find).toHaveBeenCalledTimes(2);
  });

  it('lets the website change favourites, notes and the stream profile of its own games', async () => {
    games.findOneBy.mockResolvedValue({ id: 'g1', userId: 'user-1', launchTarget: 'steam://rungameid/1' });
    await expect(service.update('user-1', 'g1', { isFavorite: true, notes: 'Chapter 3' })).resolves.toMatchObject({ isFavorite: true, notes: 'Chapter 3', launchTarget: 'steam://rungameid/1' });
    profiles.findOneBy.mockResolvedValueOnce(null);
    await expect(service.update('user-1', 'g1', { profileId: 'p2' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it("returns 404 for another user's game", async () => {
    await expect(service.update('user-2', 'g1', { isFavorite: true })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.change(PC, 'g1', { title: 'Mine' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove(PC, 'g1')).rejects.toBeInstanceOf(NotFoundException);
    expect(games.delete).not.toHaveBeenCalled();
  });
});

describe('real covers', () => {
  const steamItem = (appid: number, file = 'library_600x900_2x.jpg') => ({ appid, assets: { asset_url_format: `steam/apps/${appid}/\${FILENAME}?t=1`, library_capsule_2x: file } });
  let fetchSpy: jest.SpyInstance;
  let asked: string[];

  /** Answers Steam and RAWG by the end of the path. */
  const answer = (table: Record<string, unknown>) =>
    fetchSpy.mockImplementation(async (url: URL) => {
      asked.push(url.pathname);
      const key = Object.keys(table).find((k) => url.pathname.includes(k));
      return reply(key ? 200 : 404, key ? table[key] : {});
    });
  const covers = (key: string | undefined = 'k') => new CoversService(rawgWith(key), new SteamCoversService());

  beforeEach(() => {
    asked = [];
    fetchSpy = jest.spyOn(global, 'fetch');
  });
  afterEach(() => fetchSpy.mockRestore());

  it('reads the Steam number from a launch link and from a store page', () => {
    expect(steamAppId('steam://rungameid/50130')).toBe(50130);
    expect(steamAppId('https://store.steampowered.com/app/1030840/Mafia_Definitive_Edition')).toBe(1030840);
    expect(steamAppId('C:\\Games\\mafia.exe')).toBeNull();
  });

  it('takes the cover of the Steam page that RAWG lists, also when its address has a random folder', async () => {
    answer({ '/stores': { results: [{ url: 'https://www.gog.com/game/x' }, { url: 'https://store.steampowered.com/app/1091500/' }] }, GetItems: { response: { store_items: [steamItem(1091500, '6399de/library_capsule_2x.jpg')] } } });
    await expect(covers().find({ title: 'Cyberpunk 2077', rawgId: 41494, launchTarget: 'D:\\Games\\Cyberpunk2077.exe' })).resolves.toBe(`${STEAM_COVER_BASE}steam/apps/1091500/6399de/library_capsule_2x.jpg?t=1`);
  });

  it('never takes the cover of another game with a similar title', async () => {
    answer({ storesearch: { items: [{ id: 1030830, name: 'Mafia II: Definitive Edition', type: 'app' }] }, GetItems: { response: { store_items: [steamItem(1030830)] } } });
    await expect(covers().find({ title: 'Mafia II', rawgId: null, launchTarget: null })).resolves.toBeNull();
    await expect(covers().find({ title: 'Mafia II – Definitive Edition', rawgId: null, launchTarget: null })).resolves.toContain('/1030830/');
  });

  it('puts real covers on search results and leaves the rest as they are', async () => {
    answer({ storesearch: { items: [{ id: 12210, name: 'Grand Theft Auto IV', type: 'app' }] }, GetItems: { response: { store_items: [steamItem(12210)] } } });
    const result = (rawgId: number, title: string) => ({ rawgId, title, coverUrl: RAWG_PICTURE, released: null });
    const found = await covers().onResults('gta iv', [result(1, 'Grand Theft Auto IV'), result(2, 'Fortnite')]);
    expect(found.map((r) => r.coverUrl)).toEqual([`${STEAM_COVER_BASE}steam/apps/12210/library_600x900_2x.jpg?t=1`, RAWG_PICTURE]);
  });

  it('gives no cover instead of an error when Steam is down, and asks nobody without a RAWG key', async () => {
    fetchSpy.mockRejectedValue(new Error('network down'));
    await expect(covers().find({ title: 'Mafia', rawgId: 1, launchTarget: 'steam://rungameid/1' })).resolves.toBeNull();
    fetchSpy.mockClear();
    await expect(new CoversService(rawgWith(undefined), new SteamCoversService()).find({ title: 'Mafia', rawgId: 1, launchTarget: null })).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

const rawgWith = (key?: string) => new RawgService({ get: () => key } as unknown as ConfigService<never, true>);
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('RawgService', () => {
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    fetchSpy = jest.spyOn(global, 'fetch');
  });
  afterEach(() => fetchSpy.mockRestore());

  it('maps search results and caches them', async () => {
    fetchSpy.mockResolvedValue(reply(200, { results: [{ id: 3328, name: 'Days Gone', background_image: 'https://c/x.jpg', released: '2019-04-26' }] }));
    const rawg = rawgWith('test-key');

    const first = await rawg.search('Days Gone');
    const second = await rawg.search('  days gone ');

    expect(first).toEqual([{ rawgId: 3328, title: 'Days Gone', coverUrl: 'https://c/x.jpg', released: '2019-04-26' }]);
    expect(second).toBe(first);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetchSpy.mock.calls[0][0]));
    expect(url.origin + url.pathname).toBe('https://api.rawg.io/api/games');
    expect(url.searchParams.get('search')).toBe('Days Gone');
    expect(url.searchParams.get('key')).toBe('test-key');
  });

  it('maps game details with genres', async () => {
    fetchSpy.mockResolvedValue(reply(200, { id: 1, name: 'Mafia', description_raw: 'Story', genres: [{ name: 'Action' }] }));

    await expect(rawgWith('k').detail(1)).resolves.toMatchObject({ title: 'Mafia', description: 'Story', genres: ['Action'] });
  });

  it('turns RAWG failures and a missing key into a clear 503', async () => {
    fetchSpy.mockResolvedValue(reply(500, {}));
    await expect(rawgWith('k').search('mafia')).rejects.toBeInstanceOf(ServiceUnavailableException);
    fetchSpy.mockRejectedValue(new Error('network down'));
    await expect(rawgWith('k').search('other')).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(rawgWith(undefined).search('mafia')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('asks a second time when RAWG drops a request', async () => {
    fetchSpy.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(reply(200, { results: [] }));
    await expect(rawgWith('k').search('mafia')).resolves.toEqual([]);
  });

  it('gives 404 for a RAWG ID that does not exist', async () => {
    fetchSpy.mockResolvedValue(reply(404, {}));
    await expect(rawgWith('k').detail(999999999)).rejects.toBeInstanceOf(NotFoundException);
  });
});
