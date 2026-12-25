import { Link, useNavigate, useParams } from 'react-router';
import { useAgentTasks } from '@/api/hooks';
import { cx, formatAgo } from '@/lib/format';
import { useCurrentPc } from '@/realtime/host-selection';
import { buttonClass } from '@/ui/controls';
import { Empty, ErrorNotice, Loading, Notice, Pill } from '@/ui/feedback';
import { Page, Panel } from '@/ui/layout';
import { NewTaskForm } from './NewTaskForm';
import { TaskDetail } from './TaskDetail';
import { TASK_STATUS } from './text';

export function AgentPage() {
  const { taskId } = useParams();
  const navigate = useNavigate();
  const { pc, live } = useCurrentPc();
  const { data: tasks, error, isPending, refetch } = useAgentTasks();
  const mine = tasks?.filter((task) => task.hostDeviceId === pc?.id);
  const selected = mine?.find((task) => task.id === taskId) ?? mine?.[0];

  if (pc === null) {
    return (
      <Page title="Agent tasks" about="Small jobs that the AI does with files on your own PC.">
        <Empty
          title="Pair your PC first"
          action={
            <Link to="/devices" className={buttonClass('primary')}>
              Pair your PC
            </Link>
          }
        >
          Tasks run there, inside one folder that you choose.
        </Empty>
      </Page>
    );
  }

  return (
    <Page title="Agent tasks" about="The AI works inside one folder on your PC, step by step. It asks you before it writes a file or runs a script.">
      <ErrorNotice error={error} retry={() => void refetch()} />
      {pc && live?.mode !== 'ai' && (
        <Notice>{live ? `${pc.name} is in Play mode. New tasks wait until it is back in AI mode.` : `${pc.name} is offline. New tasks wait until it is back online.`}</Notice>
      )}
      <div className="grid min-h-0 items-start gap-4 lg:grid-cols-[minmax(19rem,0.78fr)_minmax(0,1.7fr)]">
        <div className="space-y-4">
          {pc && <NewTaskForm hostId={pc.id} onCreated={(task) => void navigate(`/tasks/${task.id}`)} />}
          <Panel title="Your tasks">
            {isPending && <Loading />}
            {mine?.length === 0 && <p className="text-muted">No tasks yet.</p>}
            <ul className="-mx-2 max-h-44 space-y-1 overflow-y-auto">
              {mine?.map((task) => (
                <li key={task.id}>
                  <Link
                    to={`/tasks/${task.id}`}
                    aria-current={task.id === selected?.id ? 'page' : undefined}
                    className={cx('flex items-center justify-between gap-3 rounded-lg px-3 py-2 transition-colors', task.id === selected?.id ? 'bg-field' : 'hover:bg-field/50')}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{task.title}</span>
                      <span className="text-sm text-muted">{formatAgo(task.createdAt)}</span>
                    </span>
                    <Pill tone={TASK_STATUS[task.status].tone}>{TASK_STATUS[task.status].label}</Pill>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
        {selected && pc ? (
          <TaskDetail key={selected.id} task={selected} live={live} />
        ) : (
          !isPending && <Empty title="The task log appears here">Create a task on the left. You will see every step while it runs.</Empty>
        )}
      </div>
    </Page>
  );
}
