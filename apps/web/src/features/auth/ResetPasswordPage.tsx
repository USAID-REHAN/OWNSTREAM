import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useSignedIn } from '@/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import { Button, TextField } from '@/ui/controls';
import { Loading, Notice, toast } from '@/ui/feedback';
import { AuthLayout, onSubmit } from './AuthLayout';
import { authErrorText, MIN_PASSWORD_LENGTH } from './auth-errors';

/** The link in the email signs the user in and opens this page. */
export function ResetPasswordPage() {
  const session = useSignedIn();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (form: FormData) => {
    if (form.get('password') !== form.get('again')) return setError('The two passwords are different.');
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.updateUser({ password: String(form.get('password')) });
    setBusy(false);
    if (error) return setError(authErrorText(error));
    toast('Password changed');
    void navigate('/', { replace: true });
  };

  return (
    <AuthLayout title="Choose a new password">
      {session === undefined && <Loading rows={2} />}
      {session === null && (
        <div className="space-y-4">
          <Notice>This link has expired or was already used.</Notice>
          <Link to="/forgot-password" className="font-semibold text-text underline underline-offset-4">
            Send a new link
          </Link>
        </div>
      )}
      {session && (
        <form onSubmit={onSubmit((form) => void save(form))} className="space-y-4">
          <TextField label="New password" name="password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} hint={`At least ${MIN_PASSWORD_LENGTH} characters`} />
          <TextField label="New password again" name="again" type="password" autoComplete="new-password" required />
          {error && <Notice tone="bad">{error}</Notice>}
          <Button type="submit" look="primary" busy={busy} className="w-full">
            Save password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
