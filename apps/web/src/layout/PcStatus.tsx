import type { AppMode } from '@ownstream/shared';
import { Link } from 'react-router';
import { cx } from '@/lib/format';
import { useStore } from '@/lib/store';
import { choosePc, useCurrentPc } from '@/realtime/host-selection';
import { useLive, useRealtime } from '@/realtime/RealtimeProvider';
import { Icon } from '@/ui/Icon';

export const MODE_NAME: Record<AppMode, string> = { ai: 'AI mode', streaming: 'Play mode' };

/** In the header of every page: the PC the pages work with, whether it can be reached, and the safety code of the encrypted link. */
export function PcStatus() {
  const { pc, pcs, live } = useCurrentPc();
  const { connection } = useLive();
  if (pc === undefined) return null;
  if (pc === null) {
    return (
      <Link to="/devices" className="text-[0.95rem] underline underline-offset-4">
        Pair your PC
      </Link>
    );
  }
  const state = connection !== 'connected' ? 'connecting' : live ? 'online' : 'offline';
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.95rem] text-[#c0c7d5]">
      {live && <SafetyCode hostId={pc.id} />}
      <span className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden="true"
          className={cx(
            'size-2 shrink-0 rounded-full',
            state === 'online' ? 'bg-good shadow-[0_0_10px_2px_var(--good)]' : 'bg-ground ring-1 ring-line ring-inset',
          )}
        />
        {pcs.length > 1 ? (
          <select aria-label="PC to use" value={pc.id} onChange={(event) => choosePc(event.target.value)} className="well min-h-9 min-w-0 py-1 pl-3 text-[0.95rem]">
            {pcs.map((device) => (
              <option key={device.id} value={device.id}>
                {device.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="min-w-0 truncate" title={pc.name}>{pc.name}</span>
        )}
        <span className="sr-only">{state === 'online' ? 'is online' : state === 'offline' ? 'is offline' : 'connecting...'}</span>
      </span>
    </div>
  );
}

/** Shown while this browser has an encrypted link to the PC. The same digits are on the PC. */
function SafetyCode({ hostId }: { hostId: string }) {
  const { status, safetyCode } = useStore(useRealtime().host(hostId).link.state);
  if (status !== 'open' || !safetyCode) return null;
  return (
    <span className="flex items-center gap-1.5" title="Compare this code with the one in Ownstream Host on your PC. If they match, nobody is listening in between.">
      <Icon name="lock" size={17} className="text-acc" />
      <span className="sr-only">Encrypted. Safety code</span>
      <span className="font-medium tracking-wide tabular-nums">
        {safetyCode.slice(0, 3)} {safetyCode.slice(3)}
      </span>
    </span>
  );
}
