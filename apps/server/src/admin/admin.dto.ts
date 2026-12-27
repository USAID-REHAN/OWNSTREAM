import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export const ACCOUNTS_PER_PAGE = 50;

export class ListAccountsQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page?: number;
}

/** What an admin sees of an account. Never what the user does with it: no chats, tasks, game names or addresses. */
export interface AccountView {
  id: string;
  email: string | null;
  /** Null when the profile row is missing, so the account was not saved completely. */
  displayName: string | null;
  isAdmin: boolean;
  createdAt: string;
  lastSignInAt: string | null;
  pcs: number;
  games: number;
  sessions: number;
}

export interface AccountsPage {
  /** All accounts, not only the ones on this page. */
  total: number;
  page: number;
  perPage: number;
  /** Of the whole service. */
  totals: { pcs: number; pcsOnline: number; games: number; sessions: number };
  accounts: AccountView[];
}
