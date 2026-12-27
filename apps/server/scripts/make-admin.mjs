// Makes an existing account an admin, or takes the role away. The person signs up on the website first, with
// a password of their own; this script never sees it.
//   node apps/server/scripts/make-admin.mjs person@example.com
//   node apps/server/scripts/make-admin.mjs person@example.com --remove
// It uses SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY of apps/server/.env. Sign out and in again on the website
// afterwards, so that the menu shows the Admin page.
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const [email, option] = process.argv.slice(2);
if (!email?.includes('@') || (option && option !== '--remove')) {
  console.error('Use: node apps/server/scripts/make-admin.mjs <email> [--remove]');
  process.exit(1);
}

try {
  // Variables that are already set win over the file.
  process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
} catch {
  // No file: the variables have to be set already.
}
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are missing (apps/server/.env)');
  process.exit(1);
}
const { admin } = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } }).auth;

async function findUser() {
  const perPage = 200;
  for (let page = 1; ; page++) {
    const { data, error } = await admin.listUsers({ page, perPage });
    if (error) throw error;
    const found = data.users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
    if (found || data.users.length < perPage) return found;
  }
}

const user = await findUser();
if (user) {
  // Supabase merges app_metadata, and null removes a key.
  const { error } = await admin.updateUserById(user.id, { app_metadata: { role: option ? null : 'admin' } });
  if (error) throw error;

  const { data, error: readError } = await admin.getUserById(user.id);
  if (readError) throw readError;
  console.log(`${email} is ${data.user.app_metadata.role === 'admin' ? 'now an admin' : 'not an admin'}. Sign out and in again on the website.`);
} else {
  console.error(`There is no account with the address ${email}. Sign up on the website first.`);
  // Not process.exit(): on Windows, Node crashes when it is stopped while a connection is still closing.
  process.exitCode = 1;
}
