import type { User } from '@supabase/supabase-js';

/**
 * An admin is a Supabase user with app_metadata.role = "admin". Only the service role key can write
 * app_metadata. A user can change the own user_metadata and the own profiles row, so neither of them may
 * ever decide this. scripts/make-admin.mjs sets and removes the role.
 */
export const isAdmin = (user: Pick<User, 'app_metadata'> | null | undefined): boolean => user?.app_metadata?.role === 'admin';
