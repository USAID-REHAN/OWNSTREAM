import type { IceServers } from '@ownstream/shared';
import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { useStreamProfiles } from '@/api/hooks';
import type { StreamSession } from '@/api/types';
import { cx } from '@/lib/format';
import { preferences, setPreferences } from '@/lib/preferences';
import { useStore } from '@/lib/store';
import { useRealtime } from '@/realtime/RealtimeProvider';
import { profileSummary } from '@/sessions/text';
import { Button, IconButton, Spinner } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { BUTTONS, findGamepad, followGamepad } from './gamepad';
import { InputCapture } from './input-capture';
import { StreamState, StreamViewer } from './stream-viewer';

/** Keyboard Lock (Chrome and Edge): in full screen the game also gets Esc. */
const keyboard = (navigator as { keyboard?: { lock(): Promise<void>; unlock(): void } }).keyboard;
/** The controls go away this long after the mouse stopped. */
const HIDE_MS = 2_500;
const HINT_MS = 4_000;

/**
 * The picture of the game with the controls on top of it, as on a video site. A click on the picture gives the
 * keyboard and the mouse to the game, and then nothing but the game is visible.
 */
export function StreamPlayer({ session, endButton, children }: { session: StreamSession; endButton: ReactNode; children?: ReactNode }) {
  const { client } = useRealtime();
  const frame = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const input = useRef<InputCapture>(null);
  const [viewer] = useState(() => new StreamViewer(client, session.id, async () => (await api<{ iceServers: IceServers }>(`/sessions/${session.id}/ice-servers`)).iceServers));
  const stream = useStore(viewer.state);
  const { streamVolume: volume, streamStats, streamWide } = useStore(preferences);
  const [controlling, setControlling] = useState(false);
  const [played, setPlayed] = useState(false);
  const [muted, setMuted] = useState(!preferences.get().streamSound);
  const [fullScreen, setFullScreen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const { awake, wake } = useAwake(HIDE_MS);
  const hasGamepad = useHasGamepad();

  useEffect(() => {
    viewer.start();
    return () => viewer.close();
  }, [viewer]);

  useEffect(() => {
    const capture = new InputCapture(video.current!, (message) => viewer.sendInput(message), (active) => {
      setControlling(active);
      if (active) setPlayed(true);
    });
    input.current = capture;
    return () => capture.dispose();
  }, [viewer]);

  // The controller counts only while the game has the keyboard and the mouse too.
  useEffect(() => (controlling ? followGamepad((message) => viewer.sendInput(message)) : undefined), [controlling, viewer]);

  useEffect(() => {
    const changed = () => {
      setFullScreen(document.fullscreenElement !== null);
      if (!document.fullscreenElement) keyboard?.unlock();
    };
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);

  useEffect(() => {
    const element = video.current!;
    element.srcObject = stream.stream;
    // Browsers refuse sound on a page that was reloaded until somebody clicks. The picture still plays.
    if (stream.stream) void element.play().catch(() => setMuted(true));
  }, [stream.stream]);

  useEffect(() => {
    video.current!.volume = volume / 100;
  }, [volume]);

  const connected = stream.status === 'playing';
  // An older host app does not say what it shows. It always sends a picture.
  const shown = stream.shown ?? 'game';
  // An old host app may still say 'desktop'. The website does not show that any more.
  const visible = connected && shown === 'game';
  const title = session.gameTitle ?? 'the game';

  const play = useCallback(() => {
    setMenuOpen(false);
    void input.current?.start().catch(() => undefined);
  }, []);

  const toggleFullScreen = useCallback(async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    await frame.current?.requestFullscreen();
    await keyboard?.lock().catch(() => undefined);
    if (visible) play();
  }, [play, visible]);

  useEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [role="dialog"]');
      if (controlling || typing || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.code === 'KeyF') void toggleFullScreen();
      else if (event.code === 'KeyM') setMuted((now) => !now);
      else if (event.code === 'KeyT') setPreferences({ streamWide: !preferences.get().streamWide });
      else if (event.code === 'Escape') setMenuOpen(false);
      else return;
      wake();
    };
    document.addEventListener('keydown', pressed);
    return () => document.removeEventListener('keydown', pressed);
  }, [controlling, toggleFullScreen, wake]);

  const bar = !controlling && (awake || menuOpen || !visible);
  return (
    <div className={cx('mx-auto w-full', !streamWide && 'max-w-[calc((100dvh-13rem)*16/9)] min-w-[min(100%,24rem)]')}>
      <div
        ref={frame}
        role="group"
        aria-label={`Player for ${title}`}
        onPointerMove={wake}
        onPointerDown={wake}
        onFocus={wake}
        className={cx(
          'relative overflow-hidden bg-black text-white shadow-[0_40px_120px_-40px_var(--acc)]',
          fullScreen ? 'h-dvh w-screen' : streamWide ? 'h-[calc(100dvh-11rem)] min-h-56 w-full rounded-[14px]' : 'aspect-video w-full rounded-[18px]',
          visible && !bar && 'cursor-none',
        )}
      >
        <video
          ref={video}
          tabIndex={0}
          autoPlay
          playsInline
          muted={muted}
          aria-label={`Live picture of ${title}`}
          onClick={() => visible && play()}
          className={cx('absolute inset-0 size-full object-contain outline-none', !visible && 'opacity-0')}
        />

        {visible && !controlling && (
          <button
            type="button"
            onClick={play}
            className={cx(
              'absolute top-1/2 left-1/2 flex -translate-1/2 flex-col items-center gap-3 rounded-3xl p-3 font-semibold transition-opacity duration-200 pointer-coarse:hidden [text-shadow:0_1px_6px_#000]',
              bar || !played ? 'opacity-100' : 'opacity-0',
            )}
          >
            <span className="grid size-20 place-items-center rounded-full bg-black/60 shadow-[inset_0_0_0_1.5px_#ffffff59] transition-colors [button:hover>&]:bg-acc [button:hover>&]:text-acc-ink">
              <Icon name="play" size={38} />
            </span>
            Click to play
          </button>
        )}
        {!visible && <Waiting stream={stream} title={title} onRetry={() => viewer.retry()} onBringBack={() => viewer.bringBack()} />}
        {controlling && <MouseHint gamepad={hasGamepad} />}

        <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-3">
          {streamStats && connected && <Readings stream={stream} />}
          {stream.freeGb !== null && (
            <p role="status" className="ml-auto max-w-sm rounded-xl bg-black/80 px-4 py-2.5 text-sm text-warn">
              Your PC has only about {stream.freeGb} GB of memory left. Close other programs on it, or Windows may close the game.
            </p>
          )}
        </div>

        <div
          inert={!bar}
          className={cx('absolute inset-x-0 bottom-0 bg-linear-to-t from-black/85 to-transparent px-3 pt-14 pb-2 transition-opacity duration-200 sm:px-4', bar ? 'opacity-100' : 'pointer-events-none opacity-0')}
        >
          <div className="flex items-center gap-1">
            <Volume
              muted={muted || volume === 0}
              volume={volume}
              disabled={!stream.hasSound}
              onToggle={() => {
                if (volume === 0) setPreferences({ streamVolume: 50 });
                setMuted(volume === 0 ? false : !muted);
              }}
              onChange={(next) => {
                setPreferences({ streamVolume: next });
                setMuted(next === 0);
              }}
            />
            {connected && <LiveTime since={session.startedAt} />}
            <span className="flex-1" />
            {fullScreen && endButton}
            <Settings gamepad={hasGamepad} open={menuOpen} onToggle={() => setMenuOpen(!menuOpen)} viewer={viewer} session={session} />
            {!fullScreen && (
              <IconButton icon="wide" label={streamWide ? 'Normal size (T)' : 'Wide (T)'} onClick={() => setPreferences({ streamWide: !streamWide })} className="text-white! max-sm:hidden" />
            )}
            <IconButton icon={fullScreen ? 'shrink' : 'expand'} label={fullScreen ? 'Leave full screen (F)' : 'Full screen (F)'} onClick={() => void toggleFullScreen()} className="text-white!" />
          </div>
        </div>
      </div>
      {children}
    </div>
  );
}

/** True while a controller is connected to this computer. */
function useHasGamepad(): boolean {
  const [has, setHas] = useState(() => findGamepad() !== null);
  useEffect(() => {
    const changed = () => setHas(findGamepad() !== null);
    const names = ['gamepadconnected', 'gamepaddisconnected'];
    names.forEach((name) => window.addEventListener(name, changed));
    return () => names.forEach((name) => window.removeEventListener(name, changed));
  }, []);
  return has;
}

/** True for a while after every sign of life. */
function useAwake(ms: number) {
  const [awake, setAwake] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wake = useCallback(() => {
    setAwake(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setAwake(false), ms);
  }, [ms]);
  useEffect(() => {
    timer.current = setTimeout(() => setAwake(false), ms);
    return () => clearTimeout(timer.current);
  }, [ms]);
  return { awake, wake };
}

/** What stands in the player while there is no picture of the game. The desktop of the PC is never shown instead. */
function Waiting({ stream, title, onRetry, onBringBack }: { stream: StreamState; title: string; onRetry(): void; onBringBack(): void }) {
  if (stream.status === 'failed') {
    return (
      <div className="absolute inset-0 grid place-items-center p-6 text-center" role="alert">
        <div className="max-w-md space-y-4">
          <p>{stream.error}</p>
          <Button look="primary" onClick={onRetry}>
            Connect again
          </Button>
        </div>
      </div>
    );
  }
  if (stream.status === 'playing' && stream.shown === 'hidden') {
    return (
      <div className="absolute inset-0 grid place-items-center p-6 text-center" role="status">
        <div className="max-w-md space-y-4">
          <p>The window of {title} is minimised on your PC.</p>
          <Button look="primary" onClick={onBringBack}>
            Bring it back
          </Button>
        </div>
      </div>
    );
  }
  const starting = stream.status === 'playing';
  return (
    <div className="absolute inset-0 grid place-items-center p-6 text-center" role="status">
      <div className="max-w-md">
        <p className="flex items-center justify-center gap-3 text-lg font-semibold">
          <Spinner />
          {starting ? `Starting ${title}` : stream.status === 'connecting' ? 'Connecting to your PC' : 'The connection broke. Connecting again'}
        </p>
        {starting && <p className="mt-2 text-muted">The picture appears as soon as the game opens its window. Big games can take a few minutes.</p>}
      </div>
    </div>
  );
}

/** How to get out again. Shown for a moment, because it would cover the game. */
function MouseHint({ gamepad }: { gamepad: boolean }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), HINT_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p className={cx('pointer-events-none absolute top-5 left-1/2 w-max max-w-[90%] -translate-x-1/2 rounded-full bg-black/80 px-5 py-2.5 text-sm transition-opacity duration-500', !visible && 'opacity-0')}>
      Press Ctrl, Alt and Shift together to get your mouse back{gamepad && '. Your controller works too'}
    </p>
  );
}

function Volume({ muted, volume, disabled, onToggle, onChange }: { muted: boolean; volume: number; disabled: boolean; onToggle(): void; onChange(volume: number): void }) {
  const value = muted ? 0 : volume;
  return (
    <div className="group/volume flex items-center">
      <IconButton icon={muted ? 'muted' : 'sound'} label={muted ? 'Turn sound on (M)' : 'Turn sound off (M)'} disabled={disabled} onClick={onToggle} className="text-white!" />
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={value}
        disabled={disabled}
        aria-label="Volume"
        onChange={(event) => onChange(Number(event.target.value))}
        className="h-11 w-0 cursor-pointer opacity-0 accent-white transition-[width,opacity] duration-200 group-focus-within/volume:w-22 group-focus-within/volume:opacity-100 group-hover/volume:w-22 group-hover/volume:opacity-100 max-sm:hidden"
      />
    </div>
  );
}

function LiveTime({ since }: { since: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const seconds = since ? Math.max(0, Math.floor((now - Date.parse(since)) / 1_000)) : 0;
  const two = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3_600);
  return (
    <p className="flex items-center gap-2 px-2 text-sm font-medium tabular-nums">
      <span aria-hidden="true" className="size-2 rounded-full bg-acc" />
      Live {hours > 0 && `${hours}:`}
      {hours > 0 ? two(Math.floor(seconds / 60) % 60) : Math.floor(seconds / 60)}:{two(seconds % 60)}
    </p>
  );
}

function Settings({ gamepad, open, onToggle, viewer, session }: { gamepad: boolean; open: boolean; onToggle(): void; viewer: StreamViewer; session: StreamSession }) {
  const { data: profiles } = useStreamProfiles();
  const { streamStats } = useStore(preferences);
  const [chosen, setChosen] = useState(session.profileId ?? '');
  const choices = [{ id: '', label: 'Automatic' }, ...(profiles ?? []).filter(({ engine }) => engine === 'builtin').map((profile) => ({ id: profile.id, label: `${profile.name} (${profileSummary(profile)})` }))];
  return (
    <div className="relative">
      {open && (
        <div className="absolute right-0 bottom-[calc(100%+0.5rem)] max-h-[60vh] w-72 space-y-3 overflow-y-auto rounded-2xl bg-black/90 p-4 text-sm">
          <fieldset>
            <legend className="mb-1 font-semibold">Quality</legend>
            {choices.map(({ id, label }) => (
              <label key={id} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-white/10">
                <input
                  type="radio"
                  name="quality"
                  checked={chosen === id}
                  onChange={() => {
                    setChosen(id);
                    viewer.setQuality(profiles?.find((profile) => profile.id === id) ?? null);
                  }}
                  className="size-4 accent-acc"
                />
                {label}
              </label>
            ))}
          </fieldset>
          <label className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-2 font-semibold hover:bg-white/10">
            <input type="checkbox" checked={streamStats} onChange={(event) => setPreferences({ streamStats: event.target.checked })} className="size-4 accent-acc" />
            Show frame rate and delay
          </label>
          <details className="rounded-lg px-2">
            <summary className="min-h-10 cursor-pointer py-2 font-semibold">Controller: {gamepad ? 'connected' : 'press a button on it to connect'}</summary>
            <p className="mb-2 text-muted">It presses the keys of the game. The left stick is W, A, S and D, the right stick is the mouse. A game with other keys can be changed in its own settings.</p>
            <dl className="grid grid-cols-2 gap-y-1">
              {BUTTONS.map(({ name, does }) => (
                <div key={name} className="contents">
                  <dt className="text-muted">{name}</dt>
                  <dd>{does}</dd>
                </div>
              ))}
            </dl>
          </details>
        </div>
      )}
      <IconButton icon="settings" label="Quality and readings" aria-expanded={open} onClick={onToggle} className="text-white!" />
    </div>
  );
}

function Readings({ stream }: { stream: StreamState }) {
  const readings: [label: string, value: string | null][] = [
    ['Frame rate', stream.fps === null ? null : `${stream.fps} FPS`],
    ['Delay', stream.delayMs === null ? null : `${stream.delayMs} ms`],
    ['Speed', stream.mbps === null ? null : `${stream.mbps.toFixed(1)} Mbps`],
  ];
  return (
    <dl className="grid grid-cols-[auto_auto] gap-x-4 rounded-xl bg-black/75 px-4 py-2.5 text-sm">
      {readings.map(([label, value]) => (
        <div key={label} className="col-span-2 grid grid-cols-subgrid">
          <dt className="text-muted">{label}</dt>
          <dd className="font-semibold tabular-nums">{value ?? 'No data'}</dd>
        </div>
      ))}
      {stream.status === 'playing' && <p className={cx('col-span-2 mt-1 max-w-56', stream.relayed ? 'text-warn' : 'text-muted')}>{stream.relayed ? 'Encrypted, through a relay server. Expect more delay.' : 'Encrypted, straight from your PC'}</p>}
    </dl>
  );
}
