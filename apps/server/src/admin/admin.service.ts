import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SupabaseService } from '../supabase/supabase.service';
import { AccountsPage, ACCOUNTS_PER_PAGE } from './admin.dto';
import { isAdmin } from './admin-role';

interface Counts {
  pcs: number;
  games: number;
  sessions: number;
}

/** Read only: the accounts (Supabase) next to how much each of them has saved (Neon). */
@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly dataSource: DataSource,
  ) {}

  async listAccounts(page: number): Promise<AccountsPage> {
    const { data, error } = await this.supabase.admin.auth.admin.listUsers({ page, perPage: ACCOUNTS_PER_PAGE });
    if (error) this.failed(error.message);

    const ids = data.users.map((user) => user.id);
    const [names, counts, totals] = await Promise.all([this.displayNames(ids), this.countsOf(ids), this.totals()]);
    return {
      total: data.total || ids.length,
      page,
      perPage: ACCOUNTS_PER_PAGE,
      totals,
      accounts: data.users.map((user) => ({
        id: user.id,
        email: user.email ?? null,
        displayName: names.get(user.id) ?? null,
        isAdmin: isAdmin(user),
        createdAt: user.created_at,
        lastSignInAt: user.last_sign_in_at ?? null,
        ...(counts.get(user.id) ?? { pcs: 0, games: 0, sessions: 0 }),
      })),
    };
  }

  private async displayNames(ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const { data, error } = await this.supabase.admin.from('profiles').select('id, display_name').in('id', ids);
    if (error) this.failed(error.message);
    return new Map((data as { id: string; display_name: string }[]).map((row) => [row.id, row.display_name]));
  }

  private async countsOf(ids: string[]): Promise<Map<string, Counts>> {
    const rows: (Counts & { id: string })[] = await this.dataSource.query(
      `SELECT u.id,
              (SELECT count(*)::int FROM devices d WHERE d.user_id = u.id) AS pcs,
              (SELECT count(*)::int FROM games g WHERE g.user_id = u.id) AS games,
              (SELECT count(*)::int FROM stream_sessions s WHERE s.user_id = u.id) AS sessions
         FROM unnest($1::uuid[]) AS u (id)`,
      [ids],
    );
    return new Map(rows.map(({ id, ...counts }) => [id, counts]));
  }

  private async totals(): Promise<AccountsPage['totals']> {
    const [row] = await this.dataSource.query(
      `SELECT (SELECT count(*)::int FROM devices) AS pcs,
              (SELECT count(*)::int FROM devices WHERE is_online) AS "pcsOnline",
              (SELECT count(*)::int FROM games) AS games,
              (SELECT count(*)::int FROM stream_sessions) AS sessions`,
    );
    return row;
  }

  private failed(reason: string): never {
    this.logger.error(`Supabase could not list the accounts: ${reason}`);
    throw new ServiceUnavailableException('The accounts could not be loaded. Please try again.');
  }
}
