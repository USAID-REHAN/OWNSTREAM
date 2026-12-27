import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { EnvironmentVariables } from '../config/env.validation';

/**
 * Server-side Supabase client using the service role key.
 * The key bypasses row level security, so it never leaves the server.
 */
@Injectable()
export class SupabaseService {
  readonly admin: SupabaseClient;

  constructor(private readonly config: ConfigService<EnvironmentVariables, true>) {
    this.admin = createClient(
      config.get('SUPABASE_URL', { infer: true }),
      config.get('SUPABASE_SERVICE_ROLE_KEY', { infer: true }),
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
  }

  /**
   * Whether this is the password of the account. Fails when Supabase gives no clear answer. It uses a client of its
   * own: after a sign in, a client sends the token of that user, and `admin` must always send the service key.
   */
  async isPassword(email: string, password: string): Promise<boolean> {
    const client = createClient(
      this.config.get('SUPABASE_URL', { infer: true }),
      this.config.get('SUPABASE_ANON_KEY', { infer: true }) ?? this.config.get('SUPABASE_SERVICE_ROLE_KEY', { infer: true }),
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
    );
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) {
      if (error.code === 'invalid_credentials') return false;
      throw error;
    }
    // Only this new sign in ends. The browsers of the user stay signed in.
    if (data.session) await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
    return true;
  }
}
