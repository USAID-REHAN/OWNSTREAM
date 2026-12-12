import { useState } from 'react';
import { api } from '@/api/client';
import { useMe, useSave } from '@/api/hooks';
import type { Me } from '@/api/types';
import { supabase } from '@/lib/supabase';
import { Button, TextField } from '@/ui/controls';
import { Dialog, ErrorNotice, Loading, toast } from '@/ui/feedback';
import { Page, Panel } from '@/ui/layout';

const MIN_PASSWORD_LENGTH = 8;

export function SettingsPage() {
  const { data: me, error, isPending, refetch } = useMe();
  return (
    <Page title="Settings" about={me?.email ? `Signed in with ${me.email}` : undefined}>
      <ErrorNotice error={error} retry={() => void refetch()} />
      {isPending && <Loading rows={4} />}
      {me && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <ProfileForm me={me} />
          <PasswordForm />
          <Panel title="Sign out">
            <p className="mb-4 text-muted">Ends your login in this browser only. Your PC stays connected.</p>
            <Button onClick={() => void supabase.auth.signOut({ scope: 'local' })}>Sign out</Button>
          </Panel>
          <DeleteAccount />
        </div>
      )}
    </Page>
  );
}

function ProfileForm({ me }: { me: Me }) {
  const [name, setName] = useState(me.displayName);
  const [avatar, setAvatar] = useState(me.avatarUrl ?? '');
  const save = useSave((body: { displayName: string; avatarUrl: string | null }) => api<Me>('/me', { method: 'PATCH', body }), 'me');
  const changed = name.trim() !== me.displayName || avatar.trim() !== (me.avatarUrl ?? '');
  return (
    <Panel title="Your profile">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate({ displayName: name.trim(), avatarUrl: avatar.trim() || null }, { onSuccess: () => toast('Profile saved') });
        }}
      >
        <TextField label="Name" required maxLength={60} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />
        <TextField label="Picture address" type="url" pattern="https://.*" title="An address that starts with https://" maxLength={500} value={avatar} onChange={(event) => setAvatar(event.target.value)} placeholder="https://" hint="Optional. A link to a picture on the web." />
        <ErrorNotice error={save.error} />
        <Button type="submit" look="primary" busy={save.isPending} disabled={!changed || !name.trim()}>
          Save profile
        </Button>
      </form>
    </Panel>
  );
}

function PasswordForm() {
  const [password, setPassword] = useState('');
  const save = useSave(async (value: string) => {
    const { error } = await supabase.auth.updateUser({ password: value });
    if (error) throw new Error(error.code === 'same_password' ? 'The new password must be different from the old one.' : error.message);
  });
  return (
    <Panel title="Change password">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(password, {
            onSuccess: () => {
              setPassword('');
              toast('Password changed');
            },
          });
        }}
      >
        <TextField label="New password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} value={password} onChange={(event) => setPassword(event.target.value)} hint={`At least ${MIN_PASSWORD_LENGTH} characters`} />
        <ErrorNotice error={save.error} />
        <Button type="submit" busy={save.isPending} disabled={password.length < MIN_PASSWORD_LENGTH}>
          Change password
        </Button>
      </form>
    </Panel>
  );
}

const CONFIRM_WORD = 'DELETE';

function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const remove = useSave(async () => {
    await api<void>('/me', { method: 'DELETE' });
    await supabase.auth.signOut({ scope: 'local' });
  });
  return (
    <Panel title="Delete account" className="border-bad/40">
      <p className="mb-4 text-muted">Removes your account, PCs, games, chats, tasks and history from our databases. This cannot be undone.</p>
      <Button look="danger" onClick={() => setOpen(true)}>
        Delete my account
      </Button>
      {open && (
        <Dialog title="Delete your account?" onClose={() => setOpen(false)}>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              remove.mutate();
            }}
          >
            <p className="text-muted">Your PC is disconnected at once and removes its saved chats the next time it starts. Games and files on it are not touched.</p>
            <TextField label={`Type ${CONFIRM_WORD} to confirm`} autoFocus autoComplete="off" value={typed} onChange={(event) => setTyped(event.target.value)} />
            <ErrorNotice error={remove.error} />
            <div className="flex justify-end gap-2">
              <Button onClick={() => setOpen(false)}>Keep my account</Button>
              <Button type="submit" look="danger" busy={remove.isPending} disabled={typed !== CONFIRM_WORD}>
                Delete everything
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </Panel>
  );
}
