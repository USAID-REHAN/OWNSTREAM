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
      <span className="flex items-center gap-2.5">
        <i className={cx('size-2 rounded-full', state === 'online' ? 'bg-acc shadow-[0_0_14px_2px_var(--acc)]' : 'bg-muted/60')} />
        {pcs.length > 1 ? (
          <select aria-label="PC to use" value={pc.id} onChange={(event) => choosePc(event.target.value)} className="well min-h-9 py-1 pl-3 text-[0.95rem]">
            {pcs.map((device) => (
              <option key={device.id} value={device.id}>
                {device.name}
              </option>
            ))}
          </select>
        ) : (
          pc.name
        )}
        <span className={state === 'online' ? 'sr-only' : 'text-muted'}>{state === 'online' ? 'is online' : state === 'offline' ? 'is offline' : 'connecting...'}</span>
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
