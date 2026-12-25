import type { AgentTool } from '@ownstream/shared';
import { useState } from 'react';
import { useResource } from '@/api/hooks';
import type { AgentTask } from '@/api/types';
import { Button, TextArea, TextField } from '@/ui/controls';
import { ErrorNotice } from '@/ui/feedback';
import { Panel } from '@/ui/layout';
import { TOOLS } from './text';

interface TaskInput {
  hostDeviceId: string;
  title: string;
  instruction: string;
  workspaceFolder: string;
  allowedTools: AgentTool[];
}

const BLANK = { title: '', instruction: '', workspaceFolder: '', allowedTools: ['list_files', 'read_file'] as AgentTool[] };

export function NewTaskForm({ hostId, onCreated }: { hostId: string; onCreated(task: AgentTask): void }) {
  const { create } = useResource<AgentTask, TaskInput>('agent-tasks');
  const [values, setValues] = useState(BLANK);
  const set = (change: Partial<typeof BLANK>) => setValues({ ...values, ...change });

  const useExample = () =>
    set({
      title: 'Summarise my notes',
      instruction: 'Read every text file in the folder. Then write a file called summary.md with the three most important points of each file.',
      allowedTools: ['list_files', 'read_file', 'write_note'],
    });

  return (
    <Panel
      title="New task"
      action={
        <Button small look="quiet" onClick={useExample}>
          Fill in an example
        </Button>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate({ hostDeviceId: hostId, ...values }, {
            onSuccess: (task) => {
              setValues({ ...BLANK, workspaceFolder: values.workspaceFolder });
              onCreated(task);
            },
          });
        }}
      >
        <TextField label="Title" required maxLength={100} value={values.title} onChange={(event) => set({ title: event.target.value })} />
        <TextArea label="What should it do?" rows={2} required maxLength={2000} value={values.instruction} onChange={(event) => set({ instruction: event.target.value })} />
        <TextField
          label="Folder on your PC"
          required
          maxLength={240}
          value={values.workspaceFolder}
          onChange={(event) => set({ workspaceFolder: event.target.value })}
          placeholder="D:\Notes"
          hint="Full path. The agent stays inside this folder."
        />
        <fieldset>
          <legend className="mb-2 text-sm font-medium">What may it use?</legend>
          <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
            {TOOLS.map(({ tool, name, about }) => (
              <label key={tool} className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={values.allowedTools.includes(tool)}
                  onChange={(event) => set({ allowedTools: event.target.checked ? [...values.allowedTools, tool] : values.allowedTools.filter((t) => t !== tool) })}
                  className="mt-1 size-4 accent-acc"
                />
                <span>
                  {name}
                  <span className="block text-xs leading-snug text-muted">{about}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-xs leading-snug text-muted">Task details are saved on Ownstream. File contents and logs stay on your PC.</p>
        <ErrorNotice error={create.error} />
        <Button type="submit" look="primary" busy={create.isPending} disabled={values.allowedTools.length === 0} className="w-full">
          Start task
        </Button>
      </form>
    </Panel>
  );
}
