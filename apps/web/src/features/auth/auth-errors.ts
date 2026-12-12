import type { AuthError } from '@supabase/supabase-js';

export const MIN_PASSWORD_LENGTH = 8;

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'The email or the password is wrong.',
  email_not_confirmed: 'Confirm your email first. Open the link we sent you, then sign in.',
  user_already_exists: 'An account with this email already exists. Sign in instead.',
  email_exists: 'An account with this email already exists. Sign in instead.',
  weak_password: `Choose a stronger password with at least ${MIN_PASSWORD_LENGTH} characters.`,
  same_password: 'The new password must be different from the old one.',
  over_email_send_rate_limit: 'Too many emails were sent. Wait a few minutes and try again.',
  over_request_rate_limit: 'Too many tries. Wait a few minutes and try again.',
  email_address_invalid: 'This email address cannot be used.',
};

/** Supabase error codes in plain words. */
export function authErrorText(error: AuthError): string {
  if (error.name === 'AuthRetryableFetchError') return 'The sign-in service could not be reached. Check your internet connection.';
  return MESSAGES[error.code ?? ''] ?? error.message;
}
