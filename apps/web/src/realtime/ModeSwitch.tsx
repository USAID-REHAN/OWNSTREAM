import type { AppMode } from '@ownstream/shared';
import { useState } from 'react';
import { useSessions } from '@/api/hooks';
import { cx } from '@/lib/format';
import { ConfirmDialog, toast, toastError } from '@/ui/feedback';
import { useRealtime } from './RealtimeProvider';

const MODES: { mode: AppMode; name: string }[] = [
  { mode: 'ai', name: 'AI' },
  { mode: 'streaming', name: 'Play' },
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

/** AI or Play. Only one can run at a time, because both need the same graphics memory. */
export function ModeSwitch({ hostId, mode }: { hostId: string; mode: AppMode | null }) {
  const { switching, switchTo } = useModeSwitch(hostId);
  const { data: sessions } = useSessions();
  const [confirming, setConfirming] = useState(false);
  const openSession = sessions?.some((s) => s.hostDeviceId === hostId && (s.status === 'active' || s.status === 'requested'));

  const choose = async (next: AppMode) => {
    if (next === mode || switching) return;
    if (next === 'ai' && openSession && !confirming) return setConfirming(true);
    setConfirming(false);
    if (await switchTo(next)) toast(next === 'ai' ? 'AI mode is on' : 'Play mode is on');
  };

  return (
    <>
      <div role="radiogroup" aria-label="PC mode" data-mode={switching ?? mode ?? 'ai'} className={cx('mode-switch w-fit', mode === null && 'opacity-50')}>
        {MODES.map((option) => (
          <button
            key={option.mode}
            type="button"
            role="radio"
            aria-checked={mode === option.mode}
            data-on={(switching ?? mode) === option.mode}
            disabled={mode === null || switching !== null}
            onClick={() => void choose(option.mode)}
          >
            {option.name}
          </button>
        ))}
      </div>
      {switching && (
        <p role="status" className="sr-only">
          Your PC is switching. This can take a few seconds.
        </p>
      )}
      {confirming && (
        <ConfirmDialog title="Switch to AI mode?" confirm="End session and switch" onConfirm={() => void choose('ai')} onClose={() => setConfirming(false)}>
          A session is open on this PC. Switching ends it and closes the game. Save your progress first.
        </ConfirmDialog>
      )}
    </>
  );
}
