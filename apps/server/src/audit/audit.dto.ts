import { Type } from 'class-transformer';
import { IsInt, IsOptional, Matches, Max, Min } from 'class-validator';

export const DEFAULT_AUDIT_PAGE = 50;

/** GET /api/audit-log: newest first. "before" is the id of the last entry of the page before. */
export class ListAuditQuery {
  @IsOptional()
  @Matches(/^[1-9]\d{0,17}$/, { message: 'before must be the id of an entry' })
  before?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export interface AuditView {
  id: string;
  /** For example "device.paired". */
  action: string;
  /** The table the action is about, for example "device". */
  entity: string | null;
  /** The address the request came from. Null for what the PC or the server did by itself. */
  ip: string | null;
  createdAt: Date;
}
