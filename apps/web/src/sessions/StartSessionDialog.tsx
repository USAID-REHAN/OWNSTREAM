import { heavyLoadText } from '@ownstream/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '@/api/client';
import { useDevices, useSave, useStreamProfiles } from '@/api/hooks';
import type { Game, StreamSession } from '@/api/types';
import { preferences } from '@/lib/preferences';
import { useCurrentPc } from '@/realtime/host-selection';
import { useLive, useRealtime } from '@/realtime/RealtimeProvider';
import { Button, buttonClass, Select } from '@/ui/controls';
import { Dialog, ErrorNotice, Notice } from '@/ui/feedback';
import { profileSummary } from './text';

/** Starts a game and opens the player page. Ownstream shares games only, never the desktop of the PC. */
export function StartSessionDialog({ game, onClose }: { game: Game; onClose(): void }) {
  const navigate = useNavigate();
  const realtime = useRealtime();
  const { hosts } = useLive();
  const current = useCurrentPc();
  const { data: devices } = useDevices();
  const { data: profiles } = useStreamProfiles();
  const [choice, setChoice] = useState(game.profileId ?? preferences.get().streamProfileId ?? '');
  // A profile from the settings may have been deleted since.
  const profileId = profiles?.some((profile) => profile.id === choice) ? choice : '';

  // A game can be saved for one PC. Otherwise the PC chosen at the top of the page is used.
  const pc = (game.hostDeviceId && devices?.find((d) => d.id === game.hostDeviceId)) || current.pc;
  const live = pc ? hosts[pc.id] : undefined;

  const start = useSave(async (hostDeviceId: string) => {
    await realtime.setMode(hostDeviceId, 'streaming');
    return api<StreamSession>('/sessions', { method: 'POST', body: { hostDeviceId, gameId: game.id, profileId: profileId || undefined } });
  }, 'sessions');

  return (
    <Dialog title={`Play ${game.title}`} onClose={onClose}>
      {!pc ? (
        <div className="space-y-4">
          <p className="text-muted">Pair your PC first. Games run there, not on our servers.</p>
          <Link to="/devices" className={buttonClass('primary')}>
            Pair your PC
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {!live && <Notice>{pc.name} is offline. Turn it on and check that Ownstream Host is running.</Notice>}
          {live?.mode === 'ai' && (
            <Notice>{pc.name} is in AI mode. Starting switches it to Play mode, which ends open chats and unloads the AI model.</Notice>
          )}
          {live && live.full.length > 0 && <Notice>{heavyLoadText(live.full)}</Notice>}
          <Select label="Stream quality" value={profileId} onChange={(event) => setChoice(event.target.value)} hint="Add or change profiles on the Sessions page.">
            <option value="">Automatic</option>
            {profiles?.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name} ({profileSummary(profile)})
              </option>
            ))}
          </Select>
          <p className="text-sm text-muted">
            The website shows and controls only the game, not the rest of the PC. Close other big programs on the PC first, so the game has enough memory.
          </p>
          <p className="text-sm text-muted">Anyone who is signed in to your account can start and control your games, so keep your password to yourself.</p>
          <ErrorNotice error={start.error} />
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button
              look="primary"
              icon="play"
              busy={start.isPending}
              disabled={!live}
              onClick={() => start.mutate(pc.id, { onSuccess: (session) => void navigate(`/stream/${session.id}`) })}
            >
              {live?.mode === 'ai' ? 'Switch and start' : 'Start'}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
