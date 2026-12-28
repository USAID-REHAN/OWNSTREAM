# Ownstream: corrected versions, what changed and why

These corrected documents are for the team's own use. The submitted versions stay as they are.

| Corrected file | Based on |
|---|---|
| `Ownstream_Proposal_v3.docx` / `.pdf` | `Ownstream_Proposal.docx` (clean Word source of the submitted proposal) |
| `Ownstream_Implementation_Plan_v3.docx` / `.pdf` | `Ownstream_Implementation_Plan.docx` |
| `Ownstream_Deliverable_2_v3.docx` / `.pdf` | `Ownstream_Deliverable_2.pdf` |

## 1. Team: two members

- **M. Usaidullah Rehan (241815)** and **M. Bilal (241914)** now build the project. Bilal's correct roll number is 241914.
- The Jira board is mandatory. Every task lives in Jira and is assigned to one of the two members. Every pull request is reviewed by the other member. The board is checked at two short stand-ups a week and at each sprint review.
- With two people, work is split into two lanes each sprint. Lane A is the Host app and the AI runtime. Lane B is the server, the database and the website. Lanes can swap at any time in Jira.

## 2. Scope: one consistent core and bonus split

**Core (graded, never cut):**
- All 10 CRUD modules, F1 to F10, as data, endpoints and screens.
- Local AI chat (F6), personas (F7) and agent tasks with approvals (F8).
- The mode guard and device pairing.
- The session *control plane* (F5): request a session, check access rules, get host approval, launch the game on the host, end the session, keep the history.
- The access rules engine (F10), RAWG (F3) and Telegram *alerts* (F9).
- Security, Docker, CI, Render deployment, Jira and the host installer.

**Bonus (the streaming *media plane*), attempted in this order:**
1. **B1 Pro mode**: Sunshine and Moonlight over Tailscale. Sunshine already does capture, encoding, audio and input, so this is the cheapest playable stream.
2. **B2 Built in mode video**: our own WebRTC pipeline.
3. **B3 Game audio** in Built in mode.
4. **B4 Keyboard and mouse input** in Built in mode.
5. **B5 Live quality change** and the stats overlay.
6. **B6 Telegram bot commands** (`/status`, `/stop`). Alerts stay core.
7. **B7 Controller support.**
8. **B8 Fortnite.**

If time runs short, bonus items are cut from the bottom up (B8 first). Core items are never cut.

Why this changed: the submitted proposal marked F3, F4, F5 and F9 as "Bonus", while its own scope table, the Implementation Plan's "never cut" list and the final checklist required all 10 CRUD modules plus RAWG and Telegram. Now "bonus" means only the live video, audio and input path. Every CRUD module is core.

## 3. AI chat no longer depends on WebRTC

**Problem:** in the submitted design, AI chat travelled over a WebRTC data channel. That made the core module depend on the signalling, STUN and TURN work scheduled in the bonus streaming sprints. It would also fail on networks where peer-to-peer connections cannot be made, such as university networks.

**Decision:** AI chat and agent-task logs travel through the Socket.IO connections that already exist. The browser connects to the server, and the host keeps an outbound connection to the server. Both payloads are end-to-end encrypted, so the server only relays ciphertext.

The handshake and encryption work like this:
- When the browser opens a host's AI page, it sends `e2e:hello` with a fresh ECDH P-256 public key, generated with WebCrypto. The host replies with `e2e:welcome` carrying its own fresh public key.
- Both sides derive an AES-GCM-256 key with HKDF-SHA-256. The salt is the channel ID the server assigns.
- Every message uses a new random 12-byte IV.
- The same code runs in the browser and in Node 22 (`globalThis.crypto.subtle`) and lives in `packages/shared/src/e2e.ts`.
- The host batches reply tokens about every 50 ms into one encrypted `chat:chunk`.

Privacy rules:
- The server never stores, logs or decrypts the payloads.
- Neon keeps only conversation metadata (title, model, persona).
- Message text stays in the host's local store.

Trust model:
- This trust model matches WebRTC's, where the DTLS fingerprints also pass through the signalling server.
- As an optional check, both sides show a 6-digit safety code derived from the two public keys, so the user can compare them.

Results:
- The core works wherever the host can reach the server.
- No STUN or TURN is needed for AI.
- The core is built and finished before any streaming work starts.
- WebRTC is now used only for bonus Built in streaming.

## 4. Sprint order: AI first

The calendar is still 14 weeks: Sprint 0, then six two-week sprints, then a final week.

| Sprint | Weeks | Goal |
|---|---|---|
| 0 | 1 | Foundation: repository, Jira board, CI, Docker, Neon, Supabase, Render "hello", keys, Ollama speed test |
| 1 | 2–3 | Accounts and devices: F1, F2, Host skeleton, realtime gateway, heartbeats |
| 2 | 4–5 | AI chat (core): Ollama service, encrypted relay, F6, F7, chat screen, mode machine |
| 3 | 6–7 | Agent and rules (core): F8 with approvals, F10 and its rules engine, audit log, Pause sharing |
| 4 | 8–9 | Games and sessions (core): F3 with RAWG, F4 presets, F5 control plane, dashboard |
| 5 | 10–11 | Alerts, hardening and release: F9 alerts, security checklist, tests, installer v1.0. **Core complete.** B1 Pro mode if time allows |
| 6 | 12–13 | Bonus streaming: B1 if not done yet, then B2 to B6 |
| Final | 14 | Demo, report, freeze |

## 5. Docker fix: website settings at runtime

**Problem:** Vite writes `import.meta.env.VITE_*` values into the JavaScript at *build* time. In the submitted plan, Docker Compose (`env_file`) and Render passed those values only to the *running* container. The website image was therefore built without its API address and Supabase keys.

**Fix:** the website reads its settings at runtime.
- `apps/web/public/env.js` contains `window.__OWNSTREAM_ENV__ = {}` and is loaded by `index.html` before the app.
- `src/lib/env.ts` reads `window.__OWNSTREAM_ENV__` first. In local `npm run dev` it falls back to `import.meta.env`.
- The website image starts with `docker-entrypoint.sh`. This script writes `dist/env.js` from the container's environment variables, then runs `serve -s dist -l ${PORT:-4173}`.
- `serve.json` marks `env.js` as `no-store` so browsers never cache old settings.
- Since 16 December the script writes the same settings into `index.html` too, in place of the tag that loads `env.js`. Before that, one failed request for `env.js` showed "The website is not set up yet" on a website that was set up. `env.js` stays for the health check of Render.
- One image now works locally, in CI and on Render. These values are public by design (the API URL and the Supabase anon key), so exposing them is safe. The service-role key stays on the server only.

Related corrections:
- The server listens on `process.env.PORT`, which Render sets.
- Database SSL is controlled by `DB_SSL`: `true` for Neon, `false` for the local Docker Postgres.
- The unused `LOCAL_DATABASE_URL` variable was removed.
- The wording "the exact CI image runs in production" was changed to "Render builds from the same Dockerfile". Render builds its own image from that Dockerfile.

## 6. Other fixes

- Added a `telegram_link_codes` table. The submitted schema had a link-code endpoint but no table to store the codes.
- Added `ai_task_waiting_approval` to the `alert_event` enum. The plan already promised a Telegram alert when an agent task waits for approval, but the enum had no value for it.
- Added `agent:log_fetch`. If no browser is open while an agent task runs, its log stays on the host. When the agent page opens later, the browser asks for the log and the host replays it encrypted. Logs never reach the server in readable form.
- The host now starts in AI mode (`devices.current_mode` defaults to `'ai'`), so a newly paired host can answer chat immediately.
- Added WebSocket events for the encrypted relay (`e2e:*`, `chat:*`) and for agent tasks (`agent:*`).
- Added security checklist items for the relay: payloads are never logged or stored, and server logs show only ciphertext.
- Restored proposal section 4.7 (Agent Tasks) and the references, which were lost in the submitted proposal. Tables were rebuilt cleanly.
- Deliverable 2 now marks each requirement as core or bonus. It adds a sequence diagram for AI chat and one for agent tasks, updates the architecture diagram, and includes the Appendix A (entity attributes) that the original referred to but did not include.
- Usability target changed from "start a game in under 10 minutes" to "pair a host and get a first AI reply in under 10 minutes", because AI is the core.

## 7. Changes made while building (Deliverable 3)

- Pairing now needs a host-only secret. `POST /api/host/pairing-code` returns the six digit code and a `pairingSecret`; the host sends the secret as `X-Pairing-Secret` when it polls `GET /api/host/pairing-status/:code`. Without this, anyone who saw the code on screen could collect the device token before the real host. The table gains `pairing_codes.secret_hash`.
- The device token is created when the host collects it, not when the user claims the code, so the plain token is never stored. A row lock makes sure it is handed out exactly once.
- `devices.token_hash` has a unique index, because the device guard looks hosts up by it.
- `DEVICE_TOKEN_PEPPER` is now required at start up.
- Added `GET /api/host/device`, so the host app can check that its saved token still works after a restart.
- The `host:hello` reply lists the IDs of the host's conversations that still exist. A host that was offline when a conversation was deleted removes the local messages of any conversation missing from that list, so `chat:purge` is never lost.
- The server forwards `host:heartbeat` (CPU, GPU, RAM and mode) to the owner's open browser tabs, so the dashboard can show live numbers.
- Socket.IO uses the same CORS rule as the REST API (only `PUBLIC_WEB_URL`) and limits one message to 512 KB.
- `db/supabase_schema.sql` now grants table access on `profiles` explicitly. New Supabase projects do not grant it automatically, so the server got "permission denied" until the grants were added. It also creates any missing profile rows for users who signed up before the file was run.
- Agent tasks run one at a time per host. A task stays `queued` until its host is online in AI mode, then moves to `running` when `agent:run` is sent. If the host goes offline during a task, the task is marked `failed`. `agent:decision` carries `approve`, `reject` or `cancel`.
- The rules engine refuses a session when a stored rule has broken settings, instead of skipping it. `allowed_hours` takes an optional `timezone` (default `Asia/Karachi`), and `block_unknown_network` takes `networks`, a list of IP addresses or ranges.
- Game launch targets are checked by type: `steam://rungameid/ID` for Steam, an Epic launcher link for Epic, a full `.exe` path for exe, and for command one `.exe` in quotes with its options. The host app also checks that a program is in a folder of games.
- Sessions (F5): a request is checked in this order: the PC and game belong to the user (404 otherwise), the access rules (403 with the reason), then the PC must be online and in streaming mode (409 "Switch to streaming mode first"). Only one session can be open per PC at a time; a per-PC database lock makes two requests at the same moment safe.
- A game can be launched only if it is saved for that PC (or for no particular PC) and its launch target passes the launch target check again. The host still checks that the target is in the user's library before starting it.
- `session:request` carries the game's launch details, the stream profile, whether an access rule asks the PC to confirm, and the idle timeout. The PC answers with `session:approve` or `session:reject` (with an optional reason). Either side can send `session:end`; the PC adds its average FPS and latency, which are saved in the history.
- A request nobody answers on the PC within 2 minutes is marked `failed`. Open sessions are marked `failed` when the PC goes offline and when the server restarts. A request refused by an access rule is not saved as a session, but it is written to the audit log as `session.refused`.
- Telegram (F9): `/start CODE` links the chat. A code works once, for 10 minutes; a chat that sends 5 wrong codes in 10 minutes must wait. Only private chats are answered, and only a linked chat gets `/status` and `/stop`. `/stop` asks for `/stop confirm` first. The bot's reply goes back in the webhook response.
- Added `DELETE /api/telegram/link`, so a user can stop alerts without deleting the account. `POST /api/telegram/link-code` also returns a `t.me` link that opens the bot with the code filled in.
- Telegram alerts are off until the user turns each one on in alert rules, and they need a linked chat. A failed send is logged and never affects the action that caused it.
- Audit interceptor: routes marked `@Audited` write one `audit_log` row after a successful call (user, action, record ID, IP; never the request body). Covered: access and alert rule changes, session requests, notes and deletes, device rename, Telegram link codes and unlinking. Pairing, unpairing, account deletion, session start and end, and refused sessions are logged by the services themselves.
- Rate limits per signed-in user (per IP address on routes without login), per minute: 100 for ordinary routes; 5 for `POST /api/host/pairing-code` and `POST /api/telegram/link-code`; 10 for `POST /api/devices/pair` and `POST /api/sessions`; 30 for `GET /api/host/pairing-status/:code` and `GET /api/games/search`; 3 for `DELETE /api/me`; 300 for the Telegram webhook. The health check has none.
- Integration tests (`npm run test:e2e`) run the whole server against a local Postgres built from `db/neon_schema.sql`, with only Supabase login faked. They use a separate `ownstream_e2e` database and refuse to run against any host other than localhost, so they can never touch Neon. CI runs them with a Postgres service container.

## 8. Changes made while building the website, the host app and streaming (December)

**Server**

- Pairing codes expire after 5 minutes, as item 5 of the security checklist says. Before, it was 10.
- Deleting an account disconnects its PC and every open browser tab at once.
- Switching the PC back to AI mode starts the next queued agent task. The time a task waits for an approval does not count towards its time limit.
- The PC can also send `agent:decision`, so a step can be approved at the PC itself, as the mockup shows.
- Added `DELETE /api/host/device`, so the PC can unpair itself. `GET /api/host/device` also returns the name of the owner, which the host app shows.
- Added `e2e:closed`: the server tells the PC when a browser tab with an encrypted channel is gone, so it stops writing an answer that nobody reads.
- Added `rtc:offer`, `rtc:answer` and `rtc:ice`. The browser tab sends the offer. The server checks in the database that the session is active and belongs to the user, and remembers which tab is watching; answers go only to that tab. `GET /api/sessions/:id/ice-servers` gives the STUN and TURN servers to the browser, and the server adds the same list to the offer for the PC.
- The rules for game launch targets moved to `packages/shared`, so the website, the server and the host app check the same thing.

**Encrypted messages**

- `packages/shared/src/secure.ts` describes every message inside the encrypted chat and agent events. The website shows a six digit safety code for each encrypted connection, and the host app shows the same one. Equal codes prove that nobody in between, including the server, replaced a key.
- A reply is sent in numbered pieces with the total at the end, so the website can tell when a piece was lost.
- The host ignores a message that arrives a second time, because every message has its own random IV.

**Website**

- The PC shows the pairing code and the user types it on the website. The mockup had it the other way round; this way a code can only be used by somebody who can see the PC.
- Pictures in an answer are shown as text. A model could otherwise be tricked into leaking a chat through the address of a picture.
- Each user has a separate data cache, so nothing of one account stays visible after another one signs in.

**Host app**

- Chats, agent logs and settings are stored in one SQLite file in the app's own folder. They are deleted when the PC is unpaired or the account is deleted.
- The device token is encrypted with Electron's `safeStorage` (Windows DPAPI). Without it the app refuses to save the token.
- A program that is started by an `exe` path or a command has to be allowed once at the PC. Steam and Epic links are not asked for, because they can only start installed games.
- The agent may not work inside Windows, Program Files, AppData or the app's own folder.

**Streaming (bonus)**

- Result of the capture test in section 10.4 on the Dell XPS 15 7590 (GeForce GTX 1650, 3840 x 2160 screen): the graphics card encodes a 1920 x 1080 picture in about 12 ms (`NVIDIA H.264 Encoder MFT`), which is enough for 60 FPS, and the sound of the PC is captured with it. The limit is the capture: with the 4K screen it reached between 13 and 21 FPS, with other programs running on the PC at the same time. A smaller output size did not make it faster, so the time goes into reading the screen.
- The zero-copy capture of Chromium was tried too. It reached up to 36 FPS in two runs and only 4 and 17 FPS in two others, and the time for one picture in the encoder went up from 12 ms to between 26 ms and 2.2 seconds. A likely reason is that the screen is connected to the Intel graphics and the encoder is on the NVIDIA card; this was not proven. It stays off because it is not reliable.
- The screen of the PC should be set to 1920 x 1080 before playing, which is a quarter of the data to read. This should help, but it is not measured yet. It is measured with real games in SCRUM-103.
- The `quality` message carries the numbers (size, frame rate, bitrate) and not a profile ID, because the PC has no access to the profiles.
- Mouse movement is always relative (Pointer Lock), for games and for the desktop. Input is only sent while the mouse is locked to the picture, and everything that is held down is released when the lock, the focus or the connection is lost.
- A session ends when the browser is silent for 15 seconds, and also when no browser connects within a minute.
- Controllers are not supported. The plan made them optional, and no maintained virtual controller driver was found.
- Pro mode starts only when Sunshine is running on the PC. The first pairing of Moonlight is done at the PC. Ownstream does not know the password of Sunshine, so it does not fill in the PIN, and ending the session does not close Moonlight.

*The points about the 4K screen, zero-copy and the 15 seconds were changed on 17 December, see the last section.*

## New look, and games in the host app (16 Dec 2026)

**Games**

- Games are added, changed and removed only in the host app, by the person at the PC. The website shows the library, starts games and saves favourite, notes and stream quality. Before, a program path was typed on the website, where nobody can see whether the file exists, and somebody with the password could add any program. Now a login alone cannot add one: the server takes new games only with the device token (`/api/host/games`).
- The host app finds the games of Steam, Epic Games and GOG by itself, reads the target of a dropped shortcut, and proposes the matching RAWG entry.
- RAWG has only wide artwork without the name of the game. The server therefore looks up the cover on Steam, through the store links of RAWG or by name, and keeps the RAWG picture only when the game is not sold there (for example Minecraft and Fortnite). The apps then write the name on the picture.
- Games that were saved earlier get their new cover when the library is opened.

**Look**

- Both apps use the same package, `packages/look`: three colour themes, base styles, one font and a 3D room with the PC (three.js). Each theme has one colour for AI mode and one for Play mode, so the mode is visible on every page.
- The 3D picture is drawn only while something moves. It rests on pages for reading, while the window is hidden and during a session, so a game keeps the graphics card. Without a graphics card, with reduced motion or when it is turned off, a still background takes its place and every page works the same.
- The mode was called "streaming mode" in the apps. It is now "Play mode". The value in the messages and in the database is still `streaming`.

**Settings**

- Each app has its own settings page. Choices about a screen (colours, 3D, Enter key, default model, sound) are saved in that browser or on that PC, not on the server.

## Only the game, full screen, and sessions that last (17 Dec 2026)

The first session with a real game showed three problems: the browser controlled the whole PC, the game did not fill the screen, and the session was over after a minute.

**Only the game**

- The host app finds the window of the game and captures only this window and only the sound of this program. A program belongs to the game when the app started it, when one of those programs started it, or when it lies in the folder of the game. This also finds a game that Steam, Epic Games or a launcher opens.
- Every key, click and mouse move is checked before it is carried out: the window in front must belong to the game, and a click must land on it. Otherwise nothing is sent, and the game is brought back to the front. The Windows key, Print Screen, Alt+Tab, Ctrl+Esc and Alt+Esc never reach the PC.
- When in doubt, nothing is shown. A game without a window gives a waiting page and never the desktop. A game whose folder cannot be found is refused.
- This limits what the browser can reach, but it is not a sandbox. The game runs as the user of the PC, and a browser or a chat inside the game can be used like at the PC.
- Sharing the whole desktop is now off and can be turned on only at the PC.
- Windows does not let a normal program send input to a program that runs as administrator. Such a game is shown but does not react.

**Full screen**

- The screen of the PC changes to 1920 x 1080 for the session and goes back afterwards. The change is marked as temporary, so Windows takes it back by itself even when the app crashes. This was tried by killing the process.
- A game in a window loses its frame and is spread over the screen. A window with the name of a launcher or a setup is left alone.
- The pictures now stay on the graphics card from the capture to the encoder. In December this was not reliable for the whole 4K screen. For one window at 1920 x 1080 it reached 59.6 to 60.1 pictures a second in three of three runs, against 33 to 41 without it. `OWNSTREAM_PLAIN_CAPTURE=1` turns it off.

**Sessions that last**

- The log of Windows showed why the session ended after a minute: the memory of the PC was used up (the PC has no page file), and Windows closed programs, the game with them. The app cannot make memory. It now warns before and during the game, and the session page names this reason.
- The search found a second cause that would have hit sooner or later. Any short break between the PC and the server ended the session on both sides. The picture goes straight from the PC to the browser, so a session now goes on for up to a minute without the server. After a reconnect the PC names the session that still runs.
- The browser may be silent for a minute instead of 15 seconds. The first connection may take three minutes, because a big game needs time to start.
- A session ends when the game is closed, also for Steam and Epic games. The reason of every end is saved in the history.

**Player**

- The player shows only the picture, as on a video site. The controls lie on top of it and go away while nobody moves the mouse.

## Games only, Ollama by itself, and the five backend terms (20 Dec 2026)

Testing the installed host app 0.2.1 showed that it still behaved like a remote desktop: it did not have the work of
17 December yet. The same game could be added twice, there was no quick way to remove one, and Mafia started in a small
window. The course also asks for five terms: JWT, load balancing, Redis, Bloom filter and endpoints.

**Only games, never the desktop**

- Sharing the whole desktop is gone, not only switched off. The website has no button for it, the server refuses a session
  without a game (400, "Ownstream shares only games, never the desktop of the PC"), and the host app refuses one too.
- Pro mode (Sunshine and Moonlight) is gone, because Moonlight always shows the whole screen. Old stream profiles and
  sessions that say `pro` are played in the browser. The value stays in the database so old rows still read.
- Decision: one rule in three places (website, server, PC). Each of them alone would be enough today, but the PC must not
  trust the server, and the server must not trust the website.

**Games**

- A game can be added once. The server compares the launch target (ignoring case) and the game of the search (RAWG ID)
  with the games of the PC and with the games saved for "any PC", which is where the duplicate came from: a game stayed
  behind with no PC after unpairing and pairing again. The host app checks the launch target before it asks the server.
- Every cover in the library of the host app has a remove button (X) in its corner, with a question before it removes.
- Mafia: Definitive Edition keeps its screen settings in `Documents\My Games\Mafia Definitive Edition\Saves\videoconfig.cfg`.
  Its format is not documented, so it was found by trying: the 3rd and 4th numbers are the size and the 5th is full screen.
  `1920 1080` with full screen set gives a window without a frame over the whole screen, which can be captured. The old
  file is kept next to it as `videoconfig.cfg.ownstream-backup`.

**AI mode starts Ollama**

- When the PC switches to AI mode and Ollama is installed but not running, the host app starts `ollama serve` itself
  (hidden, with `OLLAMA_HOST` of its settings) and waits up to 30 seconds for it. When the PC switches to Play mode, it ends
  the Ollama it started, so the game gets the memory. An Ollama that the user started is left alone.
- Tried on the gaming laptop: found in `D:\Ollama\App`, ready with the model after 6.2 seconds, and no Ollama process left
  after Play mode.

**The five backend terms**

| Term | What Ownstream does | Where |
|---|---|---|
| Endpoints | 54 REST endpoints, shown and tried out in Swagger UI at `/api/docs`, the OpenAPI document at `/api/docs-json`, and `docs/API_ENDPOINTS.md` made from it, with the Socket.IO events | `apps/server/src/common/api-docs.ts`, `apps/server/scripts/api-endpoints.mjs` |
| JWT | The website's Supabase tokens (ES256) are now checked by the server itself with the public keys of Supabase, instead of asking Supabase for each new token. The host app gets its own JWT for 15 minutes (HS256) from `POST /api/host/token`; of the REST routes only this one still gets the long pairing token, like a refresh token (the realtime connection still signs in with it in `host:hello`). The JWT code is our own, on `node:crypto`, so every check can be explained | `apps/server/src/auth/jwt.ts`, `supabase-jwt.service.ts`, `devices/device-access-tokens.service.ts`, `apps/host/src/core/server-api.ts` |
| Bloom filter | A JWT cannot be taken back, so removed PCs and deleted accounts go on a revocation list. A Bloom filter answers first; "surely not revoked" needs no lookup. Sized for 10 000 entries at 0.1 % false positives: m = -n ln p / (ln 2)^2 = 143 776 bits (18 KB) and k = (m/n) ln 2 = 10 hash functions, made by double hashing from one SHA-256 | `apps/server/src/cluster/bloom-filter.ts`, `revocation-list.service.ts` |
| Redis | Several copies of the server share their state through Redis: which copy is alive, which PC is on which copy, open chat channels, stream pairs, revoked tokens, and the rate-limit counts (one Lua script, so two copies cannot both let a request over the limit through). The Socket.IO Redis adapter passes events between the copies. Without `REDIS_URL` the server is one copy and keeps all this in memory | `apps/server/src/cluster/`, `common/socket-io.adapter.ts`, `realtime/host-registry.service.ts` |
| Load balancing | `docker-compose.yml` runs two copies behind nginx with `least_conn`, WebSocket upgrade headers, shared counts between the nginx workers (`zone`), and the next copy when one fails. Every answer says which copy gave it (`X-Served-By`) | `deploy/nginx/nginx.conf`, `docker-compose.yml` |

Decisions:

- Least connections instead of round robin, because a stream keeps one WebSocket open for hours.
- No sticky sessions: both apps use WebSocket only, so a connection never moves, and the shared state is in Redis.
- Redis is a helper, not a must. When it is down, every copy goes on alone and answers in the same time (tried by
  stopping Redis); `/api/health` says `redis: down` and `/api/health/ready` answers 503. This was not so at first: the
  test showed that every request waited more than 10 seconds for Redis, so commands now fail after 2 seconds and are not
  sent at all while Redis is not connected.
- The live server on the free Render plan is one copy. `render.yaml` adds a free Render Key Value (Redis) for it, so the
  same code path runs live. Two copies on Render would need a paid plan, so the load balancer is shown with Docker.
- Known limit: without Redis (the live server until the Key Value is added) the revocation list lives only in memory.
  If the server restarts within 15 minutes after a PC was removed, a JWT of that PC works again until it ends by itself.
  The pairing token itself is deleted, so the PC cannot get a new JWT.
- Tried with Docker: requests alternate between server1 and server2 (20 and 20 of 40 at once); with server2 stopped all
  go to server1 without an error; 5 pairing codes a minute are allowed in total, not per copy; a PC removed on server1
  has its JWT refused on server2 at once.

## The last gaps, and version 1.0.0 (27 December 2026)

The proposal, the design document and the plan were compared with the code once more.

**Cut from the scope**

- **Fortnite** (a stretch goal of the proposal): not tried. It is the first item on the cut list of the plan.
- **Pro mode** with Sunshine and Moonlight (bonus): it was built and then removed on 20 December, because Moonlight always shows
  the whole desktop, and Ownstream shares only games.

**Added**

| What | How | Where |
|---|---|---|
| Account history (FR-10) | `GET /api/audit-log` gives the own entries, newest first, in pages (`before`, `limit` up to 100). The page **Account history** turns each action into a sentence | `apps/server/src/audit/`, `apps/web/src/features/history/` |
| Refused steps of the agent in the audit log (FR-10) | The PC sends `agent:refused` with only the kind of refusal: a tool that is not allowed, or a path outside of the folder. The text of the step stays encrypted between the browser and the PC, so the server never learns the file name | `agent-runner.ts`, `agent-tasks.gateway.ts` |
| Warning when the PC is under heavy load (proposal 2.7) | Three heartbeats in a row over 90 % processor, 90 % memory, or 95 % graphics card. The graphics card counts only in AI mode, because a game should use all of it | `packages/shared/src/load.ts` |
| Warning before a session that whoever is signed in can control the games | Was lost on 20 December together with desktop sharing, and is back | `StartSessionDialog.tsx` |
| Controller in the player (bonus) | The browser turns the controller into the keys and mouse movements that the PC already accepts. A real virtual controller on the PC would need a driver there | `apps/web/src/features/player/gamepad.ts` |

**Added after 1.0.0: the admin**

| What | How | Where |
|---|---|---|
| Admin role | `app_metadata.role = "admin"` of the Supabase user, set with `scripts/make-admin.mjs`. Only the service role key can write it. It is not in `profiles` or `user_metadata`, because every user can change those of the own account and could become an admin | `apps/server/scripts/make-admin.mjs` |
| Admin page | `GET /api/admin/accounts`: every account, when it was made and last used, and how many PCs, games and sessions it has saved. The server asks Supabase for the role on every request, so an admin who loses it is out at once | `apps/server/src/admin/`, `apps/web/src/features/admin/` |

Sign up now takes only Google addresses and asks for a code from an email:

| What | How | Where |
|---|---|---|
| Google addresses only | A function that Supabase calls before it makes a user. The website alone could not enforce it, because everybody can call Supabase directly with the public key. Allowed are Gmail and `students.au.edu.pk`, whose mail is kept by Google. `au.edu.pk` is kept by Microsoft and is refused | `only_google_addresses` in `db/supabase_schema.sql` |
| Code by email | The code proves that the address exists and belongs to the person. Before, new accounts were accepted without any email. A code and not a link, because mail programs open links to check them, which uses them up | `apps/web/src/features/auth/ConfirmEmail.tsx` |

The admin can only look. Chats, tasks, names of games and PCs, and IP addresses are not shown, because the promise of Ownstream is
that they are private.

The agent was tried on many small tasks with the real model, and often failed although every automatic test passed:

| What | How | Where |
|---|---|---|
| One fixed folder | Before, a task could name any folder that was not a system folder. Now it is `D:\OWNSTREAM-LINKWORK`, written in the program, so that nobody who is signed in can point the agent somewhere else | `packages/shared/src/agent-folder.ts`, `workspace.ts` |
| Only built-in scripts | Before, the owner could register any `.ps1` or `.exe` file. A script can reach the whole PC whatever folder it starts in, and a list of forbidden commands is easy to get around. So the scripts are part of the app now, and none runs with administrator rights | `scripts.ts`, `elevation.ts` |
| The model finds the files | Our own instructions had `notes/today.md` as an example, and the model looked for that folder. It now gets the real names | `agent-runner.ts` |
| Reads everything it needs | When files were left out, the model is told their names once, together with the task. Without the task it answered about the last file it read | `agent-runner.ts` |
| Files give no orders | A name of a note or script that appears only inside a file and not in the task is refused | `agent-runner.ts` |
| No placeholder or made-up notes | A note cannot be written when no file could be read. When a note leaves out files that were read, the model is asked once more for the plain text | `grounding.ts` |
| **Done** means done | A task that only looked around was "Done". Now it is **Failed** unless it did what was ticked | `agent-task.ts` |

The website can start games and no other app on the PC. Ollama is started by the host app itself, and the script of the agent runs only
after a yes:

| What | How | Where |
|---|---|---|
| A program must be in a folder of games | Before, any `.exe` or command line could be saved as a "game". A list of forbidden programs can never be complete, so it is the other way round: only what Steam, Epic Games and GOG installed, folders called Games, and folders added in the host app. Links are followed. It is checked when a game is added and again at every start, so an old entry gets no exception | `apps/host/src/core/games/only-games.ts` |
| No whole drive as a game folder | It would let every program through. The same goes for Windows, `Program Files` itself and the user folder | `canHoldGames` in the same file |
| No free command lines, `.bat`, `.cmd` or Epic shortcut files | Each of them can start anything. A game with options is still possible, without the characters that start a second command | `packages/shared/src/launch-target.ts` |
| Other programs are not closed | Closing them could lose unsaved work of the person at the PC. Keys and clicks of the website already reach only the window of the game | `apps/host/src/stream/game-input.ts` |
| What a game opens is not the game | Before, every program that the game started counted as the game, so a browser behind a "visit our site" button was shown and could be used from the website. Now it must be in a folder of games too | `apps/host/src/core/game-watch.ts` |
| No overlay of Steam | Shift is let go before Tab, because both together open the overlay, which has a web browser. Another key combination, set in Steam, is not known to the app | `apps/host/src/stream/game-input.ts` |

**Known limit:** the app cannot know whether an `.exe` in a folder of games really is a game. The person at the PC decides what is
put there and which folders are added. Steam sells a few programs that are not games, and those can be added too.

**Known limit of the agent:** text inside a file can still make this small model ask for a step that nobody wanted. The step stays
inside the folder and needs a yes, so the person has to read what is asked.

**Fixed:** a question could be sent without the persona that was chosen just before. The website library passes news to the page
with a timer of 0 ms, and a very fast click came first. The news is now passed on at once (`apps/web/src/api/hooks.ts`).

**Fixed:** a game that was added on the PC while the website was still loading its list did not appear until the next reload. The
website library used the first request again, whose answer was older. The list is now loaded once more (`apps/web/src/api/hooks.ts`).

**Fixed:** behind Render the server saw the address of a proxy instead of the visitor. It trusted exactly one proxy, but there are
more, and Render does not document how many. It now recognises the proxies by their address: private networks and the published
ranges of Cloudflare (`apps/server/src/common/client-address.ts`). An address that a visitor writes into the header is ignored.
Entries that were saved before keep the wrong address.

**Fixed:** broken input, such as an empty value in a required field, a character PostgreSQL cannot store or a body that is too large,
was refused with "Internal server error". It now gets a 400, 413 or 415 with a message (`all-exceptions.filter.ts`). Found in the audit
of 28 December, together with 253 tries of SQL injection, of which none worked.

**Chat: scroll bar, copying and files (28 December)**

- On a computer the chat fills the window and the messages scroll inside it. Before, the whole page grew with the answer.
- Files are made in the browser (`apps/web/src/features/chat/files`), because the server must not read a chat. An answer is read as
  Markdown and written as Word (`docx`), PDF (`pdfmake`), text or HTML. The two libraries are only loaded when somebody needs them.
- When a question asks for a file, the browser adds a note to the instructions of the persona, so that the model writes the content and
  not a program that makes a file. The host app did not change.
- A file is always saved and never opened on our address. A web page from the model could otherwise reach the login. Pictures in a
  normal answer become text, because their address could carry words of the chat to another website.
- The font in our PDFs has no Urdu or Arabic letters. The website then says so and offers Word.

**A lock for the PC (28 December, host app 1.2.0)**

- We compared the lock of Windows with one of our own and measured both (`TESTING.md`). Under Win+L the AI goes on, but the picture of
  the game stops within a second and no input arrives, so we built our own.
- One window for each screen covers everything. The stream captures only the window of the game, so the lock is never in the picture.
- A small program (`apps/host/src/lock/guard.ts`) asks Windows for every key and mouse event. Input of the website carries a mark and
  passes; everything else is kept back while a game runs. It is a program of its own, because Windows drops a guard that answers
  slowly, and because Windows gives the keyboard back by itself when it ends.
- The password goes through a new route, `POST /api/host/password-check`, to Supabase. After the first time the PC knows a hash of it, so
  nobody is locked out when the server sleeps or the internet is gone.
- Nothing in Windows itself is changed, for example the Task Manager is not turned off. A crash of the app could otherwise leave the PC
  like that. Ctrl+Alt+Del cannot be kept back by any program. When the Task Manager comes to the front, or the app ends while the PC
  is locked, the guard calls the lock of Windows. That stops a running stream, which is better than an open PC.

**The game closes with its session (28 December, host app 1.3.0)**

- Until now a session only stopped the picture and the controls, and the game went on. It kept the memory and the graphics card, which
  the AI needs, and anybody at the PC could play on.
- `GameWatch.closeGame` posts `WM_CLOSE` to every window of the game. After 15 seconds it ends the programs of the game that are left.
  Only the game itself is closed: never a program that ran before the session, and never a browser that the game opened.
- The server hears about the end at once. The next session and the switch to AI mode wait until the game is gone, 22 seconds at most for
  the switch.
- Steam may still be starting a game when its session is already over, so the app waits 30 seconds for it and closes it then.
- Quitting the app leaves the game open, because then somebody is at the PC.
- The website asks before it ends a running session, because progress that is not saved can be lost.

**Known limits**

- A PC without a page file cannot run a big game next to other big programs. Windows closes the game when the memory is full;
  the app warns about it and shows the reason.
- Game streams on the live website need a relay when the networks block direct connections. Two sessions of 27 and 28 December never
  connected: the browser was on another network than the PC, and no relay was used. The server can now use the relay of Cloudflare
  (`ice-servers.ts`, `DEPLOYMENT.md`, part 2c). It starts to work when the key is set on Render, which `/api/health` shows as
  `relay: ready`. Until a stream went through it on the live website, only the stand-in relay is tested. Chat and agent tasks never
  needed one.
