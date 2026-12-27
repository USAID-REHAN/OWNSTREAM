import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fakeApi, refuse, renderPage } from '@/test/render';
import { AdminPage } from './AdminPage';

const account = (id: string, more: object = {}) => ({
  id, email: `${id}@example.com`, displayName: id, isAdmin: false, createdAt: '2026-12-01T10:00:00Z', lastSignInAt: null, pcs: 0, games: 0, sessions: 0, ...more,
});

describe('AdminPage', () => {
  it('lists the accounts and marks one that was not saved completely', async () => {
    fakeApi({
      'GET /admin/accounts': {
        total: 2, page: 1, perPage: 50, totals: { pcs: 3, pcsOnline: 1, games: 4, sessions: 9 },
        accounts: [account('Sara', { isAdmin: true, pcs: 3 }), account('broken', { displayName: null })],
      },
    });
    renderPage(<AdminPage />);
    const [, sara, broken] = within(await screen.findByRole('table', { name: 'Accounts' })).getAllByRole('row');
    expect(sara).toHaveTextContent('Admin');
    expect(sara).toHaveTextContent('Sara@example.com');
    expect(sara).toHaveTextContent('Yes');
    expect(broken).toHaveTextContent('Profile missing');
    expect(screen.queryByRole('button', { name: 'Older' })).not.toBeInTheDocument();
  });

  it('shows the refusal of the server to somebody who is not an admin', async () => {
    fakeApi({ 'GET /admin/accounts': () => refuse(403, 'Only an admin may do this') });
    renderPage(<AdminPage />);
    expect(await screen.findByText('Only an admin may do this')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
