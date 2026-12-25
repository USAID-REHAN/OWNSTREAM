import type { AgentLogKind, AgentLogLine } from '@ownstream/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useResource } from '@/api/hooks';
import type { AgentTask } from '@/api/types';
import { cx, formatDateTime } from '@/lib/format';
import type { LiveHost } from '@/realtime/realtime-client';
import { Button } from '@/ui/controls';
import { ConfirmDialog, Loading, Notice, Pill, toast, toastError } from '@/ui/feedback';
import { Icon } from '@/ui/Icon';
import { Panel } from '@/ui/layout';
import { isTaskOpen, TASK_STATUS, TOOLS } from './text';
import { useTaskLog } from './use-task-log';

type Action = { action: 'approve' | 'reject' | 'cancel' };

export function TaskDetail({ task, live }: { task: AgentTask; live: LiveHost | null }) {
  const navigate = useNavigate();
  const { update, remove } = useResource<AgentTask, object, Action>('agent-tasks');
  const [deleting, setDeleting] = useState(false);
  const log = useTaskLog(task.hostDeviceId, task.id, live?.mode === 'ai');
  const open = isTaskOpen(task.status);
  const waiting = task.status === 'waiting_approval';
  const request = waiting ? log.lines.findLast((line) => line.kind === 'approval') : undefined;

  const act = (action: Action['action'], message: string) =>
    update.mutate({ id: task.id, action }, { onSuccess: () => toast(message), onError: toastError });
  const acting = update.isPending ? update.variables.action : null;

  return (
    <Panel
      title={task.title}
      action={
        <div className="flex items-center gap-2">
          <Pill tone={TASK_STATUS[task.status].tone}>{TASK_STATUS[task.status].label}</Pill>
          {open ? (
            <Button small look="danger" busy={acting === 'cancel'} onClick={() => act('cancel', 'Task cancelled')}>
              Cancel task
            </Button>
          ) : (
            <Button small look="quiet" onClick={() => setDeleting(true)}>
              Delete
            </Button>
          )}
        </div>
      }
    >
      <div className="max-h-[calc(100dvh-17rem)] space-y-4 overflow-y-auto pr-1 max-lg:max-h-none max-lg:overflow-visible">
        <div>
          <p className="max-w-[75ch] whitespace-pre-wrap">{task.instruction}</p>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted">
            <div>
              <dt className="inline">Folder: </dt>
              <dd className="inline font-mono text-text">{task.workspaceFolder}</dd>
            </div>
            <div>
              <dt className="inline">May use: </dt>
              <dd className="inline text-text">{TOOLS.filter((t) => task.allowedTools.includes(t.tool)).map((t) => t.name.toLowerCase()).join(', ')}</dd>
            </div>
            <div>
              <dt className="inline">Created: </dt>
              <dd className="inline text-text">{formatDateTime(task.createdAt)}</dd>
            </div>
          </dl>
        </div>

        {waiting && (
          <div role="status" className="space-y-3 rounded-xl border border-warn/50 bg-warn/10 p-4">
            <h3 className="flex items-center gap-2 text-base text-warn">
              <Icon name="warning" /> {request?.text ?? 'The agent wants to do something that needs your approval'}
            </h3>
            {request?.detail ? (
              <pre className="max-h-72 overflow-auto rounded-xl bg-black/45 p-3 font-mono text-sm whitespace-pre-wrap">{request.detail}</pre>
            ) : (
              <p className="text-sm">The details are only on the PC. Approve here once they have loaded, or answer in Ownstream Host on the PC.</p>
            )}
            <div className="flex gap-2">
              {/* Nobody should approve something they cannot see. */}
              <Button look="primary" icon="check" disabled={!request || update.isPending} busy={acting === 'approve'} onClick={() => act('approve', 'Approved')}>
                Approve
              </Button>
              <Button disabled={update.isPending} busy={acting === 'reject'} onClick={() => act('reject', 'Rejected')}>
                Reject
              </Button>
            </div>
          </div>
        )}

        {task.resultSummary && <Notice tone={task.status === 'failed' ? 'bad' : 'acc'}>{task.resultSummary}</Notice>}

        <div>
          <h3 className="mb-2 flex items-center gap-2 text-base">
            Log <Icon name="lock" size={15} className="text-acc" />
            <span className="sr-only">, encrypted between your PC and this browser</span>
          </h3>
          <TaskLog {...log} queued={task.status === 'queued'} online={live !== null} />
        </div>
      </div>
      {deleting && (
        <ConfirmDialog
          title="Delete this task?"
          confirm="Delete task"
          busy={remove.isPending}
          error={remove.error}
          onClose={() => setDeleting(false)}
          onConfirm={() =>
            remove.mutate(task.id, {
              onSuccess: () => {
                toast('Task deleted');
                void navigate('/tasks', { replace: true });
              },
            })
          }
        >
          "{task.title}" is removed from your list. Files that the agent wrote stay on your PC.
        </ConfirmDialog>
      )}
    </Panel>
  );
}

const LINE_COLOUR: Record<AgentLogKind, string> = {
  info: 'text-muted',
  tool: 'text-text',
  approval: 'text-warn',
  result: 'text-good',
  error: 'text-bad',
};
const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function TaskLog({ lines, status, error, retry, queued, online }: ReturnType<typeof useTaskLog> & { queued: boolean; online: boolean }) {
  return (
    <div className="space-y-3">
      {status === 'waiting' && (
        <p className="text-muted">The log is saved only on your PC. {online ? 'Switch the PC to AI mode to read it.' : 'It can be read when the PC is online.'}</p>
      )}
      {status === 'failed' && (
        <Notice
          action={
            <Button small onClick={retry}>
              Try again
            </Button>
          }
        >
          The log could not be read. {error}
        </Notice>
      )}
      {status === 'loading' && lines.length === 0 && <Loading rows={2} label="Reading the log from your PC" />}
      {status === 'ready' && lines.length === 0 && <p className="text-muted">{queued ? 'The task has not started yet.' : 'There is no log for this task on the PC.'}</p>}
      {lines.length > 0 && (
        <ol aria-live="polite" className="max-h-64 space-y-2 overflow-y-auto rounded-xl bg-black/15 p-3">
          {lines.map((line) => (
            <LogLine key={line.seq} line={line} />
          ))}
        </ol>
      )}
    </div>
  );
}

function LogLine({ line }: { line: AgentLogLine }) {
  return (
    <li className="grid grid-cols-[4.75rem_1fr] gap-2">
      <time dateTime={line.at} className="pt-0.5 text-sm text-muted tabular-nums">
        {TIME.format(new Date(line.at))}
      </time>
      <div className={cx('min-w-0 wrap-anywhere whitespace-pre-wrap', LINE_COLOUR[line.kind])}>
        {line.text}
        {line.detail && (
          <details className="mt-1 text-text">
            <summary className="text-sm text-muted">Show details</summary>
            <pre className="mt-1 max-h-72 overflow-auto rounded-xl bg-black/45 p-3 font-mono text-sm whitespace-pre-wrap">{line.detail}</pre>
          </details>
        )}
      </div>
    </li>
  );
}
