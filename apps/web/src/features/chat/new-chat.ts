import { DEFAULT_MODEL } from '@ownstream/shared';
import { usePersonas, useResource } from '@/api/hooks';
import type { Conversation, Persona } from '@/api/types';
import { preferences } from '@/lib/preferences';
import { fileNote } from './files/wanted';

/** Used when no persona is chosen. */
const DEFAULT_CREATIVITY = 0.7;

const newChatTitle = () => `Chat on ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date())}`;

/** Starts a chat with the model and the persona from the settings of this browser. */
export function useNewChat() {
  const { data: personas } = usePersonas();
  const { create } = useResource<Conversation, { hostDeviceId: string; title: string; model: string; personaId?: string }>('conversations');
  const start = (hostDeviceId: string, options: { onSuccess(conversation: Conversation): void; onError(error: unknown): void }) => {
    const { chatModel, chatPersonaId } = preferences.get();
    // The persona may have been deleted since it was chosen.
    const personaId = personas?.find((persona) => persona.id === chatPersonaId)?.id;
    create.mutate({ hostDeviceId, title: newChatTitle(), model: chatModel ?? DEFAULT_MODEL, personaId }, options);
  };
  return { start, busy: create.isPending };
}

/** The PC does not accept longer instructions. */
const MAX_INSTRUCTIONS = 4_000;
/** The same as in Ownstream Host, which uses it when there are no instructions at all. */
const NO_PERSONA = { name: 'No persona', systemPrompt: 'You run on the PC of the person who is asking. Answer clearly, correctly and not longer than needed.' };

/** What the PC needs besides the question itself. A question for a file also needs to say how the file is made. */
export function askWith(conversation: Conversation, persona: Persona | null | undefined, question: string) {
  const note = fileNote(question);
  const { name, systemPrompt } = persona ?? NO_PERSONA;
  return {
    model: conversation.model,
    persona: note ? { name, systemPrompt: `${systemPrompt.slice(0, MAX_INSTRUCTIONS - note.length - 2)}\n\n${note}` } : persona ? { name, systemPrompt } : null,
    creativity: persona?.creativity ?? DEFAULT_CREATIVITY,
  };
}
