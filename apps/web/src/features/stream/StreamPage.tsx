import { Page } from '@/ui/layout';
import { ProfilesPanel } from './ProfilesPanel';
import { SessionHistory } from './SessionHistory';

export function StreamPage() {
  return (
    <Page title="Sessions" about="Your recent play and stream quality settings.">
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(17rem,0.8fr)_minmax(0,1.8fr)]">
        <ProfilesPanel />
        <SessionHistory />
      </div>
    </Page>
  );
}
