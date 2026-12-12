import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAlertRules, useGames, useMe, useSessions } from '@/api/hooks';
import type { Device } from '@/api/types';
import { formatAgo, formatDateTime, formatLength } from '@/lib/format';
import { useCurrentPc } from '@/realtime/host-selection';
import { ModeSwitch } from '@/realtime/ModeSwitch';
import { LiveHost } from '@/realtime/realtime-client';
import { StartSessionDialog } from '@/sessions/StartSessionDialog';
import { isOpen, SESSION_STATUS } from '@/sessions/text';
import { Button, buttonClass } from '@/ui/controls';
import { Empty, ErrorNotice, Loading, Notice, Pill } from '@/ui/feedback';
import { Meter, Page, Panel } from '@/ui/layout';
import { GettingStarted } from './GettingStarted';

export function DashboardPage() {
  const { pc, live } = useCurrentPc();
  const { data: sessions } = useSessions();
  const open = sessions?.find((session) => isOpen(session.status));

  return (
    <Page title="Dashboard">
      {open && (
        <Notice
          tone="teal"
          action={
            <Link to={`/stream/${open.id}`} className={buttonClass('primary', true)}>
              Open the player
            </Link>
          }
        >
          {open.status === 'active' ? 'A session is running: ' : 'Waiting for your PC to start: '}
          {open.gameTitle ?? 'Desktop'}
        </Notice>
      )}
      {pc === undefined && <Loading rows={2} />}
      {pc === null && <GettingStarted />}
      {pc && (
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <PcPanel pc={pc} live={live} />
          <QuickActions online={live !== null} />
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <RecentSessions />
        <TelegramPanel />
      </div>
    </Page>
  );
}

function PcPanel({ pc, live }: { pc: Device; live: LiveHost | null }) {
  return (
    <Panel title={pc.name} action={live ? <Pill tone="good">Online</Pill> : <Pill>Offline, last seen {formatAgo(pc.lastSeenAt)}</Pill>}>
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="space-y-4">
          {live ? (
            <>
              <Meter label="Processor" value={live.cpu} />
              <Meter label="Graphics card" value={live.gpu} />
              <Meter label="Memory" value={live.ram} />
            </>
          ) : (
            <p className="text-muted">Turn the PC on and start Ownstream Host. Live readings appear here within a few seconds.</p>
          )}
        </div>
        <div>
          <h3 className="mb-2 text-base">Mode</h3>
          <ModeSwitch hostId={pc.id} mode={live?.mode ?? null} />
        </div>
      </div>
    </Panel>
  );
}

function QuickActions({ online }: { online: boolean }) {
  const navigate = useNavigate();
  const { data: games } = useGames();
  const [sharing, setSharing] = useState(false);
  const favourites = games?.filter((game) => game.isFavorite).slice(0, 3) ?? [];
  return (
    <Panel title="Start something">
      <div className="grid gap-2">
        <Button icon="chat" look="primary" onClick={() => void navigate('/chat')}>
          Chat with your AI
        </Button>
        <Button icon="tasks" onClick={() => void navigate('/tasks')}>
          Give the agent a task
        </Button>
        <Button icon="stream" disabled={!online} onClick={() => setSharing(true)}>
          Share the desktop
        </Button>
      </div>
      {favourites.length > 0 && (
        <p className="mt-4 text-sm text-muted">
          Favourites:{' '}
          {favourites.map((game, i) => (
            <span key={game.id}>
              {i > 0 && ', '}
              <Link to={`/games?play=${game.id}`} className="font-medium text-text underline underline-offset-4 hover:text-teal">
                {game.title}
              </Link>
            </span>
          ))}
        </p>
      )}
      {sharing && <StartSessionDialog game={null} onClose={() => setSharing(false)} />}
    </Panel>
  );
}

function RecentSessions() {
  const { data: sessions, error, isPending, refetch } = useSessions();
  return (
    <Panel
      title="Recent sessions"
      action={
        <Link to="/stream" className="text-sm font-medium text-teal underline-offset-4 hover:underline">
          All sessions
        </Link>
      }
    >
      <ErrorNotice error={error} retry={() => void refetch()} />
      {isPending && <Loading />}
      {sessions?.length === 0 && <Empty title="No sessions yet">Play a game or share the desktop, and it will be listed here.</Empty>}
      {sessions && sessions.length > 0 && (
        <div className="relative overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-sm text-muted">
              <tr>
                <th className="pb-2 font-medium">Game</th>
                <th className="pb-2 font-medium">Started</th>
                <th className="pb-2 font-medium">Length</th>
                <th className="pb-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {sessions.slice(0, 5).map((session) => (
                <tr key={session.id} className="border-t border-line">
                  <td className="py-2.5 pr-4 font-medium">{session.gameTitle ?? 'Desktop'}</td>
                  <td className="py-2.5 pr-4 whitespace-nowrap">{formatDateTime(session.startedAt ?? session.createdAt)}</td>
                  <td className="py-2.5 pr-4 whitespace-nowrap">{session.lengthSeconds === null ? '' : formatLength(session.lengthSeconds)}</td>
                  <td className="py-2.5">
                    <Pill tone={SESSION_STATUS[session.status].tone}>{SESSION_STATUS[session.status].label}</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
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
      <Link to="/rules" className={buttonClass('secondary')}>
        {me?.telegramLinked ? 'Change alerts' : 'Link Telegram'}
      </Link>
    </Panel>
  );
}
