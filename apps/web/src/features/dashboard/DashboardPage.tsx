import { useState } from 'react';
import { Link } from 'react-router';
import { useAgentTasks, useAlertRules, useGames, useMe, useSessions } from '@/api/hooks';
import type { Device, Game, StreamSession } from '@/api/types';
import { cx, formatAgo, formatDateTime, formatLength } from '@/lib/format';
import { useCurrentPc } from '@/realtime/host-selection';
import { ModeSwitch } from '@/realtime/ModeSwitch';
import { LiveHost } from '@/realtime/realtime-client';
import { useRoomView } from '@/room/room-state';
import { StartSessionDialog } from '@/sessions/StartSessionDialog';
import { isOpen, SESSION_STATUS } from '@/sessions/text';
import { Button, buttonClass } from '@/ui/controls';
import { ErrorNotice, Loading, Pill } from '@/ui/feedback';
import { GUTTER, Panel, useTitle } from '@/ui/layout';
import { AskBox } from './AskBox';
import { GettingStarted } from './GettingStarted';
import { Readings } from './Readings';

export function DashboardPage() {
  const { pc, live } = useCurrentPc();
  useTitle('Home');
  useRoomView('home');

  if (pc === null) {
    return (
      <div className={cx(GUTTER, 'flex flex-1 flex-col justify-center pt-4 pb-16')}>
        <GettingStarted />
      </div>
    );
  }
  return (
    <>
      <section className={cx(GUTTER, 'flex min-h-[max(32rem,calc(100dvh-13rem))] flex-col justify-center gap-6 pt-4 pb-10 max-md:min-h-[calc(100dvh-5.5rem)] max-md:justify-end max-md:gap-4 max-md:pb-6')}>
        {pc === undefined ? <Loading rows={2} /> : live ? <Online pc={pc} live={live} /> : <Offline pc={pc} />}
      </section>
      <div className={cx(GUTTER, 'grid items-start gap-5 pb-16 lg:grid-cols-[1.5fr_1fr]')}>
        <Waiting />
        <RecentSessions />
        <TelegramPanel />
      </div>
    </>
  );
}

function Online({ pc, live }: { pc: Device; live: LiveHost }) {
  return (
    <>
      <Readings live={live} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <ModeSwitch hostId={pc.id} mode={live.mode} />
        <p className="text-[#c3cad8]">
          {pc.name}, <span>Online</span>
        </p>
      </div>
      {live.mode === 'ai' ? (
        <>
          <Headline title="Ask your own PC anything">The answer is written on your graphics card and encrypted all the way to this browser.</Headline>
          <AskBox hostId={pc.id} />
        </>
      ) : (
        <NextGame />
      )}
    </>
  );
}

function Offline({ pc }: { pc: Device }) {
  return (
    <>
      <Headline title={`${pc.name} is out of reach`}>Turn the PC on and start Ownstream Host. This page notices it within a few seconds.</Headline>
      <p className="text-muted">
        <span>Offline</span>, last seen {formatAgo(pc.lastSeenAt)}
      </p>
    </>
  );
}

function Headline({ title, children }: { title: string; children: string }) {
  return (
    <>
      <h1 className="title-huge max-w-[10em]">{title}</h1>
      <p className="max-w-[46ch] text-lg text-pretty text-[#c3cad8]">{children}</p>
    </>
  );
}

/** In Play mode: the game that was played last, otherwise a favourite, otherwise any that can start. */
function NextGame() {
  const { data: games } = useGames();
  const { data: sessions } = useSessions();
  const [starting, setStarting] = useState<Game | 'desktop' | null>(null);
  const ready = games?.filter((game) => game.launchTarget) ?? [];
  const last = sessions?.find((session) => session.gameId && ready.some((game) => game.id === session.gameId));
  const game = ready.find((one) => one.id === last?.gameId) ?? ready.find((one) => one.isFavorite) ?? ready[0];

  if (!games) return <Loading rows={2} />;
  return (
    <>
      <Headline title={game?.title ?? 'Your PC is ready to play'}>
        {game ? `${last ? lastPlayed(last) : 'Not played yet'}. Your PC is ready.` : 'Add your games in the Ownstream app on the PC. They appear here at once.'}
      </Headline>
      <div className="flex flex-wrap gap-2.5">
        {game && (
          <Button look="primary" icon="play" onClick={() => setStarting(game)}>
            Play
          </Button>
        )}
        {game && (
          <Link to="/games" className={buttonClass()}>
            All games
          </Link>
        )}
        <Button onClick={() => setStarting('desktop')}>Share the desktop</Button>
      </div>
      {starting && <StartSessionDialog game={starting === 'desktop' ? null : starting} onClose={() => setStarting(null)} />}
    </>
  );
}

const lastPlayed = ({ lengthSeconds, startedAt, createdAt }: StreamSession): string =>
  lengthSeconds ? `Played for ${formatLength(lengthSeconds)}, ${formatAgo(startedAt ?? createdAt)}` : `Played ${formatAgo(startedAt ?? createdAt)}`;

/** What needs the user now: a running session, or an agent task that waits for a yes. */
function Waiting() {
  const { data: sessions } = useSessions();
  const { data: tasks } = useAgentTasks();
  const open = sessions?.find((session) => isOpen(session.status));
  const waiting = tasks?.find((task) => task.status === 'waiting_approval');
  const items = [
    open && { key: 'session', title: open.status === 'active' ? 'A session is running' : 'Waiting for your PC to start', text: open.gameTitle ?? 'Desktop', to: `/stream/${open.id}`, action: 'Open the player' },
    waiting && { key: 'task', title: 'The agent needs your approval', text: waiting.title, to: `/tasks/${waiting.id}`, action: 'Review' },
  ].filter((item) => !!item);
  return items.map(({ key, title, text, to, action }) => (
    <div key={key} role="status" className="pane flex flex-wrap items-center justify-between gap-4 p-4 pl-6 lg:col-span-2">
      <div className="min-w-0">
        <h2>{title}</h2>
        <p className="truncate text-muted">{text}</p>
      </div>
      <Link to={to} className={buttonClass('primary', true)}>
        {action}
      </Link>
    </div>
  ));
}

function RecentSessions() {
  const { data: sessions, error, isPending, refetch } = useSessions();
  return (
    <Panel
      title="Recent sessions"
      action={
        <Link to="/stream" className="text-[0.95rem] underline decoration-white/40 underline-offset-4 hover:decoration-white">
          All sessions
        </Link>
      }
    >
      <ErrorNotice error={error} retry={() => void refetch()} />
      {isPending && <Loading rows={2} />}
      {sessions?.length === 0 && <p className="text-muted">Play a game or share the desktop, and it will be listed here.</p>}
      <ul className="divide-y divide-line">
        {sessions?.slice(0, 4).map((session) => (
          <li key={session.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
            <span className="min-w-40 flex-1 font-medium">{session.gameTitle ?? 'Desktop'}</span>
            <span className="text-[0.95rem] text-muted">
              {formatDateTime(session.startedAt ?? session.createdAt)}
              {session.lengthSeconds !== null && `, ${formatLength(session.lengthSeconds)}`}
            </span>
            <Pill tone={SESSION_STATUS[session.status].tone}>{SESSION_STATUS[session.status].label}</Pill>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function TelegramPanel() {
  const { data: me } = useMe();
  const { data: alerts } = useAlertRules();
  const on = alerts?.filter((alert) => alert.enabled).length ?? 0;
  return (
    <Panel title="Telegram alerts" action={me && (me.telegramLinked ? <Pill tone="good">Linked</Pill> : <Pill tone="warn">Not linked</Pill>)}>
      <p className="mb-4 text-muted">
        {me?.telegramLinked
          ? `${on} ${on === 1 ? 'alert is' : 'alerts are'} on. The bot also answers /status and /stop.`
          : 'Get a message when your PC goes offline, a task finishes or a task waits for your approval.'}
      </p>
      <Link to="/rules" className={buttonClass('secondary', true)}>
        {me?.telegramLinked ? 'Change alerts' : 'Link Telegram'}
      </Link>
    </Panel>
  );
}
