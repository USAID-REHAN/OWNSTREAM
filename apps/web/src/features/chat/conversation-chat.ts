import type { StoredChatMessage } from '@ownstream/shared';
import { errorText } from '@/lib/format';
import { Store } from '@/lib/store';
import type { AskInput, HostClient, Reply } from '@/realtime/host-client';
import type { Realtime } from '@/realtime/RealtimeProvider';

export interface ChatMessage extends StoredChatMessage {
  stopped?: boolean;
  tokensPerSecond?: number | null;
}

export interface ChatView {
  history: 'unknown' | 'loading' | 'ready' | 'failed';
  historyError: string | null;
  messages: ChatMessage[];
  /** The reply that is being written right now. */
  reply: { text: string } | null;
  /** Why the last question got no full answer. */
  problem: string | null;
}

const EMPTY: ChatView = { history: 'unknown', historyError: null, messages: [], reply: null, problem: null };

/**
 * The messages of one conversation, in this tab's memory only. They come from the PC through the encrypted
 * link. It lives outside the page component, so a reply keeps arriving while the user looks at another page.
 */
export class ConversationChat {
  readonly view = new Store<ChatView>(EMPTY);
  private running: Reply | null = null;

  constructor(
    private readonly host: HostClient,
    private readonly conversationId: string,
  ) {}

  async loadHistory(): Promise<void> {
    const { history, reply } = this.view.get();
    if (history === 'loading' || history === 'ready' || reply) return;
    this.patch({ history: 'loading', historyError: null });
    try {
      const messages = await this.host.history(this.conversationId);
      this.patch({ history: 'ready', messages });
    } catch (error) {
      this.patch({ history: 'failed', historyError: errorText(error) });
    }
  }

  async ask(input: Omit<AskInput, 'conversationId'>): Promise<void> {
    if (this.running) return;
    const question: ChatMessage = { id: crypto.randomUUID(), role: 'user', text: input.text, at: new Date().toISOString() };
    this.patch({ messages: [...this.view.get().messages, question], reply: { text: '' }, problem: null });

    const reply = this.host.ask({ ...input, conversationId: this.conversationId }, (text) =>
      this.view.set((view) => ({ ...view, reply: { text: (view.reply?.text ?? '') + text } })),
    );
    this.running = reply;
    try {
      const done = await reply.done;
      this.finish({ ...done.message, role: 'assistant', stopped: done.stopped, tokensPerSecond: done.tokensPerSecond });
      // A lost piece is rare, but the PC always has the full text, so read it again from there.
      if (!done.complete) {
        this.patch({ history: 'unknown' });
        void this.loadHistory();
      }
    } catch (error) {
      this.finish(null);
      this.patch({ problem: errorText(error) });
    } finally {
      this.running = null;
    }
  }

  async stop(): Promise<void> {
    await this.running?.stop();
  }

  private finish(message: Omit<ChatMessage, 'text'> | null): void {
    this.view.set((view) => {
      const text = view.reply?.text ?? '';
      const messages = text
        ? [...view.messages, message ? { ...message, text } : { id: crypto.randomUUID(), role: 'assistant' as const, at: new Date().toISOString(), text, stopped: true }]
        : view.messages;
      return { ...view, messages, reply: null };
    });
  }

  private patch(change: Partial<ChatView>): void {
    this.view.set((view) => ({ ...view, ...change }));
  }
}

const chats = new WeakMap<Realtime, Map<string, ConversationChat>>();

/** The same object every time for one conversation, until the user signs out or closes the tab. */
export function chatFor(realtime: Realtime, hostId: string, conversationId: string): ConversationChat {
  let mine = chats.get(realtime);
  if (!mine) chats.set(realtime, (mine = new Map()));
  let chat = mine.get(conversationId);
  if (!chat) mine.set(conversationId, (chat = new ConversationChat(realtime.host(hostId), conversationId)));
  return chat;
}
