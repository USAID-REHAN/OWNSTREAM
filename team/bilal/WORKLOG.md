# Work Log: M. Bilal (241914)

One entry per working day: what was done, which Jira cards, and which commits or files.
Add each entry yourself and push it from your own GitHub account.

## Mon 23 Nov 2026

- Stream profiles CRUD module (`/api/stream-profiles`) with the three default presets (1080p 60, 720p 60, 720p 30), database limit checks and unit tests (SCRUM-35).
- Jira cards: SCRUM-35

## Tue 24 Nov 2026

- Created the Neon project (ownstream, Singapore) with main and dev branches and ran `db/neon_schema.sql` on both (SCRUM-26).
- Created the Supabase project, ran `db/supabase_schema.sql`, added two test users and ran the profiles grant fix (SCRUM-27).
- Got the RAWG API key, created the Telegram bot with BotFather and made the Render account (SCRUM-28). Sent the keys to Usaid through a secure link.
- Personas CRUD module (`/api/personas`) with unit tests (SCRUM-42).
- The three starter personas (Study helper, Code reviewer, Plain language explainer), created once per user on first use (SCRUM-43).
- Postman collection with 21 requests for login, F1, F2, F4, F6 and F7, in `docs/postman` (SCRUM-36, SCRUM-44).
- Jira cards: SCRUM-26, 27, 28, 36, 42, 43, 44

## Wed 25 Nov 2026

- Access rules CRUD (`/api/access-rules`): allowed hours, approval, idle timeout and known networks, one rule of each type, settings checked with the same function the rules engine uses (SCRUM-47).
- Alert rules CRUD (`/api/alert-rules`): turn Telegram alerts on or off per event, one per event (SCRUM-52).
- Unit tests for both, and a live check against Neon showing the rules engine refusing a session outside the allowed hours.
- Postman collection now covers F3 Games, F8 Agent tasks, F9 Alert rules and F10 Access rules too (46 requests). Ran all of them against the local server, and added a table of expected replies to `docs/postman/README.md` (SCRUM-53).
- Jira cards: SCRUM-47, 52, 53

## Thu 26 Nov 2026

- Rewrote the README: how to run the backend (Node and Docker), every environment variable, the full endpoint list, realtime events, rate limits, tests and Telegram setup (SCRUM-61).
- Jira cards: SCRUM-61

## Fri 27 Nov 2026

- Added the F5 Sessions and F9 Telegram requests to the Postman collection (54 requests now) and ran all of them against the server, with a test PC approving the session (SCRUM-53).
- Jira upkeep: `docs/JIRA_COMMIT_MAP.md` links every Sprint 1 card to its commits, or says where the evidence is for hands-on tasks (SCRUM-64).
- Work log for Deliverable 3 (SCRUM-65).
- Put the server on Render (https://ownstream-server.onrender.com) with the Neon database, registered the Telegram webhook with its secret, linked my Telegram and turned on four alerts. A test PC triggered all four (PC online, session started, stream ended, PC offline) and each reached my phone (SCRUM-87 server part, SCRUM-88).
- Ran the backend with `docker compose` on my own PC: both containers start and Postgres reports healthy (SCRUM-62).
- Database screenshots: the Neon tables, rows of `audit_log`, the `devices` columns (the device token is kept only as a hash), and the Supabase users and profiles (SCRUM-60). They go in the final zip.
- Jira cards: SCRUM-53, 60, 62, 64, 65, 88

## Sun 29 Nov 2026

- Security tests with two accounts (SCRUM-59): a Postman collection, `docs/postman/Ownstream_Security_Tests.postman_collection.json`, where every request checks its own reply. Ran it with Newman against the Render server: 20 requests, 27 checks, none failed.
  - T03: a pairing code claimed by User 1 gives 404 to User 2.
  - T04: a code tried after 11 minutes gives 404.
  - T16: User 2 cannot see, edit or delete User 1's game (404), and User 1's game is unchanged.
  - T17: the sixth pairing code request in a minute gets 429.
- No bugs found, so no bug reports were needed. The report screenshots go in the final zip.
- Jira cards: SCRUM-59

## Sat 12 Dec 2026

- Website: login, register and password pages (SCRUM-71), devices and pairing (SCRUM-72), game library with RAWG search (SCRUM-73), stream profiles and session history (SCRUM-74), alerts, access rules and Telegram linking (SCRUM-75), settings and delete account (SCRUM-76).
- Postman: the new requests for the PC's own unpair button and for the stream servers, 58 requests now.
- User guide with pictures in `docs/USER_GUIDE.md` (SCRUM-94, the report is still open).
- The Telegram commands `/status` and `/stop` came with SCRUM-54 and have unit tests (SCRUM-102).
- Still to do by hand: Render and Supabase settings (SCRUM-87), the installer on a clean Windows user (SCRUM-84), a classmate's test (SCRUM-91), Pro mode and games (SCRUM-98, 103), the video and the rehearsals (SCRUM-95, 96).
- Jira cards: SCRUM-71 to 76, 94, 102

## Deliverable 3 summary

| Card | What |
|---|---|
| SCRUM-26, 27, 28 | Neon and Supabase projects with the schemas, test users, RAWG key, Telegram bot, Render account |
| SCRUM-35 | Stream profiles module with three default presets |
| SCRUM-42, 43 | Personas module and the three starter personas |
| SCRUM-36, 44, 53 | Postman collection: 54 requests for every module, with a README of expected replies |
| SCRUM-47 | Access rules module, checked with the same rules the session check uses |
| SCRUM-52 | Alert rules module |
| SCRUM-61 | README: how to run, settings, endpoints and tests |
| SCRUM-59 | Security tests with two accounts (T03, T04, T16, T17), all passing on the Render server |
| SCRUM-60, 62 | Database screenshots, Docker on a second PC |
| SCRUM-64, 65 | Jira upkeep and this work log |

## Entry template

```
## <Day> <date> Nov 2026

- What I did:
- Jira cards:
- Commits or files:
```
