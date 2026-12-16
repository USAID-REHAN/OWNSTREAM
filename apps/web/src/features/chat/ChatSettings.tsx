import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useResource } from '@/api/hooks';
import type { Conversation, Persona } from '@/api/types';
import { cx } from '@/lib/format';
import type { LiveHost } from '@/realtime/realtime-client';
import { useRealtime } from '@/realtime/RealtimeProvider';
import { Button, Select, TextField } from '@/ui/controls';
import { ConfirmDialog, Dialog, ErrorNotice, toast, toastError } from '@/ui/feedback';
import { PersonasDialog } from './PersonasDialog';

type Changes = { title?: string; model?: string; personaId?: string | null };

export function ChatSettings({ hostId, live, conversation, personas }: { hostId: string; live: LiveHost | null; conversation: Conversation; personas: Persona[] }) {
  const realtime = useRealtime();
  const navigate = useNavigate();
  const { update, remove } = useResource<Conversation, object, Changes>('conversations');
  const [dialog, setDialog] = useState<'rename' | 'delete' | 'personas' | null>(null);
  const close = () => setDialog(null);
  // On a phone the conversation comes first.
  const [open, setOpen] = useState(false);

  const installed = useQuery({
    queryKey: ['models', hostId],
    queryFn: () => realtime.host(hostId).models(),
    enabled: live?.mode === 'ai',
    staleTime: 60_000,
    retry: false,
  });
  // The saved model stays in the list even when it is not installed, so the choice is never changed silently.
  const models = [...new Set([conversation.model, ...(installed.data ?? [])])];
  const missing = installed.data && !installed.data.includes(conversation.model);
  const save = (changes: Changes) => update.mutate({ id: conversation.id, ...changes }, { onError: toastError });

  return (
    <section aria-label="Chat settings" className="shrink-0 border-t border-line pt-3 max-lg:pt-1">
      <Button small look="quiet" aria-expanded={open} onClick={() => setOpen(!open)} className="lg:hidden">
        Chat settings
      </Button>
      <div className={cx('grid gap-3 max-lg:mt-2 max-lg:grid-cols-2', !open && 'max-lg:hidden')}>
        <Select
          label="Model"
          value={conversation.model}
          onChange={(event) => save({ model: event.target.value })}
          error={missing ? 'This model is not installed on the PC. Download it in Ownstream Host, or choose another one.' : undefined}
        >
          {models.map((model) => (
            <option key={model}>{model}</option>
          ))}
        </Select>
        <Select
          label="Persona"
          value={conversation.personaId ?? ''}
          onChange={(event) => save({ personaId: event.target.value || null })}
        >
          <option value="">No persona</option>
          {personas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </div>
      <div className={cx('mt-2 flex flex-wrap gap-x-1', !open && 'max-lg:hidden')}>
        <Button small look="quiet" onClick={() => setDialog('personas')}>
          Edit personas
        </Button>
        <Button small look="quiet" aria-label="Rename chat" onClick={() => setDialog('rename')}>
          Rename
        </Button>
        <Button small look="quiet" aria-label="Delete chat" onClick={() => setDialog('delete')}>
          Delete
        </Button>
      </div>

      {dialog === 'personas' && <PersonasDialog personas={personas} onClose={close} />}
      {dialog === 'rename' && (
        <RenameDialog
          title={conversation.title}
          busy={update.isPending}
          error={update.error}
          onClose={close}
          onSave={(title) => update.mutate({ id: conversation.id, title }, { onSuccess: close })}
        />
      )}
      {dialog === 'delete' && (
        <ConfirmDialog
          title="Delete this chat?"
          confirm="Delete chat"
          busy={remove.isPending}
          error={remove.error}
          onClose={close}
          onConfirm={() =>
            remove.mutate(conversation.id, {
              onSuccess: () => {
                toast('Chat deleted');
                void navigate('/chat', { replace: true });
              },
            })
          }
        >
          "{conversation.title}" and its messages are removed from your PC too. If the PC is offline, it removes them the next time it connects.
        </ConfirmDialog>
      )}
    </section>
  );
}

function RenameDialog({ title, busy, error, onSave, onClose }: { title: string; busy: boolean; error: unknown; onSave(title: string): void; onClose(): void }) {
  const [value, setValue] = useState(title);
  return (
    <Dialog title="Rename chat" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(value.trim());
        }}
      >
        <TextField
          label="Name"
          value={value}
          maxLength={100}
          required
          autoFocus
          onChange={(event) => setValue(event.target.value)}
          hint="The name is saved on the Ownstream server, unlike the messages. Keep private details out of it."
        />
        <ErrorNotice error={error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="primary" busy={busy} disabled={!value.trim()}>
            Save name
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
