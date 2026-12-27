import { Controller, Get, Query } from '@nestjs/common';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuditView, ListAuditQuery } from './audit.dto';
import { AuditService } from './audit.service';

/** FR-10: the user reviews what happened in the account. There is no route to change or delete an entry. */
@Controller('audit-log')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListAuditQuery): Promise<AuditView[]> {
    return this.audit.list(user.id, query);
  }
}
