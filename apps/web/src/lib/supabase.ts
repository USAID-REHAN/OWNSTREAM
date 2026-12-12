import { createClient } from '@supabase/supabase-js';
import { env } from './env';

/** Supabase is used in the browser only for signing in. All data goes through the Ownstream server. */
export const supabase = createClient(env.VITE_SUPABASE_URL || 'http://localhost', env.VITE_SUPABASE_ANON_KEY || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
