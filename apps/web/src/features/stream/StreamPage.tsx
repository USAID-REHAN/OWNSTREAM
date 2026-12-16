import { Page } from '@/ui/layout';
import { ProfilesPanel } from './ProfilesPanel';
import { SessionHistory } from './SessionHistory';

export function StreamPage() {
  return (
    <Page title="Sessions" about="What you played, and the quality profiles for your games.">
      <ProfilesPanel />
      <SessionHistory />
    </Page>
  );
}
