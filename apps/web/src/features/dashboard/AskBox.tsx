import { MAX_QUESTION_LENGTH } from '@ownstream/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { usePersonas } from '@/api/hooks';
import { useRealtime } from '@/realtime/RealtimeProvider';
import { Button } from '@/ui/controls';
import { toastError } from '@/ui/feedback';
import { chatFor } from '../chat/conversation-chat';
import { askWith, useNewChat } from '../chat/new-chat';

/** A question on the first page opens a new chat, where the answer is already being written. */
export function AskBox({ hostId }: { hostId: string }) {
  const navigate = useNavigate();
  const realtime = useRealtime();
  const { data: personas } = usePersonas();
  const { start, busy } = useNewChat();
  const [text, setText] = useState('');
  const question = text.trim();

  const ask = () =>
    start(hostId, {
      onSuccess: (conversation) => {
        const persona = personas?.find((one) => one.id === conversation.personaId);
        void chatFor(realtime, hostId, conversation.id).ask({ text: question, ...askWith(conversation, persona, question) });
        void navigate(`/chat/${conversation.id}`);
      },
      onError: toastError,
    });

  return (
    <form
      className="pane ask w-full max-w-[36rem]"
      onSubmit={(event) => {
        event.preventDefault();
        if (question && !busy) ask();
      }}
    >
      <input aria-label="Your question" value={text} maxLength={MAX_QUESTION_LENGTH} autoComplete="off" onChange={(event) => setText(event.target.value)} placeholder="Explain recursion with one small example" />
      <Button type="submit" look="primary" busy={busy} disabled={!question}>
        Ask
      </Button>
    </form>
  );
}
