import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { supabase } from '@/lib/supabase';
import { Button, TextField } from '@/ui/controls';
import { Notice } from '@/ui/feedback';
import { AuthLayout, onSubmit } from './AuthLayout';
import { authErrorText } from './auth-errors';

/** Supabase sends at most one email a minute to the same address. */
const WAIT_SECONDS = 60;

/** The code from the email proves that the address is real and belongs to this person. The right code also signs in. */
export function ConfirmEmail({ email, sendError = null }: { email: string; sendError?: string | null }) {
  const [error, setError] = useState(sendError);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(WAIT_SECONDS);

  useEffect(() => {
    if (wait === 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1_000);
    return () => clearTimeout(timer);
  }, [wait]);

  const confirm = async (form: FormData) => {
    setBusy(true);
    setError(null);
    // People copy the code with spaces around or inside it.
    const { error } = await supabase.auth.verifyOtp({ email, token: String(form.get('code')).replace(/\s/g, ''), type: 'email' });
    setBusy(false);
    // Without an error there is a session now, and the page behind this one opens the website.
    if (error) setError(authErrorText(error));
  };

  const sendAgain = async () => {
    setError(null);
    setWait(WAIT_SECONDS);
    const { error } = await supabase.auth.resend({ type: 'signup', email });
    if (error) setError(authErrorText(error));
  };

  return (
    <AuthLayout title="Enter the code" about={`We sent a code to ${email}. It can take a minute. Check your spam folder too.`}>
      <form onSubmit={onSubmit((form) => void confirm(form))} className="space-y-4">
        <TextField label="Code from the email" name="code" inputMode="numeric" autoComplete="one-time-code" autoFocus required maxLength={20} />
        {error && <Notice tone="bad">{error}</Notice>}
        <Button type="submit" look="primary" busy={busy} className="w-full">
          Confirm my email
        </Button>
        <Button look="quiet" disabled={wait > 0} onClick={() => void sendAgain()} className="w-full">
          {wait > 0 ? `Send a new code in ${wait} s` : 'Send a new code'}
        </Button>
      </form>
      <Link to="/login" reloadDocument className="mt-4 inline-block text-sm text-muted underline underline-offset-4 hover:text-text">
        Back to sign in
      </Link>
    </AuthLayout>
  );
}
