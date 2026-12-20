import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '@/api/client';
import { useDevices, useSave, useSession } from '@/api/hooks';
import type { StreamSession } from '@/api/types';
import { cx, formatDateTime, formatLength } from '@/lib/format';
import { isOpen, SESSION_STATUS } from '@/sessions/text';
import { Button, buttonClass } from '@/ui/controls';
import { ErrorNotice, Loading, Notice, Pill, toast, toastError } from '@/ui/feedback';
import { GUTTER, Page, Panel, useTitle } from '@/ui/layout';
import { useRoomView } from '@/room/room-state';
import { StreamPlayer } from './StreamPlayer';

export function PlayerPage() {
  const { sessionId = '' } = useParams();
  const { data: session, error, isPending, refetch } = useSession(sessionId);
  const { data: devices } = useDevices();
  const end = useSave((id: string) => api<StreamSession>(`/sessions/${id}`, { method: 'PATCH', body: { action: 'end' } }), 'sessions');
  const pcName = devices?.find((d) => d.id === session?.hostDeviceId)?.name ?? 'your PC';
  const endButton = session && isOpen(session.status) && (
    <Button look="danger" busy={end.isPending} onClick={() => end.mutate(session.id, { onSuccess: () => toast('Session ended'), onError: toastError })}>
      End session
    </Button>
  );
  if (session?.status === 'active' && session.engine === 'builtin') return <Player session={session} pcName={pcName} endButton={endButton} />;

  return (
    <Page
      title={session ? (session.gameTitle ?? 'Desktop') : 'Session'}
      action={
        session && (
          <div className="flex items-center gap-3">
            <Pill tone={SESSION_STATUS[session.status].tone}>{SESSION_STATUS[session.status].label}</Pill>
            {endButton}
          </div>
        )
      }
    >
      <ErrorNotice error={error} retry={() => void refetch()} />
      {isPending && <Loading />}
      {session?.status === 'requested' && (
        <Notice>Waiting for {pcName}. If the PC asks for permission, someone has to accept on its screen within two minutes.</Notice>
      )}
      {session?.status === 'active' && session.engine === 'pro' && <MoonlightSteps session={session} pcName={pcName} />}
      {session && !isOpen(session.status) && <FinishedSession session={session} />}
    </Page>
  );
}

/** The game comes first and as big as the window allows. Its name and everything else stand below it. */
function Player({ session, pcName, endButton }: { session: StreamSession; pcName: string; endButton: ReactNode }) {
  const title = session.gameTitle ?? 'Desktop';
  useTitle(title);
  useRoomView('page', true);
  return (
    <div className={cx(GUTTER, 'mx-auto w-full max-w-[120rem] pt-1 pb-12')}>
      <StreamPlayer key={session.id} session={session} endButton={endButton}>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div>
            <h1 className="text-[1.6rem]">{title}</h1>
            <p className="mt-1 max-w-[75ch] text-sm text-muted">
              {session.gameTitle ? `Only the game on ${pcName} is shown and controlled here.` : `The whole desktop of ${pcName} is shown and controlled here.`} The session ends by itself a minute after
              you leave this page.
            </p>
          </div>
          {endButton}
        </div>
      </StreamPlayer>
    </div>
  );
}

/** Pro mode: Sunshine on the PC sends the picture to the Moonlight app, not to this page. */
function MoonlightSteps({ session, pcName }: { session: StreamSession; pcName: string }) {
  return (
    <Panel title={`Watch ${session.gameTitle ?? 'the desktop'} in Moonlight`}>
      <ol className="max-w-[70ch] list-decimal space-y-2 pl-5 marker:text-acc">
        <li>Open the Moonlight app on this computer.</li>
        <li>Choose {pcName} and start Desktop. The game is already open on the PC.</li>
        <li>Come back here and press End session when you have finished.</li>
      </ol>
      <p className="mt-4 max-w-[70ch] text-muted">
        First time? Install Moonlight here and Sunshine on the PC, put both computers in the same Tailscale network, and pair them once while you are at the PC.
      </p>
    </Panel>
  );
}

function FinishedSession({ session }: { session: StreamSession }) {
  return (
    <Panel title={session.status === 'ended' ? 'This session is over' : 'This session did not start'}>
      {session.note && <p className="mb-4">{session.note}</p>}
      <dl className="mb-5 grid max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
        <dt className="text-muted">Started</dt>
        <dd>{formatDateTime(session.startedAt)}</dd>
        <dt className="text-muted">Length</dt>
        <dd>{formatLength(session.lengthSeconds)}</dd>
        {session.avgFps !== null && (
          <>
            <dt className="text-muted">Average FPS</dt>
            <dd>{session.avgFps}</dd>
          </>
        )}
        {session.avgLatencyMs !== null && (
          <>
            <dt className="text-muted">Average delay</dt>
            <dd>{session.avgLatencyMs} ms</dd>
          </>
        )}
      </dl>
      <Link to="/games" className={buttonClass('primary')}>
        Back to your games
      </Link>
    </Panel>
  );
}
