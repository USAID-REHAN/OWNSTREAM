import { AgentApprovalPayload, AgentFinishedPayload, RealtimeEvent } from '@ownstream/shared';
import { useNavigate } from 'react-router';
import appIcon from '../../../host/assets/icon.png';
import { useAgentTasks } from '@/api/hooks';
import { preferences } from '@/lib/preferences';
import { useRealtimeEvent } from './RealtimeProvider';

/** Asks the browser for permission. False when it was refused or the browser has no notifications. */
export async function allowNotifications(): Promise<boolean> {
  return 'Notification' in window && (await Notification.requestPermission()) === 'granted';
}

/** A message of the browser when an agent task needs the user or has finished while this tab is in the background. */
export function useAgentNotifications(): void {
  const navigate = useNavigate();
  const { data: tasks } = useAgentTasks();
  const show = (taskId: string, title: string) => {
    if (!preferences.get().notifyAgent || !document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
    // The tag replaces an older message about the same task.
    const note = new Notification(title, { body: tasks?.find((task) => task.id === taskId)?.title, tag: taskId, icon: appIcon });
    note.onclick = () => {
      window.focus();
      void navigate(`/tasks/${taskId}`);
      note.close();
    };
  };
  useRealtimeEvent<AgentApprovalPayload>(RealtimeEvent.AgentApproval, ({ taskId }) => show(taskId, 'The agent needs your approval'));
  useRealtimeEvent<AgentFinishedPayload>(RealtimeEvent.AgentFinished, ({ taskId, status }) => show(taskId, status === 'done' ? 'An agent task is done' : 'An agent task failed'));
}
