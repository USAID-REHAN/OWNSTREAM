import type { AuthError } from '@supabase/supabase-js';

export const MIN_PASSWORD_LENGTH = 8;

export const USER_EXISTS = 'An account with this email already exists. Sign in instead.';

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'The email or the password is wrong.',
  otp_expired: 'This code is wrong or too old. Check it, or send a new one.',
  user_already_exists: USER_EXISTS,
  email_exists: USER_EXISTS,
  weak_password: `Choose a stronger password with at least ${MIN_PASSWORD_LENGTH} characters.`,
  same_password: 'The new password must be different from the old one.',
  over_email_send_rate_limit: 'Too many emails were sent. Wait a few minutes and try again.',
  over_request_rate_limit: 'Too many tries. Wait a few minutes and try again.',
  email_address_not_authorized: 'The code could not be sent to this address. Please tell the Ownstream team.',
  email_address_invalid: 'This email address cannot be used.',
};

/** Supabase error codes in plain words. */
export function authErrorText(error: AuthError): string {
  if (error.name === 'AuthRetryableFetchError') return 'The sign-in service could not be reached. Check your internet connection.';
  return MESSAGES[error.code ?? ''] ?? error.message;
}
