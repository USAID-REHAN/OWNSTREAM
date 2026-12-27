import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AccountsPage, ListAccountsQuery } from './admin.dto';
import { AdminGuard } from './admin.guard';
import { AdminService } from './admin.service';

/** For admins only (403 for everybody else). There is no route that changes an account. */
@Controller('admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('accounts')
  accounts(@Query() { page = 1 }: ListAccountsQuery): Promise<AccountsPage> {
    return this.admin.listAccounts(page);
  }
}
