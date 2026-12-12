import { Page } from '@/ui/layout';
import { ProfilesPanel } from './ProfilesPanel';
import { SessionHistory } from './SessionHistory';

export function StreamPage() {
  return (
    <Page title="Stream" about="Quality profiles for your games, and the history of your sessions.">
      <ProfilesPanel />
      <SessionHistory />
    </Page>
  );
}
