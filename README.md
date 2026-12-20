# Ownstream

**Your PC. Your games. Your AI. Anywhere.**

Ownstream turns a home gaming PC into a private personal server. From a lighter laptop anywhere, the user can:

- **Chat with a local AI** (Qwen on Ollama, running on the home PC) and run small, approved agent tasks. Chat is encrypted end to end, so the server only relays ciphertext. This is the core deliverable.
- **Stream their own games** from the home PC. This is the bonus module.

Full Stack Web Development Lab, BSCS 5 A, Fall 2026. Team: M. Usaidullah Rehan (241815) and M. Bilal (241914).

## Repository layout

| Path | What it is |
|---|---|
| `apps/server` | NestJS API and realtime gateway (deployed to Render) |
| `apps/server/test` | Integration tests: the whole server against a local Postgres |
| `apps/web` | React website: home, games, AI chat, agent tasks, sessions, devices, alerts and rules, settings |
| `apps/host` | Ownstream Host, the Windows app (Electron) that runs on the home PC next to Ollama. Games are added here |
| `tests/system` | System tests: website, server and host app together, in a real browser |
| `packages/look` | The look that the website and the host app share: colour themes, base styles, font and the 3D room (three.js) |
| `packages/shared` | Types, constants and the end-to-end encryption helpers used by every app |
| `db` | SQL schemas for Neon (app data) and Supabase (users) |
| `docs` | Proposal, Implementation Plan, Requirements and Design document (version 3), user guide, test results, security checklist, deployment guide, decisions log and the Postman collection |
| `.github` | CI workflow, host app release workflow and pull request template |

How the parts work together:

```
browser (apps/web)  <--- encrypted chat, WebRTC video --->  home PC (apps/host + Ollama + games)
        \                                                     /
         \---- HTTPS and Socket.IO ---- server (apps/server) /
                                            |
                              Neon (app data), Supabase (logins)
```

The server knows who owns what and passes messages on. Chat text, file contents and agent logs travel encrypted
between the browser and the PC, and are saved only on the PC. A game session shows only the window of one game, never
the desktop of the PC.

### Backend: JWT, Redis, Bloom filter, load balancing, endpoints

| Term | In Ownstream |
|---|---|
| **JWT** | The website's Supabase tokens (ES256) are checked by the server with Supabase's public keys. The host app swaps its pairing token for its own JWT of 15 minutes (HS256) at `POST /api/host/token`. Own code on `node:crypto` in `apps/server/src/auth/jwt.ts` |
| **Bloom filter** | Removed PCs and deleted accounts go on a revocation list; a Bloom filter answers "surely not revoked" without a lookup (`apps/server/src/cluster/bloom-filter.ts`) |
| **Redis** | Shared state of the server copies: live copies, connected PCs, chat channels, stream pairs, revoked tokens, rate limits, and the Socket.IO Redis adapter (`apps/server/src/cluster`). Optional: without `REDIS_URL` the server is one copy |
| **Load balancing** | nginx with least connections in front of two copies of the server (`deploy/nginx/nginx.conf`, `docker-compose.yml`). The header `X-Served-By` names the copy |
| **Endpoints** | Swagger UI at `/api/docs`, OpenAPI at `/api/docs-json`, and the generated list in `docs/API_ENDPOINTS.md` |

More in `docs/CHANGES_AND_DECISIONS.md` (20 Dec 2026).

## Run the server locally

You need Node.js 22 or newer.

1. Install dependencies from the repository root:
   ```bash
   npm install
   ```
2. Run the schemas in `db/` on Neon and Supabase (see `db/README.md`).
3. Copy `apps/server/.env.example` to `apps/server/.env` and fill in the values (see the table below).
4. Build the shared package, then start the server in watch mode:
   ```bash
   npm run build:shared
   npm run dev:server
   ```
5. Open http://localhost:3000/api/health. It should return `{"status":"ok","db":"up"}`.

### Run the website

1. Copy `apps/web/.env.example` to `apps/web/.env` and fill in the three public values.
2. Start it with `npm run dev:web` and open http://localhost:5173. The server must have `PUBLIC_WEB_URL=http://localhost:5173`.

### Run the host app

Ownstream Host runs on Windows 10 and 11. It needs [Ollama](https://ollama.com) on the same PC; the app can download the
model itself. Users install it from the release page. To run it from the source code against the local server:

```bash
npm run build:shared
npm run dev:host
```

`npm run package:host` builds the installer into `apps/host/release`. Optional settings (environment variables):

| Variable | Default | What it is |
|---|---|---|
| `OWNSTREAM_SERVER_URL` | the Render server in the installed app, `http://localhost:3000` from source | Address of the server |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Address of Ollama. Only an address on the same PC is accepted |
| `DEFAULT_MODEL` | `qwen2.5:3b` | Model that is loaded in AI mode |
| `OWNSTREAM_DATA_DIR` | the app's own folder in AppData | Where chats, logs and approved scripts are kept |

### With Docker

With Docker Desktop installed, this starts a local Postgres (with the Neon schema), Redis, two copies of the server behind
an nginx load balancer (http://localhost:3000, API docs at http://localhost:3000/api/docs) and the website
(http://localhost:4173) together:

```bash
docker compose up --build
```

The containers read `apps/server/.env` and `apps/web/.env` for Supabase and the other keys, but use the local database instead of Neon.
To start again from an empty database, run `docker compose down -v` and then `docker compose up --build`.

## Environment variables

Set in `apps/server/.env` locally and in the Render dashboard in production. Never commit real values. The website has only
`VITE_API_URL`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, which are public. Its container reads them when it starts,
so one image works for every environment.

| Variable | Needed | What it is |
|---|---|---|
| `PORT` | yes | Port the server listens on (3000 locally; Render sets its own) |
| `NODE_ENV` | yes | `development`, `production` or `test` |
| `PUBLIC_WEB_URL` | yes | The website's address. CORS and Socket.IO accept only this origin |
| `NEON_DATABASE_URL` | yes | Neon pooled connection string |
| `DB_SSL` | yes | `true` for Neon, `false` for the local Docker database |
| `SUPABASE_URL` | yes | Supabase project URL |
| `SUPABASE_ANON_KEY` | no | Public key the website uses to log in (the server does not need it) |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | Secret server key. Never put it in the website or the host app |
| `DEVICE_TOKEN_PEPPER` | yes | Long random secret mixed into every device token hash (at least 16 characters) |
| `RAWG_API_KEY` | no | Game search and details. Without it, games are added by title. Covers come from Steam and need no key |
| `TELEGRAM_BOT_TOKEN` | no | Bot token from BotFather. Without it, Telegram linking and alerts are off |
| `TELEGRAM_WEBHOOK_SECRET` | with Telegram | Random string; Telegram must send it with every webhook call |
| `STUN_URLS`, `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | no | WebRTC help servers for the bonus streaming module |
| `JWT_SECRET` | no | Key for the host app's JWTs (at least 32 characters). Without it, a key is derived from `DEVICE_TOKEN_PEPPER` |
| `REDIS_URL` | no | Redis for several copies of the server. Without it, one copy keeps everything in memory |
| `INSTANCE_ID` | no | Name of this copy in logs, `X-Served-By` and `/api/health` |

## API endpoints

The full, generated list is in `docs/API_ENDPOINTS.md` and at `/api/docs` on the running server.
All routes start with `/api`. Every route needs `Authorization: Bearer <Supabase access token>` unless the table says otherwise.
Another user's record always answers 404. Ready-made requests are in `docs/postman` (see its README).

| Module | Method and path | What it does |
|---|---|---|
| Health | `GET /health`, `GET /health/ready` | Database, Redis, which copy answered, JWT and revocation counters; `ready` answers 503 until the database is up (no login) |
| F1 Profile | `GET /me`, `PATCH /me` | Read or change the display name and avatar |
| F1 Profile | `DELETE /me` | Delete the account and all its data |
| F2 Host app | `POST /host/pairing-code` | Host gets a six digit code and a pairing secret (no login) |
| F2 Host app | `GET /host/pairing-status/:code` | Host checks the code with `X-Pairing-Secret`; gets its device token once (no login) |
| F2 Host app | `POST /host/token` | Host swaps its device token (`Authorization: Device <token>`) for a JWT of 15 minutes |
| F2 Host app | `GET /host/device` | Host checks its login (`Authorization: Bearer <device JWT>`, or the device token); also says whose account it is |
| F2 Host app | `DELETE /host/device` | Host unpairs itself; its token and JWTs stop working at once |
| F2 Devices | `POST /devices/pair` | User types the code shown on the host |
| F2 Devices | `GET /devices`, `PATCH /devices/:id`, `DELETE /devices/:id` | List, rename, unpair (unpairing revokes the token at once) |
| F3 Host app | `GET /host/games/search?q=` | Search RAWG through the server, with covers from Steam (device token) |
| F3 Host app | `POST`, `GET /host/games`, `PATCH`, `DELETE /host/games/:id` | The host app adds, lists, changes and removes the games of its PC (device token) |
| F3 Games | `GET /games`, `PATCH /games/:id` | The library on the website; `GET` filters by `q`, `favorite`, `genre`, `hostDeviceId`. Only favourite, notes and stream profile can be changed |
| F4 Stream profiles | `POST`, `GET /stream-profiles`, `PATCH`, `DELETE /stream-profiles/:id` | Resolution, frame rate and bitrate presets |
| F5 Sessions | `POST /sessions` | Ask the PC for a session with `gameId` (required; the desktop is never shared): ownership, access rules, then the PC approves and launches the game |
| F5 Sessions | `GET /sessions`, `GET /sessions/:id` | History, filters `status`, `hostDeviceId`, `limit` |
| F5 Sessions | `PATCH /sessions/:id` | `{ "action": "end" }` ends it; `{ "note": "..." }` adds a note |
| F5 Sessions | `GET /sessions/:id/ice-servers` | STUN and TURN servers for the stream of an active session |
| F5 Sessions | `DELETE /sessions/:id` | Delete an ended session from the history |
| F6 Conversations | `POST`, `GET /conversations`, `PATCH`, `DELETE /conversations/:id` | Chat metadata only; message text stays on the home PC |
| F7 Personas | `POST`, `GET /personas`, `PATCH`, `DELETE /personas/:id` | System prompt and creativity presets |
| F8 Agent tasks | `POST`, `GET /agent-tasks`, `PATCH`, `DELETE /agent-tasks/:id` | Tasks for the local AI agent; `PATCH` with `approve`, `reject` or `cancel` |
| F9 Alert rules | `POST`, `GET /alert-rules`, `PATCH`, `DELETE /alert-rules/:id` | Which events send a Telegram alert |
| F9 Telegram | `POST /telegram/link-code` | One-time code (10 minutes) to send to the bot as `/start CODE` |
| F9 Telegram | `DELETE /telegram/link` | Stop alerts to the linked chat |
| F9 Telegram | `POST /telegram/webhook` | Called by Telegram; checked with the `X-Telegram-Bot-Api-Secret-Token` header (no login) |
| F10 Access rules | `POST`, `GET /access-rules`, `PATCH`, `DELETE /access-rules/:id` | Allowed hours, approval on the PC, idle timeout, known networks |

### Realtime events (Socket.IO namespace `/realtime`)

| Event | Direction | Meaning |
|---|---|---|
| `host:hello`, `viewer:hello` | Host or browser to server | Sign in with the device token or the Supabase token |
| `host:heartbeat`, `host:online`, `host:offline` | Host to server to browser | Live CPU, GPU, RAM and mode; presence |
| `mode:set`, `mode:changed` | Browser to host, host to browser | Switch between AI and Play mode (`streaming` in the messages) |
| `games:changed` | Server to browser | A game was added, changed or removed on the PC |
| `e2e:*`, `chat:*`, `agent:step`, `agent:log_fetch` | Browser and host, through the server | Encrypted chat and agent logs; the server never reads them |
| `agent:run`, `agent:approval`, `agent:decision`, `agent:finished` | Server and host | Agent tasks and their approval steps |
| `session:request`, `session:approve`, `session:reject`, `session:end`, `session:ready` | Server, host and browser | Session control |
| `rtc:offer`, `rtc:answer`, `rtc:ice` | Browser and host, through the server | Connection setup of the built in stream. Video, sound and input go directly between the two |

### Rate limits

Per signed-in user (per IP address on routes without login), per minute: 100 for ordinary routes; 5 for pairing codes and
Telegram link codes; 10 for code claims and session requests; 30 for pairing status and game search; 3 for account
deletion. Over the limit the server answers 429.

## Tests

| Command | What it does |
|---|---|
| `npm test` | Builds the shared package, then runs every unit test (shared, server, website, host app) |
| `npm run test:e2e` | Integration tests against a local Postgres: start it first with `docker compose up -d postgres` |
| `npm run test:system` | Builds everything, then uses the website in Edge or Chrome with the real server and the real host app. Needs the same local Postgres |
| `npm run test:stream` | The built in stream with the real screen and sound of this PC, shown in Edge. Windows only |
| `npm run lint` | Lints every workspace |
| `npm run build` | Builds the shared package, the server, the website and the host app |

The integration tests build their own `ownstream_e2e` database from `db/neon_schema.sql`, the system tests an
`ownstream_system` database. Both refuse to run against anything other than localhost, so they never touch Neon. In the
system tests only Supabase and Ollama are replaced by small stand-ins. CI runs them on Linux, without the few that need
Windows, and builds both Docker images on every push to `main`. Results are in `docs/TESTING.md`.

## Documents

| File | What |
|---|---|
| `docs/USER_GUIDE.md` | How to use Ownstream, with pictures |
| `docs/DEPLOYMENT.md` | How to put the server, the website and the installer online |
| `docs/TESTING.md` | Results of all tests, measurements and fixed problems |
| `docs/SECURITY_CHECKLIST.md` | The 24 security checks and how each one is met |
| `docs/CHANGES_AND_DECISIONS.md` | What differs from the first plan, and why |
| `docs/DEMO_SCRIPT.md` | The demonstration, step by step |
| `docs/BUILD_PLAN.md` | What was built in which order in December |
| `docs/postman` | Requests for every route |

## Telegram bot

After the server is deployed, register the webhook once (replace the three values):

```bash
curl -X POST "https://api.telegram.org/botYOUR_BOT_TOKEN/setWebhook" \
  -d "url=https://YOUR_SERVER.onrender.com/api/telegram/webhook" \
  -d "secret_token=YOUR_TELEGRAM_WEBHOOK_SECRET"
```

Bot commands: `/start CODE` links the chat, `/status` shows the PC and any session, `/stop` ends the session (asks to
confirm), `/help` lists them. Alerts are sent only for the events turned on in alert rules.

## Working method

Planning and task assignment happen on the Jira board (space OWNSTREAM, key SCRUM). Each commit starts with its Jira key,
for example `SCRUM-51 Add the session control plane`. Both members push their own work every day, and each keeps a work
log in `team/<name>/WORKLOG.md`.
