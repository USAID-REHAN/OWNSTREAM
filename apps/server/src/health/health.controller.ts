import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { Public } from '../auth/public.decorator';
import { SupabaseJwtVerifier } from '../auth/supabase-jwt.service';
import { RedisService } from '../cluster/redis.service';
import { RevocationList } from '../cluster/revocation-list.service';
import { IceServersService } from '../sessions/ice-servers';

export interface HealthResponse {
  status: 'ok';
  db: 'up' | 'down';
  /** 'off' when the server runs as a single copy without Redis. */
  redis: 'up' | 'down' | 'off';
  /** Whether a game stream can take a relay when the two networks do not allow a direct connection. */
  relay: 'ready' | 'down' | 'off';
  /** Which copy of the server answered. Behind the load balancer it changes from request to request. */
  node: string;
  uptimeSeconds: number;
  jwt: { checkedHere: number; askedSupabase: number };
  revocations: { entries: number; checks: number; answeredByBloomFilter: number; bloomFalsePositives: number };
}

/** Used by Render's health check, by the load balancer, and by the team to see that the server, Neon and Redis are reachable. */
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly dataSource: DataSource,
    private readonly redis: RedisService,
    private readonly revocations: RevocationList,
    private readonly jwt: SupabaseJwtVerifier,
    private readonly ice: IceServersService,
  ) {}

  /** Always 200 while the process runs, so Render does not restart it because Neon is slow for a moment. */
  @Get()
  async check(): Promise<HealthResponse> {
    const [db, redis] = await Promise.all([this.dbUp(), this.redis.ping()]);
    // Renews the relay password when it is time, also when nobody plays. The answer does not wait for it.
    void this.ice.get();
    const { checks, answeredByFilter, falsePositives } = this.revocations.stats;
    return {
      status: 'ok',
      db: db ? 'up' : 'down',
      redis: redis === null ? 'off' : redis ? 'up' : 'down',
      relay: this.ice.status,
      node: this.redis.nodeId,
      uptimeSeconds: Math.round(process.uptime()),
      jwt: { checkedHere: this.jwt.stats.local, askedSupabase: this.jwt.stats.fallback },
      revocations: { entries: this.revocations.size, checks, answeredByBloomFilter: answeredByFilter, bloomFalsePositives: falsePositives },
    };
  }

  /** For the load balancer: 503 while this copy cannot serve, so requests go to the other copies. */
  @Get('ready')
  async ready(): Promise<{ status: 'ready'; node: string }> {
    const [db, redis] = await Promise.all([this.dbUp(), this.redis.ping()]);
    if (!db || redis === false) throw new ServiceUnavailableException(`Not ready: database ${db ? 'up' : 'down'}, Redis ${redis === false ? 'down' : 'up'}`);
    return { status: 'ready', node: this.redis.nodeId };
  }

  private async dbUp(): Promise<boolean> {
    try {
      await this.dataSource.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }
}
