import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { api } from '@/api/client';
import { useMe, useSave } from '@/api/hooks';
import type { Me } from '@/api/types';
import { cx } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { Button, buttonClass, TextField } from '@/ui/controls';
import { Dialog, ErrorNotice, Loading, toast } from '@/ui/feedback';
import { Page, Panel } from '@/ui/layout';
import { LookSettings } from './LookSettings';
import { ChatDefaults, NotificationSettings, PlayDefaults } from './UseSettings';

const MIN_PASSWORD_LENGTH = 8;

export function SettingsPage() {
  const { data: me, error, isPending, refetch } = useMe();
  const { hash } = useLocation();
  const accountStatus = (
    <Panel>
      <ErrorNotice error={error} retry={() => void refetch()} />
      {isPending && <Loading rows={2} />}
    </Panel>
  );
  const sections = [
    { hash: '#appearance', label: 'Appearance', content: <LookSettings /> },
    { hash: '#chat', label: 'Chat', content: <ChatDefaults /> },
    { hash: '#playing', label: 'Playing', content: <PlayDefaults /> },
    { hash: '#notifications', label: 'Notifications', content: <NotificationSettings /> },
    { hash: '#account', label: 'Profile', content: me ? <ProfileForm me={me} /> : accountStatus },
    { hash: '#password', label: 'Password', content: me ? <PasswordForm /> : accountStatus },
    { hash: '#account-actions', label: 'Account', content: me && hash === '#account-actions' ? <AccountActions /> : accountStatus },
  ];
  const active = sections.find((section) => section.hash === hash) ?? sections[0];

  return (
    <Page title="Settings">
      <div className="grid max-w-[70rem] items-start gap-3 md:grid-cols-[11rem_minmax(0,1fr)] md:gap-5">
        <nav aria-label="Settings sections" className="pane flex flex-wrap gap-1 p-2 md:flex-col">
          {sections.map((section) => (
            <Link
              key={section.hash}
              to={{ hash: section.hash }}
              aria-current={active === section ? 'location' : undefined}
              className={cx(
                'inline-flex min-h-10 items-center rounded-xl px-3 text-sm font-medium transition-colors md:px-4',
                active === section ? 'bg-white/12 text-text' : 'text-muted hover:bg-white/5 hover:text-text',
              )}
            >
              {section.label}
            </Link>
          ))}
        </nav>
        <div>
          {sections.map((section) => (
            <section key={section.hash} aria-label={section.label} hidden={active !== section}>
              {section.content}
            </section>
          ))}
        </div>
      </div>
    </Page>
  );
}

function AccountActions() {
  return (
    <Panel className="grid items-start gap-4 lg:grid-cols-2">
      <SignOut />
      <DeleteAccount />
      <div className="border-t border-line pt-4 lg:col-span-2">
        <h2 className="text-[1.15rem]">Account history</h2>
        <p className="mt-1 mb-3 text-muted">Pairing, game sessions, rule changes and refused steps.</p>
        <Link to="/history" className={buttonClass()}>
          Show the history
        </Link>
      </div>
    </Panel>
  );
}

function SignOut() {
  const everywhere = useSave(async () => {
    const { error } = await supabase.auth.signOut({ scope: 'global' });
    if (error) throw error;
  });
  return (
    <div>
      <h2 className="text-[1.15rem]">Sign out</h2>
      <p className="mt-1 mb-3 text-muted">Your PC stays connected when you sign out.</p>
      <ErrorNotice error={everywhere.error} />
      <div className="flex flex-wrap gap-2.5">
        <Button onClick={() => void supabase.auth.signOut({ scope: 'local' })}>Sign out</Button>
        <Button look="quiet" busy={everywhere.isPending} onClick={() => everywhere.mutate()}>
          Sign out everywhere
        </Button>
      </div>
    </div>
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
        <p className="wrap-anywhere text-muted">Signed in with {me.email}</p>
        <div className="grid gap-4 lg:grid-cols-2">
          <TextField label="Name" required maxLength={60} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />
          <TextField label="Picture address" type="url" pattern="https://.*" title="An address that starts with https://" maxLength={500} value={avatar} onChange={(event) => setAvatar(event.target.value)} placeholder="https://" hint="Optional. A link to a picture on the web." />
        </div>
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
    <div className="border-t border-line pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4">
      <h2 className="text-[1.15rem]">Delete account</h2>
      <p className="mt-1 mb-3 text-muted">Permanently removes your account, paired PCs, games, chats, tasks and history from Ownstream.</p>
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
            <div className="flex flex-wrap justify-end gap-2">
              <Button onClick={() => setOpen(false)}>Keep my account</Button>
              <Button type="submit" look="danger" busy={remove.isPending} disabled={typed !== CONFIRM_WORD}>
                Delete everything
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
