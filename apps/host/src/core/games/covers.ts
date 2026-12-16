import { isCoverUrl, smallCover } from '@ownstream/shared';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const MAX_BYTES = 4_000_000;
const TIMEOUT_MS = 15_000;

/**
 * Pictures for the window. The page itself may not load anything from the internet, so the app loads a
 * cover once, only from the two places the server takes them from, and keeps it on this PC.
 */
export class CoverCache {
  private readonly loading = new Map<string, Promise<string | null>>();

  constructor(private readonly folder: string) {}

  /** The picture as a data: address, or null when there is none. */
  get(url: string): Promise<string | null> {
    if (!isCoverUrl(url)) return Promise.resolve(null);
    const running = this.loading.get(url);
    if (running) return running;
    const work = this.load(smallCover(url)).catch(() => null);
    this.loading.set(url, work);
    void work.finally(() => this.loading.delete(url));
    return work;
  }

  private async load(url: string): Promise<string | null> {
    const file = join(this.folder, createHash('sha256').update(url).digest('hex').slice(0, 32));
    const saved = await readFile(file).catch(() => null);
    const bytes = saved ?? (await download(url));
    const type = imageType(bytes);
    if (!type) return null;
    if (!saved) {
      await mkdir(this.folder, { recursive: true });
      await writeFile(file, bytes).catch(() => undefined);
    }
    return `data:${type};base64,${bytes.toString('base64')}`;
  }
}

async function download(url: string): Promise<Buffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' });
  if (!response.ok || Number(response.headers.get('content-length') ?? 0) > MAX_BYTES) throw new Error('No picture');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error('The picture is too big');
  return bytes;
}

/** Looks at the first bytes, because the address and the headers can say anything. */
export function imageType(bytes: Buffer): string | null {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'image/png';
  if (bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}
