import type { SupabaseService } from '../supabase/supabase.service';
import type { AuthCache } from './auth-cache.service';
import type { AuthUser } from './auth-user';
import type { SupabaseJwtVerifier } from './supabase-jwt.service';

/**
 * Finds the user of a login token. Shared by the HTTP guard and the realtime gateway (viewer:hello).
 * Returns null for a bad token.
 *
 * 1. The JWT is checked here with the public key of Supabase (see SupabaseJwtVerifier). Nearly every token
 *    ends here.
 * 2. Only a token that cannot be checked here (old shared secret, keys not loaded) goes to Supabase, with
 *    the 60 second cache in front, as before.
 */
export async function verifySupabaseToken(
  supabase: SupabaseService,
  cache: AuthCache,
  token: string,
  local?: SupabaseJwtVerifier,
): Promise<AuthUser | null> {
  const checked = local ? await local.check(token) : ({ result: 'unknown' } as const);
  if (checked.result === 'valid') return checked.user;
  if (checked.result === 'invalid') return null;

  const cached = cache.get(token);
  if (cached) return cached;

  const { data, error } = await supabase.admin.auth.getUser(token);
  if (error || !data.user) return null;

  const user = { id: data.user.id, email: data.user.email ?? null };
  cache.set(token, user);
  return user;
}
