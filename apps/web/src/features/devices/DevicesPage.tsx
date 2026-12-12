import { useState } from 'react';
import { useDevices, useResource } from '@/api/hooks';
import type { Device } from '@/api/types';
import { formatAgo, formatDate } from '@/lib/format';
import { MODE_NAME } from '@/layout/LinkLine';
import { useLive } from '@/realtime/RealtimeProvider';
import { Button, TextField } from '@/ui/controls';
import { ConfirmDialog, Dialog, Empty, ErrorNotice, Loading, Pill, toast } from '@/ui/feedback';
import { Icon } from '@/ui/Icon';
import { Page, Panel } from '@/ui/layout';
import { PairForm } from './PairForm';

export function DevicesPage() {
  const { data: devices, error, isPending, refetch } = useDevices();
  const { hosts } = useLive();
  const [dialog, setDialog] = useState<{ kind: 'rename' | 'unpair'; device: Device } | null>(null);
  const close = () => setDialog(null);
  const pcs = devices?.filter((device) => device.role === 'host');

  return (
    <Page title="Devices" about="The PCs that belong to your account. A browser needs no pairing, only your login.">
      <div className="grid items-start gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Your PCs">
          <ErrorNotice error={error} retry={() => void refetch()} />
          {isPending && <Loading rows={2} />}
          {pcs?.length === 0 && <Empty title="No PC yet">Start Ownstream Host on your gaming PC and type the code it shows.</Empty>}
          <ul className="space-y-3">
            {pcs?.map((device) => {
              const live = hosts[device.id];
              return (
                <li key={device.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-line p-4">
                  <Icon name="pc" size={32} className={live ? 'text-teal' : 'text-muted'} />
                  <div className="min-w-0 flex-1 basis-48">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base">{device.name}</h3>
                      {live ? <Pill tone="good">Online</Pill> : <Pill>Offline</Pill>}
                      {live && <Pill>{MODE_NAME[live.mode]}</Pill>}
                    </div>
                    <p className="text-sm text-muted">
                      {device.os ?? 'Windows'}, paired on {formatDate(device.createdAt)}
                      {!live && `, last seen ${formatAgo(device.lastSeenAt)}`}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button small aria-label={`Rename ${device.name}`} onClick={() => setDialog({ kind: 'rename', device })}>
                      Rename
                    </Button>
                    <Button small look="danger" aria-label={`Unpair ${device.name}`} onClick={() => setDialog({ kind: 'unpair', device })}>
                      Unpair
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
        <PairForm />
      </div>
      {dialog?.kind === 'rename' && <RenameDialog device={dialog.device} onClose={close} />}
      {dialog?.kind === 'unpair' && <UnpairDialog device={dialog.device} onClose={close} />}
    </Page>
  );
}

function RenameDialog({ device, onClose }: { device: Device; onClose(): void }) {
  const { update } = useResource<Device, { name: string }>('devices');
  const [name, setName] = useState(device.name);
  return (
    <Dialog title="Rename PC" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          update.mutate({ id: device.id, name: name.trim() }, { onSuccess: onClose });
        }}
      >
        <TextField label="Name" required autoFocus maxLength={60} value={name} onChange={(event) => setName(event.target.value)} />
        <ErrorNotice error={update.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="primary" busy={update.isPending} disabled={!name.trim()}>
            Save name
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function UnpairDialog({ device, onClose }: { device: Device; onClose(): void }) {
  // Its chats, tasks and sessions are removed with it.
  const { remove } = useResource<Device, object>('devices', 'conversations', 'agent-tasks', 'sessions', 'games');
  return (
    <ConfirmDialog
      title={`Unpair ${device.name}?`}
      confirm="Unpair"
      busy={remove.isPending}
      error={remove.error}
      onClose={onClose}
      onConfirm={() =>
        remove.mutate(device.id, {
          onSuccess: () => {
            toast(`${device.name} was unpaired`);
            onClose();
          },
        })
      }
    >
      The PC is disconnected at once and can no longer use your account. Its chats, agent tasks and session history are deleted. You can pair it again later with a new code.
    </ConfirmDialog>
  );
}
