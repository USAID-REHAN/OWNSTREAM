import { useState } from 'react';
import { useResource, useStreamProfiles } from '@/api/hooks';
import type { StreamProfile } from '@/api/types';
import { profileSummary } from '@/sessions/text';
import { Button } from '@/ui/controls';
import { Empty, ErrorNotice, Loading, Pill, toast, toastError } from '@/ui/feedback';
import { Panel } from '@/ui/layout';
import { ProfileDialog } from './ProfileDialog';

export function ProfilesPanel() {
  const { data: profiles, error, isPending, refetch } = useStreamProfiles();
  const { remove } = useResource<StreamProfile, object>('stream-profiles', 'games');
  const [editing, setEditing] = useState<StreamProfile | 'new' | null>(null);

  return (
    <Panel
      title="Quality profiles"
      action={
        <Button small icon="plus" onClick={() => setEditing('new')}>
          New profile
        </Button>
      }
    >
      <ErrorNotice error={error} retry={() => void refetch()} />
      {isPending && <Loading rows={2} />}
      {profiles?.length === 0 && <Empty title="No profiles yet">Without a profile, streams use 1080p at 60 FPS. Make one for slow internet or for a 4K screen.</Empty>}
      <ul className="grid gap-3 md:grid-cols-2">
        {profiles?.map((profile) => (
          <li key={profile.id} className="flex items-start justify-between gap-3 rounded-xl border border-line p-4">
            <div>
              <h3 className="flex flex-wrap items-center gap-2 text-base">
                {profile.name}
                {profile.engine === 'pro' && <Pill tone="teal">Pro</Pill>}
              </h3>
              <p className="text-sm text-muted">{profileSummary(profile)}</p>
            </div>
            <div className="flex shrink-0">
              <Button small look="quiet" aria-label={`Edit ${profile.name}`} onClick={() => setEditing(profile)}>
                Edit
              </Button>
              <Button
                small
                look="quiet"
                aria-label={`Delete ${profile.name}`}
                busy={remove.isPending && remove.variables === profile.id}
                onClick={() => remove.mutate(profile.id, { onSuccess: () => toast('Profile deleted'), onError: toastError })}
              >
                Delete
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {editing && <ProfileDialog profile={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Panel>
  );
}
