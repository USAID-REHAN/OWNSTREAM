import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { AuditLogEntity } from '../database/entities';
import { AuditView, DEFAULT_AUDIT_PAGE, ListAuditQuery } from './audit.dto';

/** Writes security-relevant actions (pairing, sessions, rule changes, account deletion) to audit_log. */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(@InjectRepository(AuditLogEntity) private readonly auditLog: Repository<AuditLogEntity>) {}

  async list(userId: string, { before, limit = DEFAULT_AUDIT_PAGE }: ListAuditQuery): Promise<AuditView[]> {
    const rows = await this.auditLog.find({
      where: { userId, ...(before ? { id: LessThan(before) } : {}) },
      // The id counts up, so it is the order in which things happened.
      order: { id: 'DESC' },
      take: limit,
    });
    return rows.map(({ id, action, entity, ip, createdAt }) => ({ id, action, entity, ip, createdAt }));
  }

  async log(
    userId: string | null,
    action: string,
    entity: string | null = null,
    entityId: string | null = null,
    ip: string | null = null,
  ): Promise<void> {
    try {
      await this.auditLog.insert({ userId, action, entity, entityId, ip });
    } catch (err) {
      // A failed audit write must not undo the action it describes.
      this.logger.warn(`Could not write audit entry "${action}": ${(err as Error).message}`);
    }
  }
}
