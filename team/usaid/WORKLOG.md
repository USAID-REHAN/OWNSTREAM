# Work Log: M. Usaidullah Rehan (241815)

One entry per working day: what was done, which Jira cards, and which commits.

## Sun 22 Nov 2026

- Updated the proposal, implementation plan and design document to version 3 (SCRUM-23).
- Set up the monorepo: npm workspaces, TypeScript, ESLint, EditorConfig and the GitHub Actions CI workflow (SCRUM-24).
- Wrote the shared package: enums, realtime event names and the end to end encryption module with unit tests (SCRUM-39).
- Wrote the Neon and Supabase database schemas in `db/`.
- Wrote the server foundation: config validation, database connection, health check and security middleware (SCRUM-29), the Supabase token guard with a 60 second cache (SCRUM-30) and the profile endpoints (SCRUM-31).
- Created the whole-project Jira backlog and the Deliverable 3 sprint.

## Mon 23 Nov 2026

- Installed Docker Desktop with the WSL 2 backend and tested it.
- Moved Sunday's open Jira cards to Monday.
- Pushed Sunday's work to GitHub: monorepo setup, shared package and database schemas, server foundation.
- Added the team work log folders.

## Tue 24 Nov 2026

- Device token hashing with HMAC-SHA-256 and the server pepper, the device guard (`Authorization: Device <token>`) and `GET /api/host/device` (SCRUM-33).
- Pairing endpoints: `POST /api/host/pairing-code`, `GET /api/host/pairing-status/:code` and `POST /api/devices/pair`, with 10 minute codes, a host-only pairing secret, a one-time token handout and rate limits (SCRUM-32).
- Device list, rename and unpair: `GET`, `PATCH` and `DELETE /api/devices` (SCRUM-34). Unpairing revokes the token at once and tells the realtime gateway.
- Schema: `pairing_codes.secret_hash` and a unique index on `devices.token_hash`.
- Tested the full pairing flow against a local Postgres in Docker, including two polls at the same moment.
- Realtime gateway on `/realtime` (SCRUM-37): `host:hello` with the device token, `viewer:hello` with the Supabase token, heartbeats, `host:online` and `host:offline`, `mode:set` and `mode:changed`. Sockets that do not say hello within 10 seconds are closed.
- Offline check every 30 seconds: hosts with no heartbeat for 45 seconds are marked offline and their socket is closed (SCRUM-38).
- Encrypted relay (SCRUM-40): `e2e:hello` and `e2e:welcome`, then `chat:*` and `agent:step` forwarded unchanged and only between the owner's browser tab and their host. Channels close when either side leaves or the host leaves AI mode. Attempts on someone else's host go to the audit log.
- Conversations CRUD with metadata only, and `chat:purge` to the host when a conversation is deleted (SCRUM-41).
- Tested with real Socket.IO clients (host plus two users) and live against Postgres in Docker.
- Connected the server to the real Neon and Supabase projects; fixed the Supabase `profiles` grants; all 28 live checks pass.

## Wed 25 Nov 2026

- Games CRUD at `/api/games` with filters (title, favourite, genre, host) and launch target checks for steam, epic, exe and command (SCRUM-50).
- RAWG client: `GET /api/games/search` through the server, game details copied once when a game is added, results cached, and a manual fallback when RAWG is down (SCRUM-49).
- Agent tasks at `/api/agent-tasks` with the status flow queued, running, waiting_approval, done, failed and cancelled. Tasks are sent to the host one at a time when it is online in AI mode; unsafe workspace folders are refused (SCRUM-45).
- Approval flow: `agent:approval` from the host, approve, reject or cancel with `PATCH`, `agent:decision` to the host and `agent:finished` with the summary saved in Neon (SCRUM-46).
- Rules engine for session requests: allowed hours in the user's time zone, known networks, approval and idle timeout; broken rules refuse the session (SCRUM-48).
- 22 live checks against the real Neon, Supabase and RAWG pass, including the full approval flow with a paired host.

## Thu 26 Nov 2026

- Session control plane at `/api/sessions` (SCRUM-51): request with ownership, access rules and PC state checks, `session:request` to the PC with the game to launch, approve, reject and end over Socket.IO, history with length, averages and notes. One open session per PC; unanswered requests time out after 2 minutes.
- Telegram (SCRUM-54): link codes, the webhook with the secret header check, `/start`, `/status`, `/stop` and `/help`, and the alert sender for PC offline and online, new session, stream ended and AI task finished or waiting.
- Audit interceptor for rule changes, sessions, device rename and Telegram linking (SCRUM-55).
- Per-route rate limits for sessions, Telegram link codes, the webhook and account deletion, with abuse tests (SCRUM-56).
- Integration tests with Supertest against a real Postgres, and a CI job that runs them (SCRUM-57).
- Checked the Dockerfile, docker-compose.yml and render.yaml: the image builds, the container starts and answers the health check with the database up (SCRUM-58).
- 31 live checks against the real Neon and Supabase with a fake PC on the socket: 30 pass. The one left needs Telegram's API, which the home network blocks; it will be checked on Render.
- Jira cards: SCRUM-51, 54, 55, 56, 57, 58

## Fri 27 Nov 2026

- Deliverable 3 summary in `docs/DELIVERABLE_3.md`: what was asked and where it is, pushes per day, modules, security, tests and what comes next (SCRUM-63).
- The integration tests now say how to start the local Postgres when they cannot reach it (SCRUM-57).
- Ran every test again before packaging: 214 unit tests and 13 integration tests pass.
- Checked that a zip built from the repository holds no keys and no `node_modules`. The instructor wants the whole project submitted together at the end of December, so the zip is built then (SCRUM-63).
- Jira cards: SCRUM-63

## Sat 12 Dec 2026

- Planned the rest of the project in `docs/BUILD_PLAN.md`, with Sprint 2 (website, host app, AI) and Sprint 3 (streaming, tests, submission) on the Jira board.
- Shared package: the messages inside the encrypted chat and agent events, launch targets, and the messages of the built in stream.
- Backend gaps: pairing codes last 5 minutes, a deleted account disconnects its PC and its browser tabs at once, a queued agent task starts when the PC returns to AI mode, the PC can answer an approval too, the PC hears when a browser tab is closed, and the connection setup of the stream is relayed for the owner of an active session.
- Website: app shell, API and realtime clients, encrypted connection with a safety code (SCRUM-66), runtime settings and Docker image (SCRUM-67), AI chat (SCRUM-68), agent tasks (SCRUM-69), dashboard (SCRUM-70).
- Windows host app: window, tray, pairing and encrypted token (SCRUM-77), realtime client with readings (SCRUM-78), Ollama and the two modes (SCRUM-79), encrypted chat (SCRUM-80), agent with approvals (SCRUM-81), game launcher and Pause sharing (SCRUM-82).
- Bonus: Pro mode with Sunshine (SCRUM-97), built in video (SCRUM-99), sound, keyboard and mouse (SCRUM-100), quality change and statistics (SCRUM-101). The stream works, but a 4K screen is captured at only 13 to 21 pictures a second.
- CI with system tests and both Docker images (SCRUM-85), installer workflow (SCRUM-86), security checklist (SCRUM-90), demo script (SCRUM-93).
- Tests: 29 shared, 225 server, 14 integration, 57 website, 184 host app, 15 system and 5 stream tests pass.
- Jira cards: SCRUM-66 to 70, 77 to 82, 85, 86, 90, 93, 97, 99, 100, 101, 104

## Wed 16 Dec 2026

- Games are now added only in the host app: it finds the installed games of Steam, Epic Games and GOG, takes a dropped game or shortcut, and looks up name and details (SCRUM-82). The server takes new games only from the paired PC (SCRUM-50).
- Real covers with the name of the game: RAWG has only wide pictures, so the server looks up the cover on Steam (SCRUM-49).
- New look for the website and the host app in a shared package, `packages/look`: the 3D PC, three colour themes, and another colour in Play mode (SCRUM-70, SCRUM-77).
- New game shelf (SCRUM-73) and settings pages in both apps: colours, 3D picture, defaults for chat and playing, notifications, what the PC does after the start, who may reach it (SCRUM-76).
- Tests: 29 shared, 234 server, 15 integration, 66 website, 209 host app, 15 system and 5 stream tests pass (SCRUM-85). New pictures and text in the guides (SCRUM-94).
- New icon in the colours of the theme for the host app, the icon next to the clock and the website: a ring of light with a PC fan (SCRUM-77). Host app 0.2.1.
- Fixed: the live website showed "The website is not set up yet" when its settings file did not load. The settings now stand in the page itself (SCRUM-67).
- Jira cards: SCRUM-49, 50, 67, 70, 73, 76, 77, 82, 85, 94

## Thu 17 Dec 2026

- First session with a real game, and three problems: the browser controlled the whole PC, the game was in a window, and the session ended after a minute.
- The stream now shows only the window of the game and plays only its sound. Keys and clicks reach the PC only while the game is in front. Sharing the whole desktop has to be allowed at the PC (SCRUM-99, SCRUM-100).
- The screen changes to 1920 x 1080 while somebody plays and back afterwards, and the game fills it. The stand-in game reaches 48 to 59 pictures a second instead of 13 to 21 (SCRUM-99).
- The session ended because Windows had no memory left and closed the game. The app now warns about it and shows the reason. A short break of the connection to the server no longer ends a session (SCRUM-51, SCRUM-82).
- New player on the website with the controls on top of the picture (SCRUM-101).
- Tests: 30 shared, 240 server, 15 integration, 69 website, 237 host app, 15 system and 8 stream tests pass. Guides updated (SCRUM-94). A long test with a real game is still open (SCRUM-103).
- Jira cards: SCRUM-51, 82, 94, 99, 100, 101, 103

## Sun 20 Dec 2026

- The installed host app 0.2.1 did not have the work of 17 December yet, so it still acted like a remote desktop. That work is now committed, and the rest of the remote desktop is gone: sharing the whole desktop and Pro mode (Sunshine and Moonlight) were removed from the website, the server and the host app. A session always starts one game (SCRUM-97, SCRUM-99).
- A game can be added only once, and every game in the host app has a remove button. The duplicate on the live site came from a game that stayed behind "for any PC" after pairing again (SCRUM-82).
- Mafia: Definitive Edition starts in full screen without a frame, from its own settings file; the old file is kept as a backup (SCRUM-82).
- AI mode starts Ollama by itself and Play mode ends it again, so nobody has to start it on the gaming PC (SCRUM-79).
- The five backend terms the course asks for: own JWT code (Supabase ES256 and a 15-minute host JWT with HS256), a Bloom filter in front of the revocation list, Redis for the shared state of several server copies and the rate limits, nginx load balancing with two copies in Docker, and the endpoints in Swagger UI and `docs/API_ENDPOINTS.md`.
- Tried with Docker: requests alternate between the copies, one copy can stop, the rate limit counts for both, a removed PC is refused on the other copy at once, and the server keeps working while Redis is down (that test found a 10-second wait, now fixed).
- Tests: 30 shared, 274 server, 16 integration, 69 website, 245 host app and 15 system tests pass. Guides, demo script and test results updated (SCRUM-93, SCRUM-94).

## Sun 27 Dec 2026

- Compared the proposal, the design document and the plan with the code. Fortnite and Pro mode are cut from the scope.
- Added what was still missing: the page Account history with `GET /api/audit-log`, refused steps of the agent in the audit log, a warning when the PC is under heavy load, the warning before a session, and a controller in the player.
- Fixed the rare case where a question was sent without the persona chosen just before.
- Mafia: Definitive Edition ran for 5 minutes through the whole system at 1920 x 1080 with sound, 31.9 pictures a second on average (SCRUM-103). Measured in its 3D menu; the PC has too little free memory to load a mission.
- Tried again: load balancer and Redis with Docker, the stream through a relay, and waking after sleep (simulated).
- New system test for Telegram: linking, `/status`, `/stop` and the offline alert, with a stand-in for Telegram (SCRUM-102).
- Added a CI job that installs, opens and removes the packaged app on a clean Windows (SCRUM-84).
- Final report, backup video of the demonstration, guides and test results updated (SCRUM-93, 94, 95).
- Audit of the live site: the server now finds the real address of a visitor behind the proxies of Render (history, rate limits, rule for known networks).
- Tests: 34 shared, 280 server, 17 integration, 82 website, 246 host app, 19 system and 8 stream tests pass.
