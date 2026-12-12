import type { StreamEngine } from '@ownstream/shared';
import { useState } from 'react';
import { useResource } from '@/api/hooks';
import type { StreamProfile } from '@/api/types';
import { Button, Select, TextField } from '@/ui/controls';
import { Dialog, ErrorNotice, toast } from '@/ui/feedback';

type ProfileInput = Omit<StreamProfile, 'id'>;

const RESOLUTIONS = [
  { name: '720p', width: 1280, height: 720 },
  { name: '1080p', width: 1920, height: 1080 },
  { name: '1440p', width: 2560, height: 1440 },
  { name: '4K', width: 3840, height: 2160 },
];
const FRAME_RATES = [30, 60, 120];
const ENGINE: Record<StreamEngine, string> = { builtin: 'In this browser', pro: 'Moonlight app (Pro mode)' };
const BLANK: ProfileInput = { name: '', width: 1920, height: 1080, frameRate: 60, bitrateKbps: 12_000, engine: 'builtin' };

/** Only the fields that can be saved. The server refuses any other field. */
const inputOf = ({ name, width, height, frameRate, bitrateKbps, engine }: StreamProfile): ProfileInput => ({ name, width, height, frameRate, bitrateKbps, engine });

export function ProfileDialog({ profile, onClose }: { profile: StreamProfile | null; onClose(): void }) {
  const { create, update } = useResource<StreamProfile, ProfileInput>('stream-profiles');
  const [values, setValues] = useState<ProfileInput>(profile ? inputOf(profile) : BLANK);
  const set = (change: Partial<ProfileInput>) => setValues({ ...values, ...change });
  const saving = profile ? update : create;
  const size = `${values.width}x${values.height}`;
  const known = RESOLUTIONS.some((r) => `${r.width}x${r.height}` === size);
  const sizes = known ? RESOLUTIONS : [...RESOLUTIONS, { name: 'Custom', width: values.width, height: values.height }];

  const save = () => {
    const body = { ...values, name: values.name.trim() };
    const onSuccess = () => {
      toast('Profile saved');
      onClose();
    };
    if (profile) update.mutate({ id: profile.id, ...body }, { onSuccess });
    else create.mutate(body, { onSuccess });
  };

  return (
    <Dialog title={profile ? 'Edit profile' : 'New profile'} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <TextField label="Name" required autoFocus maxLength={40} value={values.name} placeholder="Slow internet" onChange={(event) => set({ name: event.target.value })} />
        <div className="grid grid-cols-2 gap-4">
          <Select
            label="Resolution"
            value={size}
            onChange={(event) => {
              const [width, height] = event.target.value.split('x').map(Number);
              set({ width, height });
            }}
          >
            {sizes.map((r) => (
              <option key={r.name} value={`${r.width}x${r.height}`}>
                {r.name} ({r.width}x{r.height})
              </option>
            ))}
          </Select>
          <Select label="Frames per second" value={values.frameRate} onChange={(event) => set({ frameRate: Number(event.target.value) })}>
            {[...new Set([...FRAME_RATES, values.frameRate])].map((rate) => (
              <option key={rate}>{rate}</option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="bitrate" className="mb-1.5 flex justify-between text-sm font-medium">
            Bitrate <span className="tabular-nums">{Math.round(values.bitrateKbps / 1000)} Mbps</span>
          </label>
          <input
            id="bitrate"
            type="range"
            min={1000}
            max={60_000}
            step={1000}
            value={values.bitrateKbps}
            onChange={(event) => set({ bitrateKbps: Number(event.target.value) })}
            className="w-full accent-teal"
          />
          <p className="text-sm text-muted">Keep it below the upload speed of your PC's internet. 12 Mbps suits 1080p.</p>
        </div>
        <Select
          label="Watch with"
          value={values.engine}
          onChange={(event) => set({ engine: event.target.value as StreamEngine })}
          hint={values.engine === 'pro' ? 'Needs Sunshine on the PC and Moonlight on this device.' : undefined}
        >
          {Object.entries(ENGINE).map(([engine, name]) => (
            <option key={engine} value={engine}>
              {name}
            </option>
          ))}
        </Select>
        <ErrorNotice error={saving.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="primary" busy={saving.isPending} disabled={!values.name.trim()}>
            Save profile
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
