import { useDevices } from '@/api/hooks';
import type { Device } from '@/api/types';
import { Store, useStore } from '@/lib/store';
import { LiveHost } from './realtime-client';
import { useLive } from './RealtimeProvider';

const KEY = 'ownstream.pc';

function readSaved(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // Storage is blocked in some private windows.
  }
}

const chosen = new Store<string | null>(readSaved());

export function choosePc(id: string): void {
  chosen.set(id);
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // The choice then lasts until the tab is closed.
  }
}

export interface CurrentPc {
  /** undefined while loading, null when no PC is paired yet. */
  pc: Device | null | undefined;
  pcs: Device[];
  /** Live details, or null when the PC is offline. */
  live: LiveHost | null;
}

/** The PC the pages work with: the chosen one, otherwise one that is online, otherwise the first. */
export function useCurrentPc(): CurrentPc {
  const { data } = useDevices();
  const { hosts } = useLive();
  const wanted = useStore(chosen);
  const pcs = (data ?? []).filter((device) => device.role === 'host');
  const pc = data === undefined ? undefined : (pcs.find((d) => d.id === wanted) ?? pcs.find((d) => hosts[d.id]) ?? pcs[0] ?? null);
  return { pc, pcs, live: pc ? (hosts[pc.id] ?? null) : null };
}
