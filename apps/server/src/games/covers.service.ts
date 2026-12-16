import { Injectable } from '@nestjs/common';
import { isTitleCover } from '@ownstream/shared';
import { RawgSearchResult, RawgService } from './rawg.service';
import { sameTitleKey, steamAppId, SteamCoversService } from './steam-covers.service';

/** Each one costs a RAWG request, and the free plan has a monthly limit. */
const STORE_PAGES_PER_SEARCH = 4;

export interface CoverQuestion {
  title: string;
  rawgId: number | null;
  launchTarget: string | null;
}

/** Puts the real cover on games. Off without a RAWG key, so a server without one (as in the tests) stays offline. */
@Injectable()
export class CoversService {
  constructor(
    private readonly rawg: RawgService,
    private readonly steam: SteamCoversService,
  ) {}

  /**
   * The cover of one game, or null. The surest way comes first: the Steam number it starts with, then the
   * Steam page that RAWG lists for exactly this game, and only then a Steam game with the same title.
   */
  async find(game: CoverQuestion): Promise<string | null> {
    if (!this.rawg.ready) return null;
    const ways: (() => Promise<number | null | undefined>)[] = [
      async () => steamAppId(game.launchTarget),
      async () => (game.rawgId ? this.rawg.steamId(game.rawgId) : null),
      async () => (await this.steam.idsByTitle(game.title)).get(sameTitleKey(game.title)),
    ];
    for (const way of ways) {
      const id = await way();
      const cover = id ? (await this.steam.byAppId([id])).get(id) : undefined;
      if (cover) return cover;
    }
    return null;
  }

  /**
   * Search results with their real covers. One Steam search finds most of them by title. For the first few
   * that it misses, such as "Mafia II" (Steam calls it "Mafia II (Classic)"), RAWG is asked for the Steam page.
   */
  async onResults(search: string, results: RawgSearchResult[]): Promise<RawgSearchResult[]> {
    if (!this.rawg.ready || results.length === 0) return results;
    const byTitle = await this.steam.idsByTitle(search);
    const ids = new Map(results.map((result) => [result.rawgId, byTitle.get(sameTitleKey(result.title)) ?? null]));
    const missed = results.filter((result) => ids.get(result.rawgId) === null).slice(0, STORE_PAGES_PER_SEARCH);
    await Promise.all(missed.map(async ({ rawgId }) => ids.set(rawgId, await this.rawg.steamId(rawgId))));

    const covers = await this.steam.byAppId([...new Set([...ids.values()].filter((id) => id !== null))]);
    return results.map((result) => ({ ...result, coverUrl: covers.get(ids.get(result.rawgId) ?? 0) ?? result.coverUrl }));
  }

  /** Games that were added before real covers existed still have a wide RAWG picture, or none. */
  needsCover(game: { coverUrl: string | null }): boolean {
    return this.rawg.ready && !isTitleCover(game.coverUrl);
  }
}
