import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, useLocation } from 'react-router';
import { ApiError } from '@/api/client';
import { AppShell } from '@/layout/AppShell';
import { RealtimeProvider } from '@/realtime/RealtimeProvider';
import { useSignedIn } from './AuthProvider';

/** Everything behind the login. Signed-out visitors are sent to the login page and brought back afterwards. */
export function SignedInLayout() {
  const session = useSignedIn();
  const location = useLocation();
  if (session === undefined) return null;
  if (session === null) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  // The key gives every account its own cache and connection, so one user never sees another user's data.
  return <AccountData key={session.user.id} />;
}

function AccountData() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            // Trying again only helps when the server was unreachable or had a problem of its own.
            retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <RealtimeProvider>
        <AppShell />
      </RealtimeProvider>
    </QueryClientProvider>
  );
}
