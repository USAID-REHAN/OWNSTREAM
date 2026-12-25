# Ownstream Website

[Project overview](../../README.md) · [Backend](../server/README.md) · [Windows Host](../host/README.md)

The website is the remote control for a paired PC. It provides local AI chat, agent approvals, game streaming, PC status, session history, alerts, and account settings. It uses React, Vite, Tailwind CSS, React Router, and TanStack Query.

## Run and preview locally

1. Run `npm ci` from the repository root with the [project's Node.js version](../../README.md#run-locally).
2. Copy [`.env.example`](.env.example) to `apps/web/.env` and enter the three public values below.
3. Start the [backend](../server/README.md#run-locally) and set its `PUBLIC_WEB_URL` to `http://localhost:5173`.
4. Run `npm run dev:web` from the repository root and open [localhost:5173](http://localhost:5173). Vite updates the browser as you save UI files.

| Variable | Development value |
| --- | --- |
| `VITE_API_URL` | `http://localhost:3000`. Use the API origin without `/api`. |
| `VITE_SUPABASE_URL` | The same Supabase project URL configured on the server. |
| `VITE_SUPABASE_ANON_KEY` | The project's public anon key. The browser can read every `VITE_` value. |

Use [`/login`](http://localhost:5173/login) or [`/register`](http://localhost:5173/register) for auth layout previews. For account confirmation and password resets, allow the local website URL in Supabase. AI chat and live game previews need a paired Host connected to the same API.

## Pages

| Route | What users can do |
| --- | --- |
| `/` | See PC status and live readings, switch AI or Play mode, ask a question, and review recent activity. |
| `/chat` | Start or resume a local conversation and select a persona or model. |
| `/tasks` | Create an agent task, approve actions, and review its log. |
| `/games` | Browse games added in Host, mark favourites, and start a stream. |
| `/stream` | Manage quality presets and review session history. |
| `/devices` | Pair a PC, rename it, or disconnect it from the account. |
| `/rules` | Set access rules and manage Telegram and alert preferences. |
| `/settings` | Open dedicated sections for appearance, chat, playback, notifications, profile, password, or account. |
| `/download` | Get the Windows Host from GitHub and follow the pairing steps. |

## Where to edit the UI

| Path | What it contains |
| --- | --- |
| [`src/features`](src/features) | Page components, forms, and feature-specific routes |
| [`src/routes.tsx`](src/routes.tsx) | Discovers each feature's routes and navigation item |
| [`src/layout/AppShell.tsx`](src/layout/AppShell.tsx) | Signed-in navbar, account control, and page shell |
| [`AuthLayout.tsx`](src/features/auth/AuthLayout.tsx) | Layout shared by sign-in, registration, and password recovery |
| [`src/ui`](src/ui), [`src/styles.css`](src/styles.css) | Shared controls, dialogs, and website styles |
| [`src/room`](src/room), [`packages/look`](../../packages/look) | Website room state and the shared themes and Three.js scene |
| [`src/api`](src/api), [`src/realtime`](src/realtime) | HTTP, query hooks, and live browser-to-Host communication |

## Build, test, and deploy

Run these commands from the repository root.

```bash
npm run test -w apps/web
npm run lint -w apps/web
npm run build:web
npm run preview -w apps/web
```

The build writes to `apps/web/dist`. Vite uses the values available when it builds. The [Docker entrypoint](docker-entrypoint.sh) injects the three public settings at startup, so the same image can serve multiple environments. Docker Compose serves the website at [localhost:4173](http://localhost:4173). Build the Docker image from the repository root and use the [deployment guide](../../docs/DEPLOYMENT.md) to configure the website origin, Supabase redirects, and the `/env.js` health check.
