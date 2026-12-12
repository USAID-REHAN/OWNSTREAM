import type { AgentTool, TaskStatus } from '@ownstream/shared';

export const TASK_STATUS: Record<TaskStatus, { label: string; tone: 'good' | 'warn' | 'bad' | 'teal' | 'neutral' }> = {
  queued: { label: 'Queued', tone: 'neutral' },
  running: { label: 'Running', tone: 'teal' },
  waiting_approval: { label: 'Needs your approval', tone: 'warn' },
  done: { label: 'Done', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export const isTaskOpen = (status: TaskStatus): boolean => status === 'queued' || status === 'running' || status === 'waiting_approval';

export const TOOLS: { tool: AgentTool; name: string; about: string }[] = [
  { tool: 'list_files', name: 'List files', about: 'See the names of files in the folder' },
  { tool: 'read_file', name: 'Read files', about: 'Read text files in the folder' },
  { tool: 'write_note', name: 'Write notes', about: 'Asks you before it writes' },
  { tool: 'run_script', name: 'Run scripts', about: 'Only scripts you put on the PC. Asks you first' },
];
