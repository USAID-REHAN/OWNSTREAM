import { useState } from 'react';
import { useResource } from '@/api/hooks';
import type { Persona } from '@/api/types';
import { Button, TextArea, TextField } from '@/ui/controls';
import { Dialog, Empty, ErrorNotice, toast, toastError } from '@/ui/feedback';

type PersonaInput = Omit<Persona, 'id'>;
const BLANK: PersonaInput = { name: '', systemPrompt: '', creativity: 0.7 };

/** A persona is a saved instruction for the model plus how freely it may answer. */
export function PersonasDialog({ personas, onClose }: { personas: Persona[]; onClose(): void }) {
  const { create, update, remove } = useResource<Persona, PersonaInput>('personas', 'conversations');
  const [editing, setEditing] = useState<{ id: string | null; values: PersonaInput } | null>(null);
  const saving = editing?.id ? update : create;

  if (!editing) {
    return (
      <Dialog title="Personas" onClose={onClose} wide>
        <div className="space-y-3">
          {personas.length === 0 && <Empty title="No personas">Create one to give the AI a role, such as a study helper.</Empty>}
          {personas.map((persona) => (
            <div key={persona.id} className="flex items-start justify-between gap-4 rounded-lg border border-line p-3">
              <div className="min-w-0">
                <h3 className="text-base">{persona.name}</h3>
                <p className="line-clamp-2 text-sm text-muted">{persona.systemPrompt}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button small look="quiet" aria-label={`Edit ${persona.name}`} onClick={() => setEditing({ id: persona.id, values: { name: persona.name, systemPrompt: persona.systemPrompt, creativity: persona.creativity } })}>
                  Edit
                </Button>
                <Button small look="quiet" aria-label={`Delete ${persona.name}`} busy={remove.isPending && remove.variables === persona.id} onClick={() => remove.mutate(persona.id, { onSuccess: () => toast('Persona deleted'), onError: toastError })}>
                  Delete
                </Button>
              </div>
            </div>
          ))}
          <Button icon="plus" onClick={() => setEditing({ id: null, values: BLANK })}>
            New persona
          </Button>
        </div>
      </Dialog>
    );
  }

  const { values } = editing;
  const set = (change: Partial<PersonaInput>) => setEditing({ ...editing, values: { ...values, ...change } });
  const done = () => {
    toast('Persona saved');
    setEditing(null);
  };
  return (
    <Dialog title={editing.id ? 'Edit persona' : 'New persona'} onClose={onClose} wide>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (editing.id) update.mutate({ id: editing.id, ...values }, { onSuccess: done });
          else create.mutate(values, { onSuccess: done });
        }}
      >
        <TextField label="Name" required maxLength={40} value={values.name} onChange={(event) => set({ name: event.target.value })} />
        <TextArea label="Instructions for the AI" required maxLength={4000} rows={6} value={values.systemPrompt} onChange={(event) => set({ systemPrompt: event.target.value })} placeholder="You are a patient study helper. Explain step by step." />
        <div>
          <label htmlFor="creativity" className="mb-1.5 flex justify-between text-sm font-medium">
            Creativity <span className="tabular-nums">{values.creativity.toFixed(1)}</span>
          </label>
          <input id="creativity" type="range" min={0} max={1.5} step={0.1} value={values.creativity} onChange={(event) => set({ creativity: Number(event.target.value) })} className="w-full accent-teal" />
          <div className="flex justify-between text-sm text-muted">
            <span>Exact</span>
            <span>Free</span>
          </div>
        </div>
        <ErrorNotice error={saving.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={() => setEditing(null)}>Back</Button>
          <Button type="submit" look="primary" busy={saving.isPending}>
            Save persona
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
