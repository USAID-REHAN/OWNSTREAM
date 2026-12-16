import { AppMode, RealtimeEvent } from '@ownstream/shared';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, ReactNode, useContext, useEffect, useRef, useState } from 'react';
import type { Resource } from '@/api/hooks';
import { env } from '@/lib/env';
import { useStore } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { HostClient } from './host-client';
import { LiveState, RealtimeClient } from './realtime-client';
import { SecureLink } from './secure-link';

/** The live connection, and one encrypted client per PC that is made when a page first needs it. */
export class Realtime {
  private readonly hosts = new Map<string, HostClient>();

  constructor(readonly client: RealtimeClient) {}

  host(hostId: string): HostClient {
    let host = this.hosts.get(hostId);
    if (!host) {
      host = new HostClient(new SecureLink(this.client, hostId));
      this.hosts.set(hostId, host);
    }
    return host;
  }

  setMode(hostId: string, mode: AppMode): Promise<void> {
    return this.client.setMode(hostId, mode);
  }
}

const RealtimeContext = createContext<Realtime | null>(null);

/** Events that mean a saved list changed on the server, and which list to load again. */
const REFRESH: Partial<Record<string, Resource[]>> = {
  [RealtimeEvent.HostOnline]: ['devices'],
  [RealtimeEvent.HostOffline]: ['devices'],
  [RealtimeEvent.AgentRun]: ['agent-tasks'],
  [RealtimeEvent.AgentApproval]: ['agent-tasks'],
  [RealtimeEvent.AgentDecision]: ['agent-tasks'],
  [RealtimeEvent.AgentFinished]: ['agent-tasks'],
  [RealtimeEvent.GamesChanged]: ['games'],
  [RealtimeEvent.SessionReady]: ['sessions'],
  [RealtimeEvent.SessionReject]: ['sessions'],
  [RealtimeEvent.SessionEnd]: ['sessions'],
  // Anything could have changed while this tab was disconnected.
  opened: ['devices', 'games', 'agent-tasks', 'sessions'],
};

const tokens = {
  current: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
  refresh: async () => (await supabase.auth.refreshSession()).data.session?.access_token ?? null,
};

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [realtime] = useState(() => new Realtime(new RealtimeClient(tokens, env.VITE_API_URL)));

  useEffect(() => {
    const { client } = realtime;
    const stopListening = Object.entries(REFRESH).map(([event, resources]) =>
      client.on(event, () => resources?.forEach((resource) => void queryClient.invalidateQueries({ queryKey: [resource] }))),
    );
    client.start();
    return () => {
      stopListening.forEach((stop) => stop());
      client.stop();
    };
  }, [realtime, queryClient]);

  return <RealtimeContext.Provider value={realtime}>{children}</RealtimeContext.Provider>;
}

export const RealtimeTestProvider = RealtimeContext.Provider;

export function useRealtime(): Realtime {
  const realtime = useContext(RealtimeContext);
  if (!realtime) throw new Error('useRealtime needs a RealtimeProvider');
  return realtime;
}

export function useLive(): LiveState {
  return useStore(useRealtime().client.live);
}

/** Runs a handler whenever the server sends this event. */
export function useRealtimeEvent<T>(event: string, handler: (payload: T) => void): void {
  const { client } = useRealtime();
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => client.on<T>(event, (payload) => latest.current(payload)), [client, event]);
}
