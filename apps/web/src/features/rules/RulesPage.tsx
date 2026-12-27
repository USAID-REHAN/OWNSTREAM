import { Link } from 'react-router';
import { buttonClass } from '@/ui/controls';
import { Page } from '@/ui/layout';
import { AccessRulesPanel } from './AccessRulesPanel';
import { AlertsPanel } from './AlertsPanel';
import { TelegramPanel } from './TelegramPanel';

export function RulesPage() {
  return (
    <Page title="Rules" about="Choose which alerts you receive and when your PC may be used." action={<Link to="/history" className={buttonClass('secondary', true)}>Account history</Link>}>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(15rem,0.8fr)_minmax(22rem,1.25fr)_minmax(22rem,1.35fr)] lg:grid-cols-2">
        <TelegramPanel />
        <AlertsPanel />
        <AccessRulesPanel />
      </div>
    </Page>
  );
}
