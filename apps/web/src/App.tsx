import { useState } from 'react';
import { createBrowserRouter, Link, RouterProvider, useRouteError } from 'react-router';
import { AuthProvider } from './auth/AuthProvider';
import { SignedInLayout } from './auth/SignedInLayout';
import { missingSettings } from './lib/env';
import { errorText } from './lib/format';
import { Room } from './room/Room';
import { privateRoutes, publicRoutes } from './routes';
import { buttonClass } from './ui/controls';
import { Toasts } from './ui/feedback';
import { Page } from './ui/layout';

export function App() {
  const [router] = useState(() =>
    createBrowserRouter([
      {
        errorElement: <PageError />,
        // Shown for a moment while the code of the first page is loading.
        hydrateFallbackElement: <></>,
        children: [
          ...publicRoutes,
          {
            element: <SignedInLayout />,
            children: [{ errorElement: <PageError />, children: [...privateRoutes, { path: '*', element: <NotFound /> }] }],
          },
        ],
      },
    ]),
  );
  if (missingSettings.length > 0) return <SettingsMissing />;
  return (
    <AuthProvider>
      <Room />
      <RouterProvider router={router} />
      <Toasts />
    </AuthProvider>
  );
}

function NotFound() {
  return (
    <Page title="Page not found" about="The address may be mistyped, or the page was moved.">
      <Link to="/" className={buttonClass('primary')}>
        Go to the first page
      </Link>
    </Page>
  );
}

function PageError() {
  const error = useRouteError();
  console.error(error);
  return (
    <Page title="This page stopped working" about={errorText(error)}>
      <button type="button" onClick={() => window.location.reload()} className={buttonClass('primary')}>
        Reload the page
      </button>
    </Page>
  );
}

function SettingsMissing() {
  return (
    <Page title="The website is not set up yet" about="These settings are empty. Add them to apps/web/.env, or to the website's environment on Render or in Docker.">
      <ul className="list-disc space-y-1 pl-5 font-mono text-sm">
        {missingSettings.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </Page>
  );
}
