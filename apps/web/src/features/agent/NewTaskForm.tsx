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
        className="space-y-4"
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
        <TextArea label="What should it do?" required maxLength={2000} value={values.instruction} onChange={(event) => set({ instruction: event.target.value })} />
        <TextField
          label="Folder on your PC"
          required
          maxLength={240}
          value={values.workspaceFolder}
          onChange={(event) => set({ workspaceFolder: event.target.value })}
          placeholder="D:\Notes"
          hint="The full path. The agent cannot leave this folder."
        />
        <fieldset>
          <legend className="mb-2 text-sm font-medium">What may it use?</legend>
          <div className="space-y-2">
            {TOOLS.map(({ tool, name, about }) => (
              <label key={tool} className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={values.allowedTools.includes(tool)}
                  onChange={(event) => set({ allowedTools: event.target.checked ? [...values.allowedTools, tool] : values.allowedTools.filter((t) => t !== tool) })}
                  className="mt-1 size-4 accent-teal"
                />
                <span>
                  {name}
                  <span className="block text-sm text-muted">{about}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-sm text-muted">The title, the instructions and the folder are saved on the Ownstream server. File contents and the log are not.</p>
        <ErrorNotice error={create.error} />
        <Button type="submit" look="primary" busy={create.isPending} disabled={values.allowedTools.length === 0} className="w-full">
          Start task
        </Button>
      </form>
    </Panel>
  );
}
