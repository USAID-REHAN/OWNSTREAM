import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IceServers } from '@ownstream/shared';
import { EnvironmentVariables } from '../config/env.validation';

export interface IceSettings {
  STUN_URLS?: string;
  TURN_URL?: string;
  TURN_USERNAME?: string;
  TURN_CREDENTIAL?: string;
}

const list = (urls = ''): string[] =>
  urls
    .split(',')
    .map((url) => url.trim())
    .filter(Boolean);

/** The STUN and TURN servers that are written in the settings, with a password that stays the same. */
export function iceServersFrom(settings: IceSettings): IceServers {
  const servers: IceServers = [];
  const stun = list(settings.STUN_URLS);
  if (stun.length > 0) servers.push({ urls: stun });
  const turn = list(settings.TURN_URL);
  if (turn.length > 0 && settings.TURN_USERNAME && settings.TURN_CREDENTIAL) {
    servers.push({ urls: turn, username: settings.TURN_USERNAME, credential: settings.TURN_CREDENTIAL });
  }
  return servers;
}

const CLOUDFLARE = 'https://rtc.live.cloudflare.com/v1/turn/keys';
const TIMEOUT_MS = 3_000;
/** The longest that Cloudflare allows. A new password after half of it, so one that is handed out lasts at least a day. */
const LIFE_MS = 48 * 3_600_000;
const RENEW_MS = LIFE_MS / 2;
const RETRY_MS = 60_000;

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const isServer = (value: unknown): value is IceServers[number] => {
  const { urls } = (value ?? {}) as { urls?: unknown };
  return isText(urls) || (Array.isArray(urls) && urls.length > 0 && urls.every(isText));
};
const isRelay = ({ urls, username, credential }: IceServers[number]) =>
  [urls].flat().some((url) => /^turns?:/.test(url)) && isText(username) && isText(credential);

/**
 * The servers that help the browser and the PC to find each other. STUN is enough when their networks allow a direct
 * connection. Otherwise the encrypted video needs a relay (TURN). With TURN_KEY_ID and TURN_KEY_API_TOKEN the relay of
 * Cloudflare is used: the key stays here, and the two computers get a password that runs out. Without a key, or when
 * Cloudflare does not answer, the settings count. A problem with the relay must never stop a session.
 */
@Injectable()
export class IceServersService implements OnModuleInit {
  private readonly logger = new Logger('IceServers');
  private readonly own: IceServers;
  private readonly keyId?: string;
  private readonly keyToken?: string;
  private relay: { servers: IceServers; since: number } | null = null;
  private nextTry = 0;
  private asking: Promise<void> | null = null;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.own = iceServersFrom({
      STUN_URLS: config.get('STUN_URLS', { infer: true }),
      TURN_URL: config.get('TURN_URL', { infer: true }),
      TURN_USERNAME: config.get('TURN_USERNAME', { infer: true }),
      TURN_CREDENTIAL: config.get('TURN_CREDENTIAL', { infer: true }),
    });
    this.keyId = config.get('TURN_KEY_ID', { infer: true });
    this.keyToken = config.get('TURN_KEY_API_TOKEN', { infer: true });
  }

  /** Asks early, so the first session does not wait. Says in the log which way a stream can take. */
  onModuleInit(): void {
    void this.get().then(() => {
      this.logger.log(this.status === 'ready' ? 'A relay is ready for game streams' : 'No relay: game streams need networks that allow a direct connection');
    });
  }

  /** For /api/health. 'down': there is a key, but Cloudflare gave no password for it. Asks nobody. */
  get status(): 'ready' | 'down' | 'off' {
    if (this.current().some(isRelay)) return 'ready';
    return this.keyId || this.keyToken ? 'down' : 'off';
  }

  async get(): Promise<IceServers> {
    if (!this.keyId || !this.keyToken) return this.own;
    if (Date.now() >= this.nextTry) await (this.asking ??= this.ask().finally(() => (this.asking = null)));
    return this.current();
  }

  private current(): IceServers {
    return this.relay && Date.now() - this.relay.since < LIFE_MS ? this.relay.servers : this.own;
  }

  private async ask(): Promise<void> {
    const since = Date.now();
    try {
      const response = await fetch(`${CLOUDFLARE}/${encodeURIComponent(this.keyId!)}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.keyToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ttl: LIFE_MS / 1000 }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const { iceServers } = (response.ok ? await response.json() : {}) as { iceServers?: unknown };
      if (Array.isArray(iceServers) && iceServers.every(isServer) && iceServers.some(isRelay)) {
        this.relay = { servers: iceServers, since };
        this.nextTry = since + RENEW_MS;
        return;
      }
      this.logger.warn(`Cloudflare gave no relay (status ${response.status})`);
    } catch (err) {
      // Only the kind of the error: its text could repeat the request.
      this.logger.warn(`Cloudflare gave no relay (${(err as Error).name})`);
    }
    this.nextTry = Date.now() + RETRY_MS;
  }
}
