import { wait } from './wait';

export interface PairingCode {
  code: string;
  pairingSecret: string;
  /** How long the code can still be claimed, measured with the server's clock. */
  validForMs: number;
  pollIntervalSeconds: number;
}

export type PairingStatus = { status: 'pending' } | { status: 'expired' } | { status: 'paired'; deviceToken: string };

export interface DeviceInfo {
  name: string;
  ownerName: string | null;
}

/** A refused or failed request. status is null when the server could not be reached at all. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
  }
}

export interface ServerApiOptions {
  /** A free Render server needs up to a minute to wake up. */
  timeoutMs?: number;
  slowAfterMs?: number;
  /** Told when a request takes long, and again when it is over. */
  onSlow?: (slow: boolean) => void;
}

type Json = Record<string, unknown>;

/** The few REST routes the host uses. Everything else goes over the realtime connection. */
export class ServerApi {
  private slowRequests = 0;

  constructor(
    private readonly serverUrl: string,
    private readonly options: ServerApiOptions = {},
  ) {}

  async createPairingCode(hostName: string, hostOs: string, signal?: AbortSignal): Promise<PairingCode> {
    const { body, serverTime } = await this.request('POST', '/api/host/pairing-code', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hostName: hostName.slice(0, 60), hostOs: hostOs.slice(0, 60) }),
      signal,
    });
    const expiresAt = Date.parse(String(body.expiresAt));
    const seconds = Number(body.pollIntervalSeconds);
    if (!/^\d{6}$/.test(String(body.code)) || typeof body.pairingSecret !== 'string' || Number.isNaN(expiresAt)) {
      throw new ApiError('The server sent an answer this app does not understand', 200);
    }
    return {
      code: String(body.code),
      pairingSecret: body.pairingSecret,
      // The clock of this PC may be wrong, so the two server times are compared with each other.
      validForMs: Math.max(0, expiresAt - serverTime),
      pollIntervalSeconds: Number.isFinite(seconds) && seconds > 0 ? seconds : 6,
    };
  }

  async pairingStatus(code: string, pairingSecret: string, signal?: AbortSignal): Promise<PairingStatus> {
    const { body } = await this.request('GET', `/api/host/pairing-status/${code}`, {
      headers: { 'X-Pairing-Secret': pairingSecret },
      signal,
    });
    if (body.status === 'paired' && typeof body.deviceToken === 'string') return { status: 'paired', deviceToken: body.deviceToken };
    return { status: body.status === 'expired' ? 'expired' : 'pending' };
  }

  async device(token: string): Promise<DeviceInfo> {
    const { body } = await this.request('GET', '/api/host/device', { headers: { Authorization: `Device ${token}` } });
    return { name: String(body.name ?? ''), ownerName: typeof body.ownerName === 'string' ? body.ownerName : null };
  }

  async unpair(token: string): Promise<void> {
    await this.request('DELETE', '/api/host/device', { headers: { Authorization: `Device ${token}` } });
  }

  // The answers are checked where they are used, in games/library.ts.

  async games(token: string): Promise<unknown[]> {
    return listIn((await this.request('GET', '/api/host/games', { headers: { Authorization: `Device ${token}` } })).body.games);
  }

  async searchGames(token: string, text: string): Promise<unknown[]> {
    const path = `/api/host/games/search?q=${encodeURIComponent(text)}`;
    return listIn((await this.request('GET', path, { headers: { Authorization: `Device ${token}` } })).body.results);
  }

  addGame(token: string, game: object): Promise<unknown> {
    return this.sendGame('POST', '/api/host/games', token, game);
  }

  changeGame(token: string, id: string, change: object): Promise<unknown> {
    return this.sendGame('PATCH', `/api/host/games/${encodeURIComponent(id)}`, token, change);
  }

  async removeGame(token: string, id: string): Promise<void> {
    await this.request('DELETE', `/api/host/games/${encodeURIComponent(id)}`, { headers: { Authorization: `Device ${token}` } });
  }

  private async sendGame(method: string, path: string, token: string, game: object): Promise<unknown> {
    const headers = { Authorization: `Device ${token}`, 'Content-Type': 'application/json' };
    return (await this.request(method, path, { headers, body: JSON.stringify(game) })).body;
  }

  private async request(
    method: string,
    path: string,
    init: { headers: Record<string, string>; body?: string; signal?: AbortSignal },
  ): Promise<{ body: Json; serverTime: number }> {
    const timeout = AbortSignal.timeout(this.options.timeoutMs ?? 90_000);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    const finished = new AbortController();
    void this.watchSlowness(finished.signal);
    try {
      const res = await fetch(this.serverUrl + path, { ...init, method, signal, redirect: 'error' });
      const body = readJson(await res.text());
      if (!res.ok) throw new ApiError(messageFrom(body, res.status), res.status, retryAfter(res.headers.get('retry-after')));
      const date = Date.parse(res.headers.get('date') ?? '');
      return { body, serverTime: Number.isNaN(date) ? Date.now() : date };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError('The server cannot be reached', null);
    } finally {
      finished.abort();
    }
  }

  private async watchSlowness(finished: AbortSignal): Promise<void> {
    await wait(this.options.slowAfterMs ?? 5_000, finished);
    if (finished.aborted) return;
    if (++this.slowRequests === 1) this.options.onSlow?.(true);
    await new Promise<void>((resolve) => finished.addEventListener('abort', () => resolve(), { once: true }));
    if (--this.slowRequests === 0) this.options.onSlow?.(false);
  }
}

const listIn = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function readJson(text: string): Json {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {};
  } catch {
    return {};
  }
}

function messageFrom(body: Json, status: number): string {
  const message = Array.isArray(body.message) ? body.message.join('. ') : body.message;
  return typeof message === 'string' && message ? message : `The server answered with status ${status}`;
}

function retryAfter(header: string | null): number | null {
  const seconds = Number(header);
  return header && Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 300) : null;
}
