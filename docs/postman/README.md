# Postman collection

`Ownstream_API.postman_collection.json` holds every backend request (63 requests). The security tests with two
accounts are in their own collection (see the end of this page). The main collection is grouped by module:
Health, Login, F1 Profile, F2 Host (no login), F2 Devices, F3 Games (host app and website), F4 Stream profiles, F5 Sessions, F6 Conversations,
F7 Personas, F8 Agent tasks, F9 Alert rules, F9 Telegram and F10 Access rules and history.

## How to use it

1. In Postman, click **Import** and choose `Ownstream_API.postman_collection.json`.
2. Create an environment named **Ownstream Local** with these variables:

   | Variable | Value |
   |---|---|
   | `baseUrl` | `http://localhost:3000/api` |
   | `supabaseUrl` | the Supabase Project URL |
   | `anonKey` | the Supabase anon (publishable) key |
   | `token` | leave empty; the Login request fills it |
   | `deviceToken` | the token of a test host, from step 3 of "Pairing a test host" |

3. Start the server (`npm run dev:server` from the repository root).
4. Run **Login** with a test user's email and password. Every other request then sends `Authorization: Bearer {{token}}`.
5. For requests with `:id`, copy an ID from the matching POST or GET request.

The environment is not committed because it holds keys. Never put keys or passwords in the collection itself.

## Pairing a test host

1. Run **POST /host/pairing-code** and note `code` and `pairingSecret`.
2. Run **POST /devices/pair** with that code (logged in as the user). The reply says `claimed`.
3. Run **GET /host/pairing-status/:code** with the code and the `X-Pairing-Secret` header. The reply holds `deviceId` and
   the device token, shown only once. Before step 2 the same request only says `pending`.
4. The device now shows in **GET /devices**.
5. Copy the device token into `deviceToken`. **GET /host/device** then shows what the host app sees, and
   **DELETE /host/device** unpairs the test host from its own side.
6. **POST /host/token** swaps the device token for a JWT that is valid for 15 minutes and saves it in the
   `deviceJwt` variable. **GET /host/device (JWT)** sends it the way the host app does since 0.3.0. After
   **DELETE /host/device** or **DELETE /devices/:id** the same JWT is refused at once (revocation list).

**POST /sessions**, **POST /conversations** and **POST /agent-tasks** need `hostDeviceId`: replace
`<id from GET /devices>` with the `deviceId` from step 3.
For **POST /sessions**, replace `<id from GET /games>` with a game ID. `gameId` is required: Ownstream shares only
games, never the desktop of the PC.

## What to expect

| Request | Normal reply | Notes |
|---|---|---|
| POST /host/pairing-code | 201 | More than 5 a minute gives 429 (rate limit). |
| Requests of "F3 Games (host app, device token)" | 200 or 201 | Games are added, changed and removed only by the paired PC, so these use the device token. With a login instead they give 401. |
| GET /host/games/search | 200 | RAWG results with covers from Steam. More than 60 a minute gives 429. If RAWG is down it gives 503; add the game by title instead. |
| POST /host/games (Steam / RAWG) | 201 | Title and genres are copied from RAWG (`rawgId` 29338 is Days Gone). The cover comes from Steam when the game is sold there. |
| POST /host/games (Exe) | 201 | A launch target that does not fit the launch type gives 400. |
| POST /sessions | 201, status `requested` | Needs the host app online in Play mode; without it the reply is 409 *Your PC is offline* or *Switch to Play mode first*. An access rule can refuse it with 403 and the reason. More than 10 a minute gives 429. |
| PATCH /sessions/:id | 200 | `{ "action": "end" }` ends the session; `{ "note": "..." }` adds a note. DELETE works only on an ended session (409 otherwise). |
| GET /sessions/:id/ice-servers | 200 while the session runs | The STUN and TURN servers for the stream. 404 when the session is not active or belongs to another user. |
| GET or DELETE /host/device | 200 or 204 | Uses the device token, not the login. 401 after the host was unpaired. |
| POST /host/password-check | 200, `correct` true or false | For the lock of the PC. Fill in the password of the owner yourself and do not save it. More than 5 a minute gives 429. |
| POST /telegram/link-code | 201 | A 6 digit code for 10 minutes; send `/start CODE` to the bot. 503 if the server has no bot token. |
| POST /agent-tasks | 201 | The task stays `queued` until the host app is online in AI mode. |
| PATCH /agent-tasks/:id (approve or reject) | 409 while queued | Approve and reject work only while the task is `waiting_approval`, which needs the host app running. Cancel works on any open task. |
| DELETE /agent-tasks/:id | 204 | A running task must be cancelled first (409). |
| POST /alert-rules or /access-rules twice for the same event or type | 409 | One alert per event and one rule per type. |
| POST /access-rules with bad settings | 400 | For example idle timeout `minutes` above 240. |
| Any `:id` that belongs to another user | 404 | The server never shows another user's data. |

`DELETE /me` is not in the collection on purpose: a run of the whole collection would delete the account of the test user.

## Clean up after testing

Delete what you created (games, rules, tasks, sessions, the test device) so the next test starts clean.
Deleting the test device also deletes its sessions, conversations and agent tasks.

## Security tests with two accounts (SCRUM-59)

`Ownstream_Security_Tests.postman_collection.json` runs tests T03, T04, T16 and T17 from the test plan with two users.
Every request checks its own reply, so a run shows pass or fail for each step.

| Test | What it does | Expected |
|---|---|---|
| T03 | User 1 claims a pairing code, then User 2 tries the same code | 201 for User 1, then 404 *Pairing code not found or expired* |
| T04 | A code made at the start is tried after 11 minutes (codes last 5) | 404 *Pairing code not found or expired* |
| T16 | User 1 adds a persona; User 2 lists, edits and deletes it | User 2 does not see it, edit and delete give 404 *Persona not found*, User 1 still has it unchanged |
| T17 | The same pairing code request 6 times in a row | 201 five times, then 429 (5 codes a minute) |

It needs an environment with `baseUrl`, `supabaseUrl`, `anonKey`, `user1Email`, `user1Password`, `user2Email` and
`user2Password`. Run the requests in order with the collection runner, or from the command line with Newman, Postman's
command line runner:

```
npx newman run docs/postman/Ownstream_Security_Tests.postman_collection.json -e <your environment file>
```

The run takes about 12 minutes because T04 waits for its code to expire. The last request deletes the test persona.
