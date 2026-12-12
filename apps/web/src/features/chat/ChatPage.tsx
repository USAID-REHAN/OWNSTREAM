import { DEFAULT_MODEL } from '@ownstream/shared';
import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useConversations, usePersonas, useResource } from '@/api/hooks';
import type { Conversation, Persona } from '@/api/types';
import { cx, formatAgo } from '@/lib/format';
import { useCurrentPc } from '@/realtime/host-selection';
import { useModeSwitch } from '@/realtime/ModeSwitch';
import { LiveHost } from '@/realtime/realtime-client';
import { Button, buttonClass } from '@/ui/controls';
import { Empty, ErrorNotice, Loading, Notice, toastError } from '@/ui/feedback';
import { Page } from '@/ui/layout';
import { ChatSettings } from './ChatSettings';
import { ChatThread } from './ChatThread';

const newChatTitle = () => `Chat on ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date())}`;

export function ChatPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const { pc, live } = useCurrentPc();
  const { data: conversations, error, isPending, refetch } = useConversations();
  const { data: personas } = usePersonas();
  const { create } = useResource<Conversation, { hostDeviceId: string; title: string; model?: string }>('conversations');

  const mine = conversations?.filter((c) => c.hostDeviceId === pc?.id);
  const selected = mine?.find((c) => c.id === conversationId);

  // Opening the page without a conversation shows the most recent one.
  const first = mine?.[0]?.id;
  useEffect(() => {
    if (mine && !selected && first) void navigate(`/chat/${first}`, { replace: true });
  }, [mine, selected, first, navigate]);

  const startChat = () => {
    if (!pc) return;
    create.mutate(
      { hostDeviceId: pc.id, title: newChatTitle(), model: selected?.model ?? DEFAULT_MODEL },
      { onSuccess: (conversation) => void navigate(`/chat/${conversation.id}`), onError: toastError },
    );
  };

  if (pc === null) {
    return (
      <Page title="AI chat" about="Questions are answered by a model on your own PC.">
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

  return (
    <Page
      title="AI chat"
      about="Questions and answers are encrypted between this browser and your PC, and saved only on the PC."
      action={
        <Button look="primary" icon="plus" busy={create.isPending} disabled={!pc} onClick={startChat}>
          New chat
        </Button>
      }
    >
      <ErrorNotice error={error} retry={() => void refetch()} />
      {pc && <PcBanner hostId={pc.id} name={pc.name} live={live} />}
      {isPending ? (
        <Loading rows={4} />
      ) : mine?.length === 0 ? (
        <Empty
          title="Ask your first question"
          action={
            <Button look="primary" icon="plus" busy={create.isPending} onClick={startChat}>
              New chat
            </Button>
          }
        >
          Try "Explain recursion with one small example" or "Write a short study plan for my databases exam".
        </Empty>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[13rem_1fr] xl:grid-cols-[13rem_1fr_16rem]">
          <ConversationList conversations={mine ?? []} selectedId={selected?.id} />
          {selected && pc && (
            <>
              <ChatThread key={selected.id} hostId={pc.id} live={live} conversation={selected} persona={personaOf(selected, personas)} />
              <ChatSettings key={`settings-${selected.id}`} hostId={pc.id} live={live} conversation={selected} personas={personas ?? []} />
            </>
          )}
        </div>
      )}
    </Page>
  );
}

const personaOf = (conversation: Conversation, personas: Persona[] | undefined) => personas?.find((p) => p.id === conversation.personaId) ?? null;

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
      {name} is in streaming mode, so the AI model is unloaded. Switching back ends an open session.
    </Notice>
  );
}

function ConversationList({ conversations, selectedId }: { conversations: Conversation[]; selectedId?: string }) {
  return (
    <nav aria-label="Conversations" className="max-lg:max-h-40 max-lg:overflow-y-auto">
      <ul className="space-y-1">
        {conversations.map((c) => (
          <li key={c.id}>
            <Link
              to={`/chat/${c.id}`}
              aria-current={c.id === selectedId ? 'page' : undefined}
              className={cx('block rounded-lg px-3 py-2 transition-colors', c.id === selectedId ? 'bg-field' : 'hover:bg-panel')}
            >
              <span className="block truncate font-medium">{c.title}</span>
              <span className="text-sm text-muted">{formatAgo(c.updatedAt)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
