import { useState } from 'react';
import { Link } from 'react-router';
import { supabase } from '@/lib/supabase';
import { Button, TextField } from '@/ui/controls';
import { Notice } from '@/ui/feedback';
import { AuthLayout, onSubmit } from './AuthLayout';
import { authErrorText } from './auth-errors';

export function ForgotPasswordPage() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const send = async (form: FormData) => {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.resetPasswordForEmail(String(form.get('email')).trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (error) setError(authErrorText(error));
    else setSent(true);
  };

  return (
    <AuthLayout title="Reset your password" about="We send you a link that lets you choose a new one.">
      {sent ? (
        // The same answer for every address, so nobody can find out who has an account.
        <Notice tone="teal">If an account uses this address, the link is on its way. Check your spam folder too.</Notice>
      ) : (
        <form onSubmit={onSubmit((form) => void send(form))} className="space-y-4">
          <TextField label="Email" name="email" type="email" autoComplete="email" required />
          {error && <Notice tone="bad">{error}</Notice>}
          <Button type="submit" look="primary" busy={busy} className="w-full">
            Send the link
          </Button>
        </form>
      )}
      <Link to="/login" className="mt-5 inline-block text-sm text-muted underline underline-offset-4 hover:text-text">
        Back to sign in
      </Link>
    </AuthLayout>
  );
}
