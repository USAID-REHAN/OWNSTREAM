import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import { useSignedIn } from '@/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import { Button, TextField } from '@/ui/controls';
import { Notice } from '@/ui/feedback';
import { AuthLayout, onSubmit } from './AuthLayout';
import { authErrorText, MIN_PASSWORD_LENGTH, USER_EXISTS } from './auth-errors';
import { ConfirmEmail } from './ConfirmEmail';

export function RegisterPage() {
  const session = useSignedIn();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  if (session) return <Navigate to="/" replace />;

  const register = async (form: FormData) => {
    const email = String(form.get('email')).trim();
    const password = String(form.get('password'));
    if (password !== form.get('again')) return setError('The two passwords are different.');
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { display_name: String(form.get('name')).trim() }, emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (error) return setError(authErrorText(error));
    // For an address that already has an account, Supabase answers with a user without identities and sends nothing.
    if (data.user?.identities?.length === 0) return setError(USER_EXISTS);
    // Supabase answers without a session when the address still has to be confirmed.
    if (!data.session) setSentTo(email);
  };

  if (sentTo) return <ConfirmEmail email={sentTo} />;

  return (
    <AuthLayout
      title="Create an account"
      about={
        <>
          Already have one?{' '}
          <Link to="/login" className="font-semibold text-text underline underline-offset-4">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit((form) => void register(form))} className="space-y-3">
        <TextField label="Your name" name="name" autoComplete="name" required maxLength={60} />
        <TextField label="Email" name="email" type="email" autoComplete="email" required hint="A Google address: Gmail or students.au.edu.pk. We send a code to it" />
        <TextField label="Password" name="password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} hint={`At least ${MIN_PASSWORD_LENGTH} characters`} />
        <TextField label="Password again" name="again" type="password" autoComplete="new-password" required />
        {error && <Notice tone="bad">{error}</Notice>}
        <Button type="submit" look="primary" busy={busy} className="w-full">
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}
