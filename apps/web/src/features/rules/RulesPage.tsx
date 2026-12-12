import { Page } from '@/ui/layout';
import { AccessRulesPanel } from './AccessRulesPanel';
import { AlertsPanel } from './AlertsPanel';
import { TelegramPanel } from './TelegramPanel';

export function RulesPage() {
  return (
    <Page title="Alerts and rules" about="What you are told about, and when your PC may be used.">
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <TelegramPanel />
          <AlertsPanel />
        </div>
        <AccessRulesPanel />
      </div>
    </Page>
  );
}
