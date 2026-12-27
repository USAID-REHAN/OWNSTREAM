import { ExecutionContext, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import type { SupabaseService } from '../supabase/supabase.service';
import { AdminGuard } from './admin.guard';

describe('AdminGuard', () => {
  const run = (answer: unknown, user: object | undefined = { id: 'user-1', email: null }) => {
    const getUserById = jest.fn(async () => answer);
    const supabase = { admin: { auth: { admin: { getUserById } } } } as unknown as SupabaseService;
    const context = { switchToHttp: () => ({ getRequest: () => ({ user }) }) } as unknown as ExecutionContext;
    return new AdminGuard(supabase).canActivate(context);
  };

  it('lets an admin through', async () => {
    await expect(run({ data: { user: { app_metadata: { role: 'admin' } } }, error: null })).resolves.toBe(true);
  });

  it('refuses a normal user, and one who wrote the role into the metadata that users can change', async () => {
    await expect(run({ data: { user: { app_metadata: {} } }, error: null })).rejects.toThrow(ForbiddenException);
    await expect(run({ data: { user: { app_metadata: {}, user_metadata: { role: 'admin' }, role: 'admin' } }, error: null })).rejects.toThrow(ForbiddenException);
  });

  it('refuses a deleted user, and everybody while Supabase cannot be asked', async () => {
    await expect(run({ data: { user: null }, error: { status: 404, message: 'User not found' } })).rejects.toThrow(ForbiddenException);
    await expect(run({ data: { user: null }, error: { status: 500, message: 'down' } })).rejects.toThrow(ServiceUnavailableException);
  });
});
