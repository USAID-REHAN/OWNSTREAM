import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useConversations, usePersonas } from '@/api/hooks';
import type { Conversation } from '@/api/types';
import { cx, formatAgo } from '@/lib/format';
import { useCurrentPc } from '@/realtime/host-selection';
import { useModeSwitch } from '@/realtime/ModeSwitch';
import { LiveHost } from '@/realtime/realtime-client';
import { useRoomView } from '@/room/room-state';
import { Button, buttonClass } from '@/ui/controls';
import { Empty, ErrorNotice, Loading, Notice, toastError } from '@/ui/feedback';
import { GUTTER, Page, useTitle } from '@/ui/layout';
import { ChatSettings } from './ChatSettings';
import { ChatThread } from './ChatThread';
import { useNewChat } from './new-chat';

export function ChatPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const { pc, live } = useCurrentPc();
  const { data: conversations, error, isPending, refetch } = useConversations();
  const { data: personas } = usePersonas();
  const { start, busy } = useNewChat();
  useTitle('Chat');
  useRoomView('chat');

  const mine = conversations?.filter((c) => c.hostDeviceId === pc?.id);
  const selected = mine?.find((c) => c.id === conversationId);

  // Opening the page without a conversation shows the most recent one.
  const first = mine?.[0]?.id;
  useEffect(() => {
    if (mine && !selected && first) void navigate(`/chat/${first}`, { replace: true });
  }, [mine, selected, first, navigate]);

  const startChat = () => {
    if (pc) start(pc.id, { onSuccess: (conversation) => void navigate(`/chat/${conversation.id}`), onError: toastError });
  };

  if (pc === null) {
    return (
      <Page title="Chat" view="chat" about="Questions are answered by a model on your own PC.">
        <Empty
          title="Pair your PC first"
          action={
            <Link to="/devices" className={buttonClass('primary')}>
              Pair your PC
            </Link>
          }
        >
          The AI runs there, so chat needs a paired PC.
        </Empty>
      </Page>
    );
  }
  if (!isPending && mine?.length === 0) {
    return (
      <div className={cx(GUTTER, 'flex max-w-[44rem] flex-1 flex-col items-start justify-center gap-6 pb-[16vh]')}>
        {pc && <PcBanner hostId={pc.id} name={pc.name} live={live} />}
        <h1 className="title-huge">Ask your first question</h1>
        <p className="max-w-[46ch] text-lg text-[#c3cad8]">Try "Explain recursion with one small example" or "Write a short study plan for my databases exam".</p>
        <Button look="primary" icon="plus" busy={busy} onClick={startChat}>
          New chat
        </Button>
      </div>
    );
  }

  return (
    <div className={cx(GUTTER, 'flex w-full max-w-[84rem] flex-1 flex-col gap-3 pb-3 lg:min-h-0')}>
      <h1 className="sr-only">Chat</h1>
      <ErrorNotice error={error} retry={() => void refetch()} />
      {pc && <PcBanner hostId={pc.id} name={pc.name} live={live} />}
      {isPending && <Loading rows={4} />}
      {mine && (
        <div className="pane grid flex-1 gap-3 p-3 lg:min-h-0 lg:grid-cols-[15rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
          <aside className="flex min-h-0 flex-col gap-3 p-1">
            <Button small icon="plus" busy={busy} disabled={!pc} onClick={startChat} className="w-full shrink-0">
              New chat
            </Button>
            <ConversationList conversations={mine} selectedId={selected?.id} />
            {selected && pc && <ChatSettings key={selected.id} hostId={pc.id} live={live} conversation={selected} personas={personas ?? []} />}
          </aside>
          {selected && pc && <ChatThread key={selected.id} hostId={pc.id} live={live} conversation={selected} persona={personas?.find((p) => p.id === selected.personaId) ?? null} />}
        </div>
      )}
    </div>
  );
}

function PcBanner({ hostId, name, live }: { hostId: string; name: string; live: LiveHost | null }) {
  const { switching, switchTo } = useModeSwitch(hostId);
  if (!live) return <Notice>{name} is offline. Your chats are stored on it, so they can be read when it is back online.</Notice>;
  if (live.mode === 'ai') return null;
  return (
    <Notice
      action={
        <Button small busy={switching !== null} onClick={() => void switchTo('ai')}>
          Switch to AI mode
        </Button>
      }
    >
      {name} is in Play mode, so the AI model is unloaded. Switching back ends an open session.
    </Notice>
  );
}

function ConversationList({ conversations, selectedId }: { conversations: Conversation[]; selectedId?: string }) {
  return (
    <nav aria-label="Conversations" className="scroll-box min-h-0 flex-1 max-lg:max-h-36">
      <ul className="space-y-0.5">
        {conversations.map((c) => (
          <li key={c.id}>
            <Link
              to={`/chat/${c.id}`}
              aria-current={c.id === selectedId ? 'page' : undefined}
              className={cx('block rounded-xl px-3 py-2 text-sm text-muted transition-colors', c.id === selectedId ? 'bg-white/10' : 'hover:bg-white/5')}
            >
              <span className="block truncate text-[0.95rem] font-medium text-text">{c.title}</span>
              {formatAgo(c.updatedAt)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
