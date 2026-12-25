import { ALERT_EVENTS, AlertEvent } from '@ownstream/shared';
import { useAlertRules, useResource } from '@/api/hooks';
import type { AlertRule } from '@/api/types';
import { Switch } from '@/ui/controls';
import { ErrorNotice, Loading, toastError } from '@/ui/feedback';
import { Panel } from '@/ui/layout';

const ALERTS: Record<AlertEvent, { label: string; hint: string }> = {
  host_offline: { label: 'PC goes offline', hint: 'It lost power or internet, or the app was closed' },
  host_online: { label: 'PC comes online', hint: 'Ownstream Host has connected' },
  new_device_session: { label: 'A session starts', hint: 'Somebody started a game with your account' },
  stream_ended: { label: 'A session ends', hint: 'With the game and how long it was open' },
  ai_task_finished: { label: 'An agent task finishes', hint: 'Done or failed' },
  ai_task_waiting_approval: { label: 'An agent task needs you', hint: 'It wants to write a file or run a script' },
};

export function AlertsPanel() {
  const { data: rules, error, isPending, refetch } = useAlertRules();
  const { create, update } = useResource<AlertRule, { event: AlertEvent; enabled: boolean }, { enabled: boolean }>('alert-rules');

  const toggle = (event: AlertEvent, enabled: boolean) => {
    const rule = rules?.find((r) => r.event === event);
    if (rule) update.mutate({ id: rule.id, enabled }, { onError: toastError });
    else create.mutate({ event, enabled }, { onError: toastError });
  };
  const saving = create.isPending || update.isPending;

  return (
    <Panel title="Telegram alerts">
      <ErrorNotice error={error} retry={() => void refetch()} />
      {isPending && <Loading rows={4} />}
      {rules && (
        <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
          {ALERT_EVENTS.map((event) => (
            <Switch key={event} {...ALERTS[event]} checked={rules.some((r) => r.event === event && r.enabled)} disabled={saving} onChange={(next) => toggle(event, next)} />
          ))}
        </div>
      )}
    </Panel>
  );
}
