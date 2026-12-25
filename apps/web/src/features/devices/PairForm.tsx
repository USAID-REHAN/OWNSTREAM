import { RealtimeEvent } from '@ownstream/shared';
import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import { useSave } from '@/api/hooks';
import { HOST_DOWNLOAD_URL } from '@/lib/links';
import { useRealtimeEvent } from '@/realtime/RealtimeProvider';
import { Button, TextField } from '@/ui/controls';
import { ErrorNotice, Notice, toast } from '@/ui/feedback';
import { Panel } from '@/ui/layout';

/** The PC collects its token within a few seconds. After this long, something is wrong with it. */
const PICKUP_MS = 30_000;

/** The PC shows a six digit code and the user types it here, so only someone in front of the PC can add it. */
export function PairForm() {
  const [code, setCode] = useState('');
  const [waitingFor, setWaitingFor] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const pair = useSave((value: string) => api<{ hostName: string | null }>('/devices/pair', { method: 'POST', body: { code: value } }), 'devices');

  useRealtimeEvent(RealtimeEvent.HostOnline, () => {
    if (!waitingFor) return;
    toast(`${waitingFor} is paired and online`);
    setWaitingFor(null);
  });

  useEffect(() => {
    setSlow(false);
    if (!waitingFor) return;
    const timer = setTimeout(() => setSlow(true), PICKUP_MS);
    return () => clearTimeout(timer);
  }, [waitingFor]);

  return (
    <Panel title="Pair a PC">
      <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm text-muted marker:text-acc">
        <li>
          Install{' '}
          <a href={HOST_DOWNLOAD_URL} target="_blank" rel="noreferrer" className="font-medium text-text underline underline-offset-4 hover:text-acc">
            Ownstream Host
          </a>{' '}
          on your gaming PC and start it.
        </li>
        <li>Type the code it shows. A code works once and lasts five minutes.</li>
      </ol>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          pair.mutate(code, {
            onSuccess: ({ hostName }) => {
              setCode('');
              setWaitingFor(hostName ?? 'Your PC');
            },
          });
        }}
      >
        <TextField
          label="Code from the PC"
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000000"
          required
          pattern="\d{6}"
          title="Six digits"
          style={{ fontSize: '1.5rem', letterSpacing: '0.35em', fontVariantNumeric: 'tabular-nums' }}
        />
        <ErrorNotice error={pair.error} />
        {waitingFor && (
          <Notice tone={slow ? 'warn' : 'acc'}>
            {slow ? `${waitingFor} has not connected yet. Check that Ownstream Host is still open and has internet.` : `Code accepted. Waiting for ${waitingFor} to connect.`}
          </Notice>
        )}
        <Button type="submit" look="primary" busy={pair.isPending} disabled={code.length !== 6} className="w-full">
          Pair PC
        </Button>
      </form>
    </Panel>
  );
}
