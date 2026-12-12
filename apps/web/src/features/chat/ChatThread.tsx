import { MAX_QUESTION_LENGTH } from '@ownstream/shared';
import { FormEvent, KeyboardEvent, memo, useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Conversation, Persona } from '@/api/types';
import { cx, formatTime } from '@/lib/format';
import { useStore } from '@/lib/store';
import type { LiveHost } from '@/realtime/realtime-client';
import { useRealtime } from '@/realtime/RealtimeProvider';
import { Button } from '@/ui/controls';
import { Loading, Notice, toastError } from '@/ui/feedback';
import { Icon } from '@/ui/Icon';
import { ChatMessage, chatFor } from './conversation-chat';

const DEFAULT_CREATIVITY = 0.7;

interface Props {
  hostId: string;
  live: LiveHost | null;
  conversation: Conversation;
  persona: Persona | null;
}

export function ChatThread({ hostId, live, conversation, persona }: Props) {
  const chat = chatFor(useRealtime(), hostId, conversation.id);
  const view = useStore(chat.view);
  const [draft, setDraft] = useState('');
  const ready = live?.mode === 'ai';

  useEffect(() => {
    if (ready) void chat.loadHistory();
  }, [ready, chat]);

  const ask = (text: string) =>
    void chat.ask({
      text,
      model: conversation.model,
      persona: persona && { name: persona.name, systemPrompt: persona.systemPrompt },
      creativity: persona?.creativity ?? DEFAULT_CREATIVITY,
    });

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || !ready || view.reply) return;
    setDraft('');
    ask(text);
  };

  const lastQuestion = view.messages.findLast((m) => m.role === 'user');

  return (
    <section aria-label={conversation.title} className="flex h-[calc(100dvh-17rem)] min-h-[28rem] flex-col rounded-2xl border border-line bg-panel">
      <Messages messages={view.messages} reply={view.reply?.text ?? null} loading={view.history === 'loading'} />
      <div className="space-y-3 border-t border-line p-4">
        {view.history === 'failed' && (
          <Notice
            action={
              <Button small onClick={() => void chat.loadHistory()}>
                Try again
              </Button>
            }
          >
            The saved messages could not be read. {view.historyError}
          </Notice>
        )}
        {view.problem && (
          <Notice
            tone="bad"
            action={
              ready &&
              lastQuestion && (
                <Button small onClick={() => ask(lastQuestion.text)}>
                  Ask again
                </Button>
              )
            }
          >
            {view.problem}
          </Notice>
        )}
        <form onSubmit={submit} className="flex items-end gap-2">
          <label htmlFor="question" className="sr-only">
            Your question
          </label>
          <textarea
            id="question"
            rows={Math.min(6, Math.max(1, draft.split('\n').length))}
            value={draft}
            maxLength={MAX_QUESTION_LENGTH}
            placeholder={ready ? 'Ask anything' : 'Chat needs your PC online and in AI mode'}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event: KeyboardEvent) => {
              // Enter sends, Shift and Enter starts a new line. Enter also confirms a word in some keyboards, so skip that.
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event as unknown as FormEvent);
            }}
            className="min-h-11 flex-1 resize-none rounded-lg border border-line bg-field px-3 py-2.5 placeholder:text-muted/80 focus:border-teal focus:outline-none"
          />
          {view.reply ? (
            <Button icon="stop" onClick={() => chat.stop().catch(toastError)} className="min-h-11">
              Stop
            </Button>
          ) : (
            <Button type="submit" look="primary" icon="send" disabled={!ready || !draft.trim()} className="min-h-11">
              Ask
            </Button>
          )}
        </form>
        <p className="flex items-center gap-1.5 text-sm text-muted">
          <Icon name="lock" size={15} className="text-teal" />
          The Ownstream server passes messages on but cannot read them.
        </p>
      </div>
    </section>
  );
}

function Messages({ messages, reply, loading }: { messages: ChatMessage[]; reply: string | null; loading: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  // Follow the reply while it is being written, unless the user scrolled up to read something.
  useEffect(() => {
    if (box.current && atBottom.current) box.current.scrollTop = box.current.scrollHeight;
  }, [messages, reply]);

  return (
    <div
      ref={box}
      tabIndex={0}
      role="log"
      aria-label="Messages"
      aria-busy={reply !== null}
      onScroll={({ currentTarget: el }) => {
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
      }}
      className="flex-1 space-y-5 overflow-y-auto p-5"
    >
      {loading && <Loading label="Reading saved messages from your PC" />}
      {!loading && messages.length === 0 && reply === null && <p className="text-muted">No messages yet. Write your first question below.</p>}
      {messages.map((message) => (
        <Message key={message.id} message={message} />
      ))}
      {reply !== null && (
        <div className="max-w-[75ch]">
          {reply ? <Answer text={reply} /> : <p className="text-muted">The model is thinking. The first answer after a switch can take longer.</p>}
          <span aria-hidden="true" className="caret mt-1 inline-block h-4 w-2 rounded-sm bg-teal" />
        </div>
      )}
    </div>
  );
}

const Message = memo(function Message({ message }: { message: ChatMessage }) {
  const mine = message.role === 'user';
  const details = [
    formatTime(message.at),
    message.model,
    message.tokensPerSecond ? `${Math.round(message.tokensPerSecond)} tokens per second` : null,
    message.stopped ? 'stopped early' : null,
  ].filter(Boolean);
  return (
    <article className={cx('flex flex-col', mine && 'items-end')}>
      <h3 className="sr-only">{mine ? 'You' : 'AI'}</h3>
      {mine ? (
        <div className="max-w-[min(65ch,85%)] rounded-2xl rounded-br-md bg-teal/15 px-4 py-2.5 wrap-anywhere whitespace-pre-wrap">{message.text}</div>
      ) : (
        <Answer text={message.text} />
      )}
      <div className="mt-1 text-sm text-muted">{details.join(', ')}</div>
    </article>
  );
});

/**
 * Markdown from the model. Raw HTML is not run, and pictures are not loaded: a picture address could carry
 * words from the chat to another website.
 */
const Answer = memo(function Answer({ text }: { text: string }) {
  return (
    <div className="reply max-w-[75ch] wrap-anywhere">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer noopener">
              {children}
            </a>
          ),
          img: ({ alt }) => <em>{alt ? `[picture: ${alt}]` : '[picture]'}</em>,
        }}
      >
        {text}
      </Markdown>
    </div>
  );
});
