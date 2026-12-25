# Ownstream Backend

[Project overview](../../README.md) · [Website](../web/README.md) · [Windows Host](../host/README.md)

The backend is a NestJS REST API and Socket.IO gateway. It checks account and device permissions, connects the website to paired PCs, and manages the records needed for games, sessions, conversations, tasks, rules, and alerts.

## Run locally

1. Run `npm ci` from the repository root with the [project's Node.js version](../../README.md#run-locally).
2. Apply the [Supabase and PostgreSQL schemas](../../db/README.md).
3. Copy [`.env.example`](.env.example) to `apps/server/.env` and fill in the values below.
4. Build the shared workspace and start the API.

   ```bash
   npm run build:shared
   npm run dev:server
   ```

Open [API health](http://localhost:3000/api/health) to check the database, then use [Swagger UI](http://localhost:3000/api/docs) to explore the API.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `PUBLIC_WEB_URL` | Exact allowed browser origin for HTTP and Socket.IO. Use `http://localhost:5173` for Vite. |
| `NEON_DATABASE_URL` | PostgreSQL connection string. Use the pooled connection string for Neon. |
| `SUPABASE_URL` | URL of the Supabase project used by the website. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key for Supabase operations. |
| `DEVICE_TOKEN_PEPPER` | Server-only random secret of at least 16 characters used when hashing device tokens. |
| `PORT` and `NODE_ENV` | Default to `3000` and `development`. |
| `DB_SSL` | Defaults to `true` for Neon. Use `false` for the local Docker database. |

Optional settings belong in the same server env file.

| Integration | Variables | Purpose |
| --- | --- | --- |
| Supabase | `SUPABASE_ANON_KEY` | Optional public key on the server. The website uses its own public key setting. |
| Redis | `REDIS_URL`, `INSTANCE_ID` | Share state and optionally label each instance. A single instance can use in-memory state. |
| Host authentication | `JWT_SECRET` | Optional signing key of at least 32 characters. When empty, a signing key is derived from `DEVICE_TOKEN_PEPPER`. |
| Game metadata | `RAWG_API_KEY` | Enable catalog search. Host can still add games by title. |
| Telegram | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | Link accounts, deliver alerts, and validate webhook requests. |
| WebRTC | `STUN_URLS`, `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | Configure connection discovery and relay for streams. |

Keep the server env file and all secret keys local. On Render, configure these values in the API service environment.

## API and realtime

All HTTP routes are under `/api`. The browser uses a Supabase access token. The Host uses a device JWT or pairing credentials, depending on the endpoint.

| Route | Purpose |
| --- | --- |
| `GET /api/health` | Inspect database, Redis, and instance status. `redis` is `off` when Redis is disabled. |
| `GET /api/health/ready` | Load balancer readiness check. Returns `503` when a required dependency is unavailable. |
| `/api/host` and `/api/devices` | Pair, authenticate, list, rename, and unpair PCs. |
| `/api/games`, `/api/stream-profiles`, `/api/sessions` | Game library, stream quality, session lifecycle, and history. |
| `/api/conversations`, `/api/personas`, `/api/agent-tasks` | Chat metadata, personas, and task approvals. |
| `/api/alert-rules`, `/api/access-rules`, `/api/telegram` | Alerts, streaming permissions, and Telegram linking. |
| `/api/docs` and `/api/docs-json` | Swagger UI and the OpenAPI document. |
| Socket.IO `/realtime` | Presence, live PC readings, encrypted message relay, task events, and WebRTC signalling. |

See the [complete HTTP and realtime reference](../../docs/API_ENDPOINTS.md) and [Postman collection](../../docs/postman/README.md). With the API running, regenerate the reference from the repository root.

```bash
node apps/server/scripts/api-endpoints.mjs http://localhost:3000/api/docs-json
```

## Data and scaling

- **PostgreSQL / Neon** stores device ownership, pairing codes, games, sessions, rules, and chat and task metadata. The [SQL schema](../../db/neon_schema.sql) defines the database.
- **Supabase** handles accounts and profiles. The API verifies browser tokens and scopes app records to the signed-in user.
- **Device authentication** uses short-lived Host JWTs. The revocation list blocks revoked devices. A Bloom filter cuts unnecessary lookups.
- **Redis** shares presence, Socket.IO state, revocations, and rate limiting across instances. nginx fronts both instances in Docker Compose. The `X-Served-By` response header identifies the API instance.
- **Message privacy** keeps readable chat history and agent logs on the paired PC. The gateway forwards encrypted payloads.

## Source map

| Path | Content |
| --- | --- |
| [`src/main.ts`](src/main.ts), [`src/app.module.ts`](src/app.module.ts) | Nest startup, CORS, and module wiring |
| [`src/auth`](src/auth), [`src/devices`](src/devices) | Account and device authentication and pairing |
| [`src/realtime`](src/realtime), [`src/cluster`](src/cluster) | Socket.IO gateway, Redis, and cluster state |
| [`src/database`](src/database), [`src/config`](src/config) | TypeORM entities and environment validation |
| [`test`](test) | HTTP and realtime integration coverage |

## Test and deploy

From the repository root, run:

```bash
npm run build:shared
npm run test -w apps/server
npm run lint -w apps/server
npm run build:server
```

Start PostgreSQL with `docker compose up -d postgres` before running `npm run test:e2e`. The integration suite creates its own local database. For Render, build the [backend Dockerfile](Dockerfile) from the repository root and set the public website origin to the deployed frontend URL. Follow the [deployment guide](../../docs/DEPLOYMENT.md) for Redis, Telegram, and the two-instance Compose setup.
