import { DEFAULT_MODEL } from '@ownstream/shared';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useMe, usePersonas, useStreamProfiles } from '@/api/hooks';
import { preferences, setPreferences } from '@/lib/preferences';
import { useStore } from '@/lib/store';
import { useCurrentPc } from '@/realtime/host-selection';
import { allowNotifications } from '@/realtime/notifications';
import { useRealtime } from '@/realtime/RealtimeProvider';
import { profileSummary } from '@/sessions/text';
import { buttonClass, Select, Switch } from '@/ui/controls';
import { toast } from '@/ui/feedback';
import { Panel } from '@/ui/layout';

export function ChatDefaults() {
  const { chatModel, chatPersonaId, enterSends } = useStore(preferences);
  const { data: personas } = usePersonas();
  const realtime = useRealtime();
  const { pc, live } = useCurrentPc();
  const installed = useQuery({
    queryKey: ['models', pc?.id],
    queryFn: () => realtime.host(pc!.id).models(),
    enabled: live?.mode === 'ai',
    staleTime: 60_000,
    retry: false,
  });
  // A model that was chosen on another PC stays in the list, so the choice never changes silently.
  const models = [...new Set([...(chatModel ? [chatModel] : []), ...(installed.data ?? [])])].filter((model) => model !== DEFAULT_MODEL);
  return (
    <Panel title="New chats">
      <div className="grid gap-5 sm:grid-cols-2">
        <Select
          label="Model"
          value={chatModel ?? ''}
          onChange={(event) => setPreferences({ chatModel: event.target.value || null })}
          hint={installed.data ? 'The models installed on your PC.' : 'The models of your PC are listed while it is in AI mode.'}
        >
          <option value="">{DEFAULT_MODEL}</option>
          {models.map((model) => (
            <option key={model}>{model}</option>
          ))}
        </Select>
        <Select label="Persona" value={personas?.some((p) => p.id === chatPersonaId) ? chatPersonaId! : ''} onChange={(event) => setPreferences({ chatPersonaId: event.target.value || null })} hint="Personas are made on the Chat page.">
          <option value="">No persona</option>
          {personas?.map((persona) => (
            <option key={persona.id} value={persona.id}>
              {persona.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="mt-5">
        <Switch
          label="Enter sends the question"
          hint={enterSends ? 'Shift and Enter starts a new line.' : 'Enter starts a new line. Ctrl and Enter sends.'}
          checked={enterSends}
          onChange={(next) => setPreferences({ enterSends: next })}
        />
      </div>
    </Panel>
  );
}

export function PlayDefaults() {
  const { streamProfileId, streamSound } = useStore(preferences);
  const { data: profiles } = useStreamProfiles();
  return (
    <Panel title="Playing">
      <div className="space-y-5">
        <Select
          label="Stream quality"
          className="max-w-sm"
          value={profiles?.some((p) => p.id === streamProfileId) ? streamProfileId! : ''}
          onChange={(event) => setPreferences({ streamProfileId: event.target.value || null })}
          hint="For games that have no quality of their own. Profiles are made on the Sessions page."
        >
          <option value="">Automatic</option>
          {profiles?.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name} ({profileSummary(profile)})
            </option>
          ))}
        </Select>
        <Switch label="Start with sound" hint="You can still turn the sound on and off in the player." checked={streamSound} onChange={(next) => setPreferences({ streamSound: next })} />
      </div>
    </Panel>
  );
}

export function NotificationSettings() {
  const { notifyAgent } = useStore(preferences);
  const { data: me } = useMe();
  const change = async (on: boolean) => {
    if (on && !(await allowNotifications())) return toast('This browser does not allow notifications from Ownstream. Allow them in its site settings first.', 'bad');
    setPreferences({ notifyAgent: on });
  };
  return (
    <Panel title="Notifications">
      <Switch label="Tell me in this browser" hint="When an agent task needs you or is finished, while Ownstream is open in another tab." checked={notifyAgent} onChange={(next) => void change(next)} />
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-medium">Telegram</p>
          <p className="text-sm text-muted">{me?.telegramLinked ? 'Linked. Choose what you are told on the Rules page.' : 'Alerts on your phone, also when no browser is open.'}</p>
        </div>
        <Link to="/rules" className={buttonClass('secondary', true)}>
          {me?.telegramLinked ? 'Change alerts' : 'Link Telegram'}
        </Link>
      </div>
    </Panel>
  );
}
