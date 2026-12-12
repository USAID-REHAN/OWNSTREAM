/**
 * Public settings of the website. In Docker they come from /env.js, which is written when the
 * container starts, so one built image works for every environment. With "npm run dev" they come from .env.
 */
const KEYS = ['VITE_API_URL', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'] as const;
type Key = (typeof KEYS)[number];

declare global {
  interface Window {
    __OWNSTREAM_ENV__?: Partial<Record<Key, string>>;
  }
}

export function readEnv(runtime: Partial<Record<Key, string>> | undefined, built: Partial<Record<Key, string>>): Record<Key, string> {
  const value = (key: Key) => (runtime?.[key] || built[key] || '').trim();
  return {
    VITE_API_URL: value('VITE_API_URL').replace(/\/+$/, ''),
    VITE_SUPABASE_URL: value('VITE_SUPABASE_URL'),
    VITE_SUPABASE_ANON_KEY: value('VITE_SUPABASE_ANON_KEY'),
  };
}

export const env = readEnv(window.__OWNSTREAM_ENV__, import.meta.env as Partial<Record<Key, string>>);

/** Settings that were left empty. The site shows a setup page instead of failing later. */
export const missingSettings: readonly Key[] = KEYS.filter((key) => !env[key]);
