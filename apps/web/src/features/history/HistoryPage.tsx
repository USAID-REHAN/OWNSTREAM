import { useState } from 'react';
import { useAuditLog } from '@/api/hooks';
import { formatDateTime } from '@/lib/format';
import { Button, Select } from '@/ui/controls';
import { Empty, ErrorNotice, Loading, Pill } from '@/ui/feedback';
import { Page, Panel } from '@/ui/layout';
import { Group, GROUPS, meaningOf } from './text';

export function HistoryPage() {
  const { data, error, isPending, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useAuditLog();
  const [group, setGroup] = useState<Group | ''>('');
  const all = data?.pages.flat().map((entry) => ({ ...entry, ...meaningOf(entry.action) }));
  const entries = all?.filter((entry) => !group || entry.group === group);

  return (
    <Page title="Account history" about="What happened in your account: pairing, game sessions, rule changes and steps that were refused. Nobody can change this list.">
      <Panel>
        <ErrorNotice error={error} retry={() => void refetch()} />
        {isPending && <Loading />}
        {all?.length === 0 && <Empty title="Nothing has happened yet">Pair a PC or play a game, and it will be listed here.</Empty>}
        {entries && all && all.length > 0 && (
          <div className="space-y-4">
            <Select label="Show" className="max-w-xs" value={group} onChange={(event) => setGroup(event.target.value as Group | '')}>
              <option value="">Everything</option>
              {Object.entries(GROUPS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
            {entries.length === 0 && <p className="text-muted">Nothing of this kind in the entries loaded so far.</p>}
            <ul aria-label="Account history" className="divide-y divide-line">
              {entries.map(({ id, text, tone, ip, createdAt }) => (
                <li key={id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
                  <p className="flex min-w-0 items-center gap-2.5 font-medium">
                    {text}
                    {tone && <Pill tone={tone}>Refused</Pill>}
                  </p>
                  <p className="text-sm text-muted tabular-nums">
                    {ip && `From ${ip}, `}
                    {formatDateTime(createdAt)}
                  </p>
                </li>
              ))}
            </ul>
            {hasNextPage && (
              <Button busy={isFetchingNextPage} onClick={() => void fetchNextPage()}>
                Show older entries
              </Button>
            )}
          </div>
        )}
      </Panel>
    </Page>
  );
}
