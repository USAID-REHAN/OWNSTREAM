import { heavyLoadText } from '@ownstream/shared';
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
import { ErrorNotice, Loading, Notice, Pill } from '@/ui/feedback';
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
      <div className={cx(GUTTER, 'mx-auto w-full max-w-[84rem] py-4 sm:py-6')}>
        <GettingStarted />
      </div>
    );
  }
  return (
    <div className={cx(GUTTER, 'mx-auto grid w-full max-w-[84rem] items-start gap-4 py-3 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-6')}>
      <section className="space-y-2">
        <div className="pane flex flex-col gap-3 p-4 sm:p-5">
          {pc === undefined ? <Loading rows={2} /> : live ? <Online pc={pc} live={live} /> : <Offline pc={pc} />}
        </div>
        {pc && live && live.full.length > 0 && <Notice>{heavyLoadText(live.full)}</Notice>}
        {pc && live && <Readings live={live} />}
        <Waiting />
      </section>
      <div className="space-y-3">
        <RecentSessions />
        <TelegramPanel />
      </div>
    </div>
  );
}

function Online({ pc, live }: { pc: Device; live: LiveHost }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <ModeSwitch hostId={pc.id} mode={live.mode} />
        <p className="flex min-w-0 flex-1 items-baseline gap-1 text-[#c3cad8]" title={pc.name}>
          <span className="truncate">{pc.name},</span> <span>Online</span>
        </p>
      </div>
      {live.mode === 'ai' ? (
        <>
          <Headline title="Ask your own PC anything">Your PC generates the answer and sends it to this browser encrypted.</Headline>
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
      <Headline title="Your PC is out of reach">Turn on your PC and open Ownstream Host to reconnect.</Headline>
      <p className="text-muted">
        <span className="block truncate font-medium text-text" title={pc.name}>{pc.name}</span>
        Last seen {formatAgo(pc.lastSeenAt)}
      </p>
    </>
  );
}

function Headline({ title, children }: { title: string; children: string }) {
  return (
    <div className="space-y-2">
      <h1 className="text-[clamp(1.85rem,3.1vw,2.8rem)] leading-[1.08] wrap-anywhere">{title}</h1>
      <p className="max-w-[48ch] text-pretty text-[#c3cad8]">{children}</p>
    </div>
  );
}

/** In Play mode: the game that was played last, otherwise a favourite, otherwise any that can start. */
function NextGame() {
  const { data: games } = useGames();
  const { data: sessions } = useSessions();
  const [starting, setStarting] = useState<Game | null>(null);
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
      </div>
      {starting && <StartSessionDialog game={starting} onClose={() => setStarting(null)} />}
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
    <div key={key} role="status" className="pane flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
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
      {sessions?.length === 0 && <p className="text-muted">Play a game, and it will be listed here.</p>}
      <ul className="divide-y divide-line">
        {sessions?.slice(0, 3).map((session) => (
          <li key={session.id} className="flex items-center justify-between gap-2 py-2">
            <div className="min-w-0 lg:flex lg:items-baseline lg:gap-2.5">
              <p className="truncate font-medium">{session.gameTitle ?? 'Desktop'}</p>
              <p className="shrink-0 text-sm text-muted">
                {formatDateTime(session.startedAt ?? session.createdAt)}
                {session.lengthSeconds !== null && `, ${formatLength(session.lengthSeconds)}`}
              </p>
            </div>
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
          : 'Get notified about PC downtime and agent tasks.'}
      </p>
      <Link to="/rules" className={buttonClass('secondary', true)}>
        {me?.telegramLinked ? 'Change alerts' : 'Link Telegram'}
      </Link>
    </Panel>
  );
}
