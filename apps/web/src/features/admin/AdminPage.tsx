import { useState } from 'react';
import { useAccounts } from '@/api/hooks';
import { formatAgo, formatDate } from '@/lib/format';
import { Button } from '@/ui/controls';
import { ErrorNotice, Loading, Pill } from '@/ui/feedback';
import { Page, Panel } from '@/ui/layout';

const HEADINGS = ['Account', 'Created', 'Last sign-in', 'PCs', 'Games', 'Sessions', 'Saved'];

export function AdminPage() {
  const [page, setPage] = useState(1);
  const { data, error, isPending, isFetching, refetch } = useAccounts(page);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.perPage)) : 1;
  const numbers = data && [
    ['Accounts', data.total],
    ['PCs', data.totals.pcs],
    ['PCs online', data.totals.pcsOnline],
    ['Games', data.totals.games],
    ['Sessions', data.totals.sessions],
  ];

  return (
    <Page title="Admin" about="Every account of this Ownstream server. Chats, tasks and the names of games are private and are not shown here.">
      <ErrorNotice error={error} retry={() => void refetch()} />
      {isPending && <Loading />}
      {numbers && (
        <Panel title="All together">
          <dl className="flex flex-wrap gap-x-10 gap-y-4">
            {numbers.map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}
      {data && (
        <Panel title="Accounts">
          <div className="relative overflow-auto">
            <table aria-label="Accounts" className="w-full min-w-[46rem] text-left text-sm">
              <thead className="text-muted">
                <tr>
                  {HEADINGS.map((heading) => (
                    <th key={heading} className="pr-4 pb-2 font-medium whitespace-nowrap">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.accounts.map((account) => (
                  <tr key={account.id} className="border-t border-line align-top [&>td]:py-2 [&>td]:pr-4">
                    <td>
                      <p className="flex items-center gap-2 font-medium">
                        {account.displayName ?? 'No name'}
                        {account.isAdmin && <Pill tone="acc">Admin</Pill>}
                      </p>
                      <p className="text-muted">{account.email}</p>
                    </td>
                    <td className="whitespace-nowrap">{formatDate(account.createdAt)}</td>
                    <td className="whitespace-nowrap">{formatAgo(account.lastSignInAt)}</td>
                    <td className="tabular-nums">{account.pcs}</td>
                    <td className="tabular-nums">{account.games}</td>
                    <td className="tabular-nums">{account.sessions}</td>
                    <td>{account.displayName === null ? <Pill tone="bad">Profile missing</Pill> : <Pill tone="good">Yes</Pill>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="mt-4 flex items-center gap-3">
              <Button small disabled={page === 1 || isFetching} onClick={() => setPage(page - 1)}>
                Newer
              </Button>
              <span className="text-sm text-muted tabular-nums">
                Page {page} of {pages}
              </span>
              <Button small disabled={page >= pages || isFetching} onClick={() => setPage(page + 1)}>
                Older
              </Button>
            </div>
          )}
        </Panel>
      )}
    </Page>
  );
}
