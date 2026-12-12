import type { AppMode } from '@ownstream/shared';
import { useState } from 'react';
import { useSessions } from '@/api/hooks';
import { cx } from '@/lib/format';
import { ConfirmDialog, toast, toastError } from '@/ui/feedback';
import { Spinner } from '@/ui/controls';
import { useRealtime } from './RealtimeProvider';

const MODES: { mode: AppMode; name: string; about: string }[] = [
  { mode: 'ai', name: 'AI', about: 'Chat and agent tasks use the graphics card.' },
  { mode: 'streaming', name: 'Streaming', about: 'Games get the whole graphics card. The AI model is unloaded.' },
];

export function useModeSwitch(hostId: string) {
  const realtime = useRealtime();
  const [switching, setSwitching] = useState<AppMode | null>(null);
  const switchTo = async (mode: AppMode): Promise<boolean> => {
    setSwitching(mode);
    try {
      await realtime.setMode(hostId, mode);
      return true;
    } catch (error) {
      toastError(error);
      return false;
    } finally {
      setSwitching(null);
    }
  };
  return { switching, switchTo };
}

/** AI or Streaming. Only one can run at a time, because both need the same graphics memory. */
export function ModeSwitch({ hostId, mode }: { hostId: string; mode: AppMode | null }) {
  const { switching, switchTo } = useModeSwitch(hostId);
  const { data: sessions } = useSessions();
  const [confirming, setConfirming] = useState(false);
  const openSession = sessions?.some((s) => s.hostDeviceId === hostId && (s.status === 'active' || s.status === 'requested'));

  const choose = async (next: AppMode) => {
    if (next === mode || switching) return;
    if (next === 'ai' && openSession && !confirming) return setConfirming(true);
    setConfirming(false);
    if (await switchTo(next)) toast(next === 'ai' ? 'AI mode is on' : 'Streaming mode is on');
  };

  return (
    <>
      <div role="radiogroup" aria-label="PC mode" className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-ground p-1">
        {MODES.map((option) => (
          <button
            key={option.mode}
            type="button"
            role="radio"
            aria-checked={mode === option.mode}
            disabled={mode === null || switching !== null}
            onClick={() => void choose(option.mode)}
            className={cx(
              'flex min-h-10 items-center justify-center gap-2 rounded-lg font-semibold transition-colors disabled:cursor-not-allowed',
              mode === option.mode ? 'bg-teal text-teal-ink' : 'text-muted hover:bg-field hover:text-text disabled:opacity-60',
            )}
          >
            {switching === option.mode && <Spinner />}
            {option.name}
          </button>
        ))}
      </div>
      <p className="mt-2 text-sm text-muted">
        {switching ? 'Your PC is switching. This can take a few seconds.' : mode ? MODES.find((m) => m.mode === mode)?.about : 'Turn the PC on to change its mode.'}
      </p>
      {confirming && (
        <ConfirmDialog title="Switch to AI mode?" confirm="End session and switch" onConfirm={() => void choose('ai')} onClose={() => setConfirming(false)}>
          A session is open on this PC. Switching ends it. The game keeps running on the PC.
        </ConfirmDialog>
      )}
    </>
  );
}
