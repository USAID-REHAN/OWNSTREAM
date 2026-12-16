import type { IceServers } from '@ownstream/shared';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { useStreamProfiles } from '@/api/hooks';
import type { StreamSession } from '@/api/types';
import { cx } from '@/lib/format';
import { preferences } from '@/lib/preferences';
import { useStore } from '@/lib/store';
import { useRealtime } from '@/realtime/RealtimeProvider';
import { profileSummary } from '@/sessions/text';
import { Button, IconButton, Spinner } from '@/ui/controls';
import { InputCapture } from './input-capture';
import { StreamState, StreamViewer } from './stream-viewer';

/** Keyboard Lock (Chrome and Edge): in full screen the game also gets Esc, Alt+Tab and the Windows key. */
const keyboard = (navigator as { keyboard?: { lock(): Promise<void>; unlock(): void } }).keyboard;

export function StreamPlayer({ session, endButton }: { session: StreamSession; endButton: ReactNode }) {
  const { client } = useRealtime();
  const { data: profiles } = useStreamProfiles();
  const frame = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const input = useRef<InputCapture>(null);
  const [viewer] = useState(() => new StreamViewer(client, session.id, async () => (await api<{ iceServers: IceServers }>(`/sessions/${session.id}/ice-servers`)).iceServers));
  const stream = useStore(viewer.state);
  const [controlling, setControlling] = useState(false);
  const [muted, setMuted] = useState(!preferences.get().streamSound);
  const [fullScreen, setFullScreen] = useState(false);

  useEffect(() => {
    viewer.start();
    return () => viewer.close();
  }, [viewer]);

  useEffect(() => {
    const capture = new InputCapture(video.current!, (message) => viewer.sendInput(message), setControlling);
    input.current = capture;
    return () => capture.dispose();
  }, [viewer]);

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

  const toggleFullScreen = async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    await frame.current?.requestFullscreen();
    await keyboard?.lock().catch(() => undefined);
  };

  const playing = stream.status === 'playing';
  return (
    <div ref={frame} className="flex flex-col overflow-hidden rounded-[20px] bg-black shadow-[0_0_0_1px_#ffffff1f,0_0_90px_-20px_var(--acc)] [&:fullscreen]:rounded-none">
      {!(fullScreen && controlling) && <Readings stream={stream} />}

      <div className="relative min-h-0 flex-1">
        <video
          ref={video}
          tabIndex={0}
          autoPlay
          playsInline
          muted={muted}
          aria-label={`Live picture of ${session.gameTitle ?? 'the desktop'}`}
          onClick={() => playing && void input.current?.start()}
          className={cx('aspect-video w-full bg-black object-contain', fullScreen && 'aspect-auto h-full', playing && !controlling && 'cursor-pointer')}
        />
        {playing && !controlling && (
          <p className="pointer-events-none absolute inset-x-0 bottom-4 mx-auto w-fit rounded-full bg-black/75 px-4 py-2 text-sm max-sm:hidden">
            Click the picture to use your keyboard and mouse
          </p>
        )}
        {!playing && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center">
            {stream.status === 'failed' ? (
              <div className="max-w-md space-y-4" role="alert">
                <p>{stream.error}</p>
                <Button look="primary" onClick={() => viewer.retry()}>
                  Connect again
                </Button>
              </div>
            ) : (
              <p role="status" className="flex items-center gap-3 text-muted">
                <Spinner />
                {stream.status === 'connecting' ? 'Connecting to your PC' : 'The connection broke. Connecting again'}
              </p>
            )}
          </div>
        )}
      </div>

      {!(fullScreen && controlling) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line bg-ground/60 px-4 py-3">
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted">Quality</span>
            <select
              defaultValue={session.profileId ?? ''}
              onChange={(event) => viewer.setQuality(profiles?.find((p) => p.id === event.target.value) ?? null)}
              className="well h-10 max-w-64 px-3"
            >
              <option value="">Automatic</option>
              {profiles
                ?.filter((profile) => profile.engine === 'builtin')
                .map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.name} ({profileSummary(profile)})
                  </option>
                ))}
            </select>
          </label>
          <IconButton icon={muted ? 'muted' : 'sound'} label={muted ? 'Turn sound on' : 'Turn sound off'} disabled={!stream.hasSound} onClick={() => setMuted(!muted)} />
          <IconButton icon="expand" label={fullScreen ? 'Leave full screen' : 'Full screen'} onClick={() => void toggleFullScreen()} />
          <p className="min-w-0 flex-1 text-sm text-muted max-md:hidden">
            {controlling ? 'Press Esc to get your mouse back.' : 'In full screen, hold Esc to get your mouse back.'}
          </p>
          <div className="ml-auto">{endButton}</div>
        </div>
      )}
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
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line bg-ground/60 px-4 py-2.5 text-sm">
      <dl className="flex flex-wrap gap-x-6 gap-y-1">
        {readings.map(([label, value]) => (
          <div key={label} className="flex gap-2">
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-16 font-semibold tabular-nums">{value ?? 'No data'}</dd>
          </div>
        ))}
      </dl>
      {stream.status === 'playing' && (
        <p className={cx('sm:ml-auto', stream.relayed ? 'text-warn' : 'text-muted')}>
          {stream.relayed ? 'Encrypted, through a relay server. Expect more delay.' : 'Encrypted, straight from your PC'}
        </p>
      )}
    </div>
  );
}
