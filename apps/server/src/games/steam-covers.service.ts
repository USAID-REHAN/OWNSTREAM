import { Injectable, Logger } from '@nestjs/common';
import { STEAM_COVER_BASE } from '@ownstream/shared';

const STORE_SEARCH = 'https://store.steampowered.com/api/storesearch/';
const STORE_ITEMS = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/';
const TIMEOUT_MS = 5_000;

interface StoreItem {
  appid: number;
  assets?: { asset_url_format?: string; library_capsule?: string; library_capsule_2x?: string };
}

/** "Mafia™: Definitive Edition" and "mafia definitive edition" are the same game, "Mafia II" is not. */
export const sameTitleKey = (title: string): string =>
  title
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[™®©]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The number in steam://rungameid/50130 or in https://store.steampowered.com/app/50130/Mafia_II. */
export function steamAppId(link: string | null | undefined): number | null {
  const id = /^(?:steam:\/\/rungameid\/|https?:\/\/store\.steampowered\.com\/app\/)(\d{1,10})(?:\/|$|\?)/.exec(link ?? '')?.[1];
  return id ? Number(id) : null;
}

/**
 * Finds the portrait cover of a game: the picture with its name on it. RAWG has no such picture, only wide
 * screenshots and artwork, so it comes from the public Steam store. No key is needed. Every failure gives
 * no cover instead of an error, because a missing picture must never stop a game from being added.
 */
@Injectable()
export class SteamCoversService {
  private readonly logger = new Logger('SteamCovers');

  /** Covers by app ID. Newer games keep theirs under a random folder name, so the address has to be asked for. */
  async byAppId(appIds: number[]): Promise<Map<number, string>> {
    const covers = new Map<number, string>();
    if (appIds.length === 0) return covers;
    const input = {
      ids: appIds.map((appid) => ({ appid })),
      context: { language: 'english', country_code: 'US' },
      data_request: { include_assets: true },
    };
    const body = await this.get<{ response?: { store_items?: StoreItem[] } }>(STORE_ITEMS, { input_json: JSON.stringify(input) });
    for (const { appid, assets } of body?.response?.store_items ?? []) {
      const file = assets?.library_capsule_2x ?? assets?.library_capsule;
      if (file && assets?.asset_url_format) covers.set(appid, STEAM_COVER_BASE + assets.asset_url_format.replace('${FILENAME}', file));
    }
    return covers;
  }

  /** App IDs of the Steam games that a search finds, by title. Only an equal title counts as the same game. */
  async idsByTitle(search: string): Promise<Map<string, number>> {
    const body = await this.get<{ items?: { id: number; name: string; type: string }[] }>(STORE_SEARCH, { term: search, l: 'english', cc: 'US' });
    const ids = new Map<string, number>();
    for (const item of body?.items ?? []) {
      const key = sameTitleKey(item.name);
      if (item.type === 'app' && !ids.has(key)) ids.set(key, item.id);
    }
    return ids;
  }

  private async get<T>(address: string, params: Record<string, string>): Promise<T | null> {
    const url = new URL(address);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' } });
      if (response.ok) return (await response.json()) as T;
      this.logger.warn(`Steam answered ${response.status}`);
    } catch (err) {
      this.logger.warn(`Steam request failed: ${(err as Error).name}`);
    }
    return null;
  }
}
