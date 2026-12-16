import { DEFAULT_MODEL } from '@ownstream/shared';
import { usePersonas, useResource } from '@/api/hooks';
import type { Conversation, Persona } from '@/api/types';
import { preferences } from '@/lib/preferences';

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

/** What the PC needs besides the question itself. */
export const askWith = (conversation: Conversation, persona: Persona | null | undefined) => ({
  model: conversation.model,
  persona: persona ? { name: persona.name, systemPrompt: persona.systemPrompt } : null,
  creativity: persona?.creativity ?? DEFAULT_CREATIVITY,
});
