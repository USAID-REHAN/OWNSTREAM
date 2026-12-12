import { launchTargetError, LaunchType } from '@ownstream/shared';
import { useState } from 'react';
import { useDevices, useResource, useStreamProfiles } from '@/api/hooks';
import type { Game } from '@/api/types';
import { Button, Select, TextArea, TextField } from '@/ui/controls';
import { Dialog, ErrorNotice, toast } from '@/ui/feedback';

const LAUNCH: Record<LaunchType, { name: string; label: string; placeholder: string; hint: string }> = {
  steam: {
    name: 'Steam',
    label: 'Steam link',
    placeholder: 'steam://rungameid/50130',
    hint: 'Open the game on store.steampowered.com. The number in the address is its ID.',
  },
  epic: {
    name: 'Epic Games',
    label: 'Epic link or shortcut',
    placeholder: 'C:\\Users\\Me\\Desktop\\Game.url',
    hint: 'In the Epic launcher, create a desktop shortcut and copy its full path, or paste its com.epicgames.launcher link.',
  },
  exe: {
    name: 'Program file (.exe)',
    label: 'Path to the program',
    placeholder: 'D:\\Games\\Mafia II\\pc\\mafia2.exe',
    hint: 'In File Explorer, hold Shift, right-click the file and choose Copy as path. Remove the quotation marks.',
  },
  command: {
    name: 'Command',
    label: 'Command',
    placeholder: 'start "" "D:\\Games\\emulator.exe" --game 1',
    hint: 'For advanced use. The PC asks for permission the first time.',
  },
};

interface GameInput {
  title: string;
  launch: LaunchType;
  launchTarget: string | null;
  hostDeviceId: string | null;
  profileId: string | null;
  notes: string | null;
}

export function GameDialog({ game, onClose }: { game: Game; onClose(): void }) {
  const { data: devices } = useDevices();
  const { data: profiles } = useStreamProfiles();
  const { update } = useResource<Game, GameInput>('games');
  const [checked, setChecked] = useState(false);
  const [values, setValues] = useState<GameInput>({
    title: game.title,
    launch: game.launchTarget ? game.launch : 'steam',
    launchTarget: game.launchTarget,
    hostDeviceId: game.hostDeviceId,
    profileId: game.profileId,
    notes: game.notes,
  });
  const set = (change: Partial<GameInput>) => setValues({ ...values, ...change });

  const help = LAUNCH[values.launch];
  const title = values.title.trim();
  const target = values.launchTarget?.trim() ?? '';
  const targetError = target ? launchTargetError(values.launch, target) : null;

  const save = () => {
    setChecked(true);
    if (targetError) return;
    update.mutate(
      { id: game.id, ...values, title, launchTarget: target || null, notes: values.notes?.trim() || null },
      {
        onSuccess: () => {
          toast(`${title} was saved`);
          onClose();
        },
      },
    );
  };

  return (
    <Dialog title={game.launchTarget ? `Edit ${game.title}` : `How does ${game.title} start?`} onClose={onClose} wide>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <Select label="Starts with" value={values.launch} onChange={(event) => set({ launch: event.target.value as LaunchType })}>
          {Object.entries(LAUNCH).map(([type, { name }]) => (
            <option key={type} value={type}>
              {name}
            </option>
          ))}
        </Select>
        <TextField
          label={help.label}
          value={values.launchTarget ?? ''}
          maxLength={500}
          placeholder={help.placeholder}
          hint={help.hint}
          error={(checked && targetError) || undefined}
          spellCheck={false}
          onChange={(event) => set({ launchTarget: event.target.value })}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Installed on" value={values.hostDeviceId ?? ''} onChange={(event) => set({ hostDeviceId: event.target.value || null })}>
            <option value="">Any of my PCs</option>
            {devices
              ?.filter((device) => device.role === 'host')
              .map((device) => (
                <option key={device.id} value={device.id}>
                  {device.name}
                </option>
              ))}
          </Select>
          <Select label="Stream quality" value={values.profileId ?? ''} onChange={(event) => set({ profileId: event.target.value || null })}>
            <option value="">Automatic</option>
            {profiles?.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name}
              </option>
            ))}
          </Select>
        </div>
        <TextField label="Title" required maxLength={120} value={values.title} onChange={(event) => set({ title: event.target.value })} />
        <TextArea label="Notes" maxLength={2000} rows={2} value={values.notes ?? ''} onChange={(event) => set({ notes: event.target.value })} />
        <ErrorNotice error={update.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="primary" busy={update.isPending} disabled={!title}>
            Save game
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
