import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/auth-user';
import { SupabaseService } from '../supabase/supabase.service';
import { isAdmin } from './admin-role';

/**
 * Lets only admins through. Runs after the global SupabaseAuthGuard, which has checked the login.
 * The role is asked from Supabase on every request and not read from the token, because a token keeps the
 * old role for up to an hour. An admin who loses the role is therefore out at once.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  private readonly logger = new Logger(AdminGuard.name);

  constructor(private readonly supabase: SupabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!user) throw new ForbiddenException('Only an admin may do this');

    const { data, error } = await this.supabase.admin.auth.admin.getUserById(user.id);
    if (error && error.status !== 404) {
      this.logger.error(`The role of a user could not be read: ${error.message}`);
      throw new ServiceUnavailableException('The admin role could not be checked. Please try again.');
    }
    if (!isAdmin(data?.user)) throw new ForbiddenException('Only an admin may do this');
    return true;
  }
}
