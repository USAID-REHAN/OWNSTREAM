import type { AppMode } from '@ownstream/shared';
import { Link } from 'react-router';
import { choosePc, useCurrentPc } from '@/realtime/host-selection';
import { useLive, useRealtime } from '@/realtime/RealtimeProvider';
import { useStore } from '@/lib/store';
import { cx } from '@/lib/format';
import { Pill } from '@/ui/feedback';
import { Icon } from '@/ui/Icon';

export const MODE_NAME: Record<AppMode, string> = { ai: 'AI mode', streaming: 'Streaming mode' };

/**
 * The strip at the top of every page: this browser on the left, the PC on the right, and the line between
 * them. The line is broken when the PC is offline, dashed when it is online, and flows with a lock on it
 * while an encrypted link is open.
 */
export function LinkLine() {
  const { pc, pcs, live } = useCurrentPc();
  const { connection } = useLive();
  return (
    <div className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3 sm:px-8">
      {pc ? (
        <>
          <span className="flex items-center gap-2 text-sm text-muted max-sm:sr-only">
            <Icon name="laptop" /> This browser
          </span>
          <Wire hostId={pc.id} online={live !== null} />
          <span className="flex items-center gap-2 text-sm font-semibold">
            <Icon name="pc" className={live ? 'text-teal' : 'text-muted'} />
            {pcs.length > 1 ? (
              <select
                aria-label="PC to use"
                value={pc.id}
                onChange={(event) => choosePc(event.target.value)}
                className="rounded-md border border-line bg-field px-2 py-1"
              >
                {pcs.map((device) => (
                  <option key={device.id} value={device.id}>
                    {device.name}
                  </option>
                ))}
              </select>
            ) : (
              pc.name
            )}
          </span>
          <span className="sm:ml-auto">
            {connection !== 'connected' ? (
              <Pill tone="warn">Connecting to the server</Pill>
            ) : live ? (
              <Pill tone={live.mode === 'ai' ? 'teal' : 'good'}>{MODE_NAME[live.mode]}</Pill>
            ) : (
              <Pill>PC is offline</Pill>
            )}
          </span>
        </>
      ) : (
        pc === null && (
          <p className="text-sm text-muted">
            No PC is paired yet.{' '}
            <Link to="/devices" className="font-semibold text-teal underline underline-offset-4">
              Pair your PC
            </Link>
          </p>
        )
      )}
    </div>
  );
}

function Wire({ hostId, online }: { hostId: string; online: boolean }) {
  const { status, safetyCode } = useStore(useRealtime().host(hostId).link.state);
  const open = online && status === 'open';
  const label = open ? 'Encrypted link open' : online ? 'Online' : 'Not connected';
  return (
    <span className="flex items-center gap-2" title={open ? 'Compare this code with the one in Ownstream Host on your PC. If they match, nobody is listening in between.' : label}>
      <svg width="92" height="20" viewBox="0 0 92 20" role="img" aria-label={label} className={cx(open ? 'text-teal' : online ? 'text-muted' : 'text-line')}>
        {online ? (
          <path d="M2 10h88" stroke="currentColor" strokeWidth="2" strokeDasharray="7 5" strokeLinecap="round" className={open ? 'link-flow' : undefined} />
        ) : (
          <path d="M2 10h34M56 10h34M42 5l8 10M50 5l-8 10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        )}
        {open && (
          <g>
            <circle cx="46" cy="10" r="10" fill="var(--color-ground)" />
            <path d="M41 9.5h10v6.5H41zM43 9.5V7.5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          </g>
        )}
      </svg>
      {open && safetyCode && (
        <span className="text-sm text-muted max-md:hidden">
          Safety code <span className="font-semibold tracking-wide text-teal tabular-nums">{safetyCode.slice(0, 3)} {safetyCode.slice(3)}</span>
        </span>
      )}
    </span>
  );
}
