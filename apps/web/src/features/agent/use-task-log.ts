import type { AgentLogLine } from '@ownstream/shared';
import { useEffect, useState } from 'react';
import { errorText } from '@/lib/format';
import { useRealtime } from '@/realtime/RealtimeProvider';

const bySeq = (lines: AgentLogLine[], added: AgentLogLine[]): AgentLogLine[] => {
  const merged = new Map(lines.map((line) => [line.seq, line]));
  added.forEach((line) => merged.set(line.seq, line));
  return [...merged.values()].sort((a, b) => a.seq - b.seq);
};

/** The encrypted log of one task: first the saved lines from the PC, then every new line while it runs. */
export function useTaskLog(hostId: string, taskId: string, ready: boolean) {
  const realtime = useRealtime();
  const [lines, setLines] = useState<AgentLogLine[]>([]);
  const [status, setStatus] = useState<'waiting' | 'loading' | 'ready' | 'failed'>('waiting');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!ready) return setStatus('waiting');
    let active = true;
    const host = realtime.host(hostId);
    const stop = host.onTaskLine((line) => {
      if (line.taskId === taskId) setLines((current) => bySeq(current, [line]));
    });
    setStatus('loading');
    host.taskLog(taskId).then(
      (saved) => {
        if (!active) return;
        setLines((current) => bySeq(current, saved));
        setStatus('ready');
      },
      (failure: unknown) => {
        if (!active) return;
        setError(errorText(failure));
        setStatus('failed');
      },
    );
    return () => {
      active = false;
      stop();
    };
  }, [realtime, hostId, taskId, ready, attempt]);

  return { lines, status, error, retry: () => setAttempt((n) => n + 1) };
}
