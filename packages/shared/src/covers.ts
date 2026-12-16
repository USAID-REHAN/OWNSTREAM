/** Where the portrait covers of Steam are stored. */
export const STEAM_COVER_BASE = 'https://shared.fastly.steamstatic.com/store_item_assets/';

const COVER_HOSTS = ['shared.fastly.steamstatic.com', 'media.rawg.io'];

/**
 * True for a real portrait cover, which already shows the name of the game. False for a picture from RAWG:
 * that is a wide screenshot or artwork, so the apps write the name of the game on it themselves.
 */
export function isTitleCover(url: string | null): boolean {
  return url !== null && url.startsWith(STEAM_COVER_BASE);
}

/** The host app loads a picture only from the two places the server takes covers from. */
export function isCoverUrl(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && COVER_HOSTS.includes(hostname);
  } catch {
    return false;
  }
}

/** RAWG keeps a small version of every picture. The original can be 4K and several megabytes. */
export function smallCover(url: string): string {
  return url.replace(/^https:\/\/media\.rawg\.io\/media\/(games|screenshots)\//, 'https://media.rawg.io/media/resize/640/-/$1/');
}
