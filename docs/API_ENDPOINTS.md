# Ownstream API endpoints

Made by `node apps/server/scripts/api-endpoints.mjs` from the OpenAPI document of the running server
(57 REST endpoints). The same list can be tried out at **/api/docs** (Swagger UI) on any copy of the
server; the raw document is at **/api/docs-json**.

## Logins

| Name | Header | Who sends it | How the server checks it |
|---|---|---|---|
| Supabase JWT | `Authorization: Bearer <jwt>` | the website | ES256 signature with the public keys of Supabase (JWKS, cached), then `iss`, `aud`, `exp`, `nbf`, `role`, and the revocation list. Only a token that cannot be checked that way is sent to Supabase. |
| device JWT | `Authorization: Bearer <jwt>` | the host app | HS256 signature with JWT_SECRET, `iss=ownstream`, `aud=ownstream-host`, `typ=device`, 15 minutes, and the revocation list. No database query. |
| device token | `Authorization: Device <token>` | the host app | HMAC-SHA-256 of the token looked up in the database. Long-lived, like a refresh token: of the REST routes only `POST /api/host/token` gets it. The realtime connection signs in with it in `host:hello`. |

Every answer has an `X-Served-By` header with the name of the copy of the server that answered it, so the
load balancer can be watched at work.

## REST

All paths start with `/api`. Bodies are JSON. Unknown fields are refused (400), records of another account
answer 404, and too many requests answer 429 with `Retry-After`.

### audit-log

| Method | Path | Login | What it does |
|---|---|---|---|
| `GET` | `/api/audit-log` | Supabase JWT | What happened in the account, newest first: pairing, sessions, rule changes, refused agent steps. Pages with ?before=<id>&limit=<1 to 100>. |

### health

| Method | Path | Login | What it does |
|---|---|---|---|
| `GET` | `/api/health` | none | Is this copy alive: database, Redis, the relay for game streams, its name, JWT and revocation counters. |
| `GET` | `/api/health/ready` | none | 503 until the database (and Redis, when used) answer. Docker waits for it before the load balancer sends a copy any traffic. |

### me

| Method | Path | Login | What it does |
|---|---|---|---|
| `GET` | `/api/me` | Supabase JWT | The profile of the logged-in user. |
| `PATCH` | `/api/me` | Supabase JWT | Change the display name or the picture of the profile. |
| `DELETE` | `/api/me` | Supabase JWT | Delete the account and everything in it. Cannot be undone. |

### host app

| Method | Path | Login | What it does |
|---|---|---|---|
| `POST` | `/api/host/pairing-code` | none | The host app asks for a 6-digit pairing code and a secret to collect the result with. |
| `GET` | `/api/host/pairing-status/{code}` | none | The host app asks whether its code was entered on the website; the device token is handed out once. |
| `POST` | `/api/host/token` | device token | Swaps the pairing token for a JWT that is valid for 15 minutes (HS256). |
| `GET` | `/api/host/device` | device JWT or device token | The host app reads its own name and owner. |
| `POST` | `/api/host/password-check` | device JWT or device token | The lock of the PC asks whether a password is the one of its owner. Answers only yes or no, 5 times a minute. |
| `DELETE` | `/api/host/device` | device JWT or device token | The PC removes itself. Its token and JWTs stop working at once. |
| `GET` | `/api/host/games` | device JWT or device token | The host app reads the games of its PC. |
| `POST` | `/api/host/games` | device JWT or device token | The host app adds a game. The same launch target or the same game twice is refused (409). |
| `GET` | `/api/host/games/search` | device JWT or device token | Search the game database (RAWG) for a title and cover. |
| `PATCH` | `/api/host/games/{id}` | device JWT or device token | The host app changes a game. |
| `DELETE` | `/api/host/games/{id}` | device JWT or device token | The host app removes a game. |

### devices

| Method | Path | Login | What it does |
|---|---|---|---|
| `POST` | `/api/devices/pair` | Supabase JWT | The website enters the pairing code shown by the host app. |
| `GET` | `/api/devices` | Supabase JWT | The PCs of the user. |
| `PATCH` | `/api/devices/{id}` | Supabase JWT | Rename a PC. |
| `DELETE` | `/api/devices/{id}` | Supabase JWT | Remove a PC. Its token and JWTs stop working at once. |

### admin

| Method | Path | Login | What it does |
|---|---|---|---|
| `GET` | `/api/admin/accounts` | Supabase JWT | Admins only (403 for everybody else): every account with its last sign-in and how many PCs, games and sessions it has saved, and the totals. 50 per page, ?page=<number>. |

### conversations

| Method | Path | Login | What it does |
|---|---|---|---|
| `POST` | `/api/conversations` | Supabase JWT | Start an AI chat with a PC (the messages are end-to-end encrypted and never reach the server). |
| `GET` | `/api/conversations` | Supabase JWT | The AI chats of the user. |
| `PATCH` | `/api/conversations/{id}` | Supabase JWT | Rename a chat, or change its model or persona. |
| `DELETE` | `/api/conversations/{id}` | Supabase JWT | Delete a chat; the PC deletes its copy of the messages too. |

### games

| Method | Path | Login | What it does |
|---|---|---|---|
| `GET` | `/api/games` | Supabase JWT | The games of the user's PCs. |
| `PATCH` | `/api/games/{id}` | Supabase JWT | Change notes or the stream profile of a game. What a game starts can only be changed on the PC. |

### agent-tasks

| Method | Path | Login | What it does |
|---|---|---|---|
| `POST` | `/api/agent-tasks` | Supabase JWT | Give the AI agent on the PC a task. |
| `GET` | `/api/agent-tasks` | Supabase JWT | The agent tasks of the user. |
| `PATCH` | `/api/agent-tasks/{id}` | Supabase JWT | Approve, reject or cancel a step, or edit a task that has not started. |
| `DELETE` | `/api/agent-tasks/{id}` | Supabase JWT | Delete a task that is no longer running (cancel it first). |

### sessions

| Method | Path | Login | What it does |
|---|---|---|---|
| `POST` | `/api/sessions` | Supabase JWT | Ask a PC to start a game and stream it. A game is required: Ownstream never shares the desktop. |
| `GET` | `/api/sessions` | Supabase JWT | The game sessions of the user. |
| `GET` | `/api/sessions/{id}` | Supabase JWT | One session. |
| `PATCH` | `/api/sessions/{id}` | Supabase JWT | { "action": "end" } ends the session; { "note": "..." } adds a note. |
| `DELETE` | `/api/sessions/{id}` | Supabase JWT | Delete a session from the history (end it first). |
| `GET` | `/api/sessions/{id}/ice-servers` | Supabase JWT | STUN/TURN servers for the WebRTC stream, only for the owner of a running session. |

### telegram

| Method | Path | Login | What it does |
|---|---|---|---|
| `POST` | `/api/telegram/link-code` | Supabase JWT | A code to link the Telegram bot to the account. |
| `DELETE` | `/api/telegram/link` | Supabase JWT | Unlink Telegram. |
| `POST` | `/api/telegram/webhook` | none | Updates from Telegram, accepted only with the webhook secret. |

### alert-rules

| Method | Path | Login | What it does |
|---|---|---|---|
| `POST` | `/api/alert-rules` | Supabase JWT | Add a Telegram alert: PC offline or online, new session, stream ended, agent task finished or waiting. |
| `GET` | `/api/alert-rules` | Supabase JWT | The alerts of the user. |
| `PATCH` | `/api/alert-rules/{id}` | Supabase JWT | Change or switch off an alert. |
| `DELETE` | `/api/alert-rules/{id}` | Supabase JWT | Delete an alert. |

### access-rules

| Method | Path | Login | What it does |
|---|---|---|---|
| `POST` | `/api/access-rules` | Supabase JWT | Add a rule for sessions: approval on the PC, allowed hours, idle timeout, unknown networks. |
| `GET` | `/api/access-rules` | Supabase JWT | The access rules of the user. |
| `PATCH` | `/api/access-rules/{id}` | Supabase JWT | Change an access rule. |
| `DELETE` | `/api/access-rules/{id}` | Supabase JWT | Delete an access rule. |

### personas

| Method | Path | Login | What it does |
|---|---|---|---|
| `POST` | `/api/personas` | Supabase JWT | Add an AI persona (name, system prompt, creativity). |
| `GET` | `/api/personas` | Supabase JWT | The personas of the user. |
| `PATCH` | `/api/personas/{id}` | Supabase JWT | Change a persona. |
| `DELETE` | `/api/personas/{id}` | Supabase JWT | Delete a persona. |

### stream-profiles

| Method | Path | Login | What it does |
|---|---|---|---|
| `GET` | `/api/stream-profiles` | Supabase JWT | The stream profiles of the user. |
| `POST` | `/api/stream-profiles` | Supabase JWT | Add a stream profile (resolution, frame rate, bitrate). |
| `PATCH` | `/api/stream-profiles/{id}` | Supabase JWT | Change a stream profile. |
| `DELETE` | `/api/stream-profiles/{id}` | Supabase JWT | Delete a stream profile. |

## Realtime (Socket.IO)

Namespace `/realtime`, WebSocket only (`transports: ['websocket']`), so no sticky sessions are needed behind
the load balancer. The browser and the PC may be connected to different copies of the server: the copies pass
events to each other through Redis (the Socket.IO Redis adapter, and the cluster bus for the tables of
connected PCs, chat channels and stream pairs).

| Event | From → to | What it carries |
|---|---|---|
| `host:hello` | PC → server | the device token, the mode, the running session. The answer says whether the PC is accepted. |
| `viewer:hello` | browser → server | the Supabase JWT. Joins the room of the user. |
| `host:online` / `host:offline` | server → browser | a PC of the user connected or went away. |
| `host:heartbeat` | PC → server → browser | CPU, GPU and memory use of the PC and its mode, every few seconds. |
| `mode:set` | browser → server → PC | switch the PC to AI or game mode. |
| `mode:changed` | PC → server → browser | the PC is now in this mode. |
| `e2e:hello` / `e2e:welcome` | browser ↔ PC | ECDH public keys for the end-to-end encrypted AI chat. |
| `e2e:closed` | server → PC | the browser of a chat channel left. |
| `chat:msg`, `chat:chunk`, `chat:done`, `chat:error` | browser ↔ PC | encrypted chat messages and the streamed answer. The server only forwards them. |
| `chat:purge` | server → PC | a chat was deleted on the website. |
| `agent:run` | server → PC | start an agent task. |
| `agent:step`, `agent:log_fetch` | PC ↔ browser | encrypted steps of an agent task. |
| `agent:approval` / `agent:decision` / `agent:finished` | PC ↔ server ↔ browser | a step that needs approval, the answer, the end of the task. |
| `agent:refused` | PC → server | the PC refused a step (a tool the task may not use, or a path outside its folder). Only the reason, for the history. |
| `session:request` | server → PC | start this game and stream it. |
| `session:approve` / `session:reject` | PC → server | the PC started the game, or refused (with the reason). |
| `session:ready` | server → browser | the stream can be opened. |
| `session:end` | any → any | the session ended, with the reason. |
| `rtc:offer`, `rtc:answer`, `rtc:ice` | browser ↔ PC | WebRTC signalling of the game stream. |
| `games:changed` | server → browser | a game was added, changed or removed on the PC. |
