import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { useSignedIn } from '@/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import { Button, TextField } from '@/ui/controls';
import { Notice } from '@/ui/feedback';
import { AuthLayout, onSubmit } from './AuthLayout';
import { authErrorText } from './auth-errors';
import { ConfirmEmail } from './ConfirmEmail';

export function LoginPage() {
  const session = useSignedIn();
  const { state } = useLocation();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ email: string; sendError: string | null } | null>(null);

  const from = (state as { from?: string } | null)?.from ?? '/';
  if (session) return <Navigate to={from} replace />;
  if (confirm) return <ConfirmEmail {...confirm} />;

  const signIn = async (form: FormData) => {
    setBusy(true);
    setError(null);
    const email = String(form.get('email')).trim();
    const { error } = await supabase.auth.signInWithPassword({ email, password: String(form.get('password')) });
    if (error?.code === 'email_not_confirmed') {
      // The sign up was never finished, so a new code goes out and the person can finish it now.
      const sent = await supabase.auth.resend({ type: 'signup', email });
      setConfirm({ email, sendError: sent.error ? authErrorText(sent.error) : null });
    } else if (error) setError(authErrorText(error));
    setBusy(false);
  };

  return (
    <AuthLayout
      title="Sign in"
      about={
        <>
          New here?{' '}
          <Link to="/register" className="font-semibold text-text underline underline-offset-4">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit((form) => void signIn(form))} className="space-y-4">
        <TextField label="Email" name="email" type="email" autoComplete="email" required />
        <TextField label="Password" name="password" type="password" autoComplete="current-password" required />
        {error && <Notice tone="bad">{error}</Notice>}
        <Button type="submit" look="primary" busy={busy} className="w-full">
          Sign in
        </Button>
        <Link to="/forgot-password" className="inline-block text-sm text-muted underline underline-offset-4 hover:text-text">
          I forgot my password
        </Link>
      </form>
    </AuthLayout>
  );
}
