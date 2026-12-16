import { useState } from 'react';
import { useResource, useStreamProfiles } from '@/api/hooks';
import type { Game } from '@/api/types';
import { Button, Select, TextArea } from '@/ui/controls';
import { Dialog, ErrorNotice, toast } from '@/ui/feedback';

/** What can be changed from anywhere. The name and how the game starts are changed on the PC itself. */
export function GameDialog({ game, onClose }: { game: Game; onClose(): void }) {
  const { data: profiles } = useStreamProfiles();
  const { update } = useResource<Game, { profileId: string | null; notes: string | null }>('games');
  const [profileId, setProfileId] = useState(game.profileId ?? '');
  const [notes, setNotes] = useState(game.notes ?? '');

  return (
    <Dialog title={game.title} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          update.mutate(
            { id: game.id, profileId: profileId || null, notes: notes.trim() || null },
            {
              onSuccess: () => {
                toast('Saved');
                onClose();
              },
            },
          );
        }}
      >
        <Select label="Stream quality" value={profileId} onChange={(event) => setProfileId(event.target.value)} hint="Profiles are made on the Sessions page.">
          <option value="">As in your settings</option>
          {profiles?.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </Select>
        <TextArea label="Notes" maxLength={2000} rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} />
        <ErrorNotice error={update.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="primary" busy={update.isPending}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
