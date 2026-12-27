import { MAX_QUESTION_LENGTH } from '@ownstream/shared';
import { FormEvent, isValidElement, KeyboardEvent, memo, ReactNode, useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Conversation, Persona } from '@/api/types';
import { cx, formatTime } from '@/lib/format';
import { preferences } from '@/lib/preferences';
import { useStore } from '@/lib/store';
import type { LiveHost } from '@/realtime/realtime-client';
import { useRealtime } from '@/realtime/RealtimeProvider';
import { Button } from '@/ui/controls';
import { Loading, Notice, toastError } from '@/ui/feedback';
import { Icon } from '@/ui/Icon';
import { AnswerActions, CopyButton } from './AnswerActions';
import { ChatMessage, chatFor } from './conversation-chat';
import { codeFileName } from './files/content';
import { save } from './files/save';
import { askWith } from './new-chat';

interface Props {
  hostId: string;
  live: LiveHost | null;
  conversation: Conversation;
  persona: Persona | null;
}

export function ChatThread({ hostId, live, conversation, persona }: Props) {
  const chat = chatFor(useRealtime(), hostId, conversation.id);
  const view = useStore(chat.view);
  const { enterSends } = useStore(preferences);
  const [draft, setDraft] = useState('');
  const ready = live?.mode === 'ai';

  useEffect(() => {
    if (ready) void chat.loadHistory();
  }, [ready, chat]);

  const ask = (text: string) =>
    void chat.ask({ text, ...askWith(conversation, persona, text) });

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || !ready || view.reply) return;
    setDraft('');
    ask(text);
  };

  const lastQuestion = view.messages.findLast((m) => m.role === 'user');

  return (
    <section aria-label={conversation.title} className="flex min-h-0 flex-col rounded-[13px] bg-[#05070c70] shadow-[inset_0_2px_8px_#0007] max-lg:h-[calc(100dvh-9rem)] max-lg:min-h-[26rem]">
      <p className="flex items-center gap-2 px-5 pt-4 text-sm text-muted sm:px-6">
        <Icon name="lock" size={15} className="shrink-0 text-acc" />
        Only this browser and your PC can read this.
      </p>
      <Messages title={conversation.title} messages={view.messages} reply={view.reply?.text ?? null} loading={view.history === 'loading'} />
      <div className="space-y-3 p-3 sm:p-4">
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
        <form onSubmit={submit} className="ask bg-white/6 shadow-[inset_0_1px_#ffffff24,inset_0_0_0_1px_#ffffff14]">
          <label htmlFor="question" className="sr-only">
            Your question
          </label>
          <textarea
            id="question"
            rows={Math.min(6, Math.max(1, draft.split('\n').length))}
            value={draft}
            maxLength={MAX_QUESTION_LENGTH}
            placeholder={ready ? 'Ask your PC' : 'Chat needs your PC online and in AI mode'}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event: KeyboardEvent) => {
              // Enter also confirms a word in some keyboards, so that one does not send.
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              if (event.ctrlKey || event.metaKey || (enterSends && !event.shiftKey)) submit(event as unknown as FormEvent);
            }}
            className="resize-none"
          />
          {view.reply ? (
            <Button icon="stop" onClick={() => chat.stop().catch(toastError)}>
              Stop
            </Button>
          ) : (
            <Button type="submit" look="primary" disabled={!ready || !draft.trim()}>
              Ask
            </Button>
          )}
        </form>
      </div>
    </section>
  );
}

function Messages({ title, messages, reply, loading }: { title: string; messages: ChatMessage[]; reply: string | null; loading: boolean }) {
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
      className="scroll-box min-h-0 flex-1 space-y-5 p-5 sm:px-6"
    >
      {loading && <Loading label="Reading saved messages from your PC" />}
      {!loading && messages.length === 0 && reply === null && <p className="text-muted">No messages yet. Write your first question below.</p>}
      {messages.map((message, i) => (
        <Message key={message.id} message={message} question={message.role === 'assistant' && messages[i - 1]?.role === 'user' ? messages[i - 1].text : null} title={title} />
      ))}
      {reply !== null && (
        <div className="max-w-[75ch]">
          {reply ? <Answer text={reply} /> : <p className="text-muted">The model is thinking. The first answer after a switch can take longer.</p>}
          <span aria-hidden="true" className="caret mt-1 inline-block h-4 w-2 rounded-sm bg-acc" />
        </div>
      )}
    </div>
  );
}

const Message = memo(function Message({ message, question, title }: { message: ChatMessage; question: string | null; title: string }) {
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
        <div className="max-w-[min(65ch,85%)] my-question px-4.5 py-2.5 wrap-anywhere whitespace-pre-wrap">{message.text}</div>
      ) : (
        <>
          <Answer text={message.text} />
          <AnswerActions answer={message.text} question={question} title={title} />
        </>
      )}
      <div className={cx('mt-1 flex items-center gap-1 text-sm text-muted', mine && '-mr-2')}>
        {details.join(', ')}
        {mine && <CopyButton label="Copy question" copy={() => navigator.clipboard.writeText(message.text)} />}
      </div>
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
          pre: CodeBlock,
          img: ({ alt }) => <em>{alt ? `[picture: ${alt}]` : '[picture]'}</em>,
        }}
      >
        {text}
      </Markdown>
    </div>
  );
});

/** Program code with its own buttons, so nobody has to select it by hand. */
function CodeBlock({ children }: { children?: ReactNode }) {
  const code = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children.props : null;
  const text = String(code?.children ?? '').replace(/\n$/, '');
  const lang = /language-(\S+)/.exec(code?.className ?? '')?.[1] ?? '';
  return (
    <div className="overflow-hidden rounded-xl bg-black/45">
      <div className="flex items-center gap-1 border-b border-line py-0.5 pr-1 pl-4 text-sm text-muted">
        <span className="min-w-0 flex-1 truncate">{lang || 'text'}</span>
        <CopyButton label="Copy code" copy={() => navigator.clipboard.writeText(text)} />
        <Button small look="quiet" icon="download" aria-label="Download code" onClick={() => save(new File([text], codeFileName(lang), { type: 'text/plain;charset=utf-8' }))}>
          Download
        </Button>
      </div>
      <pre>{children}</pre>
    </div>
  );
}
