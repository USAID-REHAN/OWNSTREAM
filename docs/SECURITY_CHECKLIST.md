# Security checklist

The 24 checks of the Implementation Plan (section 14), how each one is met, and how it was checked.

| # | Check | How it is met | Checked by |
|---|---|---|---|
| 1 | Every Neon query filters by the logged in user | Every service takes the user ID from the verified login and uses it in the `where` of each query. The only exception is the list of accounts for the admin (25), which returns only counts | Code review, unit tests of every service |
| 2 | A user cannot reach another user's record | Another user's ID answers 404, the same as an unknown one | `security.e2e-spec.ts` with two accounts |
| 3 | The Supabase service role key exists only on the server | It is read in `apps/server/src/config`; the website and the host app have no variable for it | Search in both builds |
| 4 | Device tokens are random, long and stored as a hash | 32 random bytes, stored as HMAC-SHA-256 with a secret pepper | `device-token` tests, system test |
| 5 | Pairing codes expire in 5 minutes, work once and are rate limited | 5 minute limit, a row lock on collection, 5 codes and 10 claims per minute | `pairing.service.spec.ts`, `rate-limits.e2e-spec.ts`, T03 |
| 6 | Unpairing revokes access at once | The token row is deleted and the socket is closed in the same call | `security.e2e-spec.ts`, `realtime.gateway.spec.ts`, T18 |
| 7 | Realtime events are checked for ownership | Every event uses the identity of the socket, and ownership is read from the database | `realtime.gateway.spec.ts`, `rtc.gateway.spec.ts` |
| 8 | CORS allows only the website | One origin from `PUBLIC_WEB_URL`, for REST and Socket.IO. Every request also needs a token in its header, never a cookie | System test, against the started server |
| 9 | Helmet, validation and throttling are on | Set globally in `main.ts` and `app.module.ts` | System test (headers), `security.e2e-spec.ts` (validation), `rate-limits.e2e-spec.ts` |
| 10 | No secrets in Git history | `.env` files are ignored | Search of the full history (see `TESTING.md`) |
| 11 | The host app stores its token with safeStorage | `apps/host/src/main/safe-storage-vault.ts`; it refuses to save without encryption | Host app run, file on disk is not readable |
| 12 | Ollama listens only on 127.0.0.1 | Default of Ollama; the host app refuses any other address | `config.test.ts` |
| 13 | Agent tools cannot leave the folder | There is one fixed folder, `D:\OWNSTREAM-LINKWORK`, checked by the server and again by the PC. The real path of every file is checked, also through links, and also when the folder itself is replaced by a link | `agent-folder.test.ts`, `agent-files.test.ts`, `agent.test.ts`, T13 |
| 14 | Pause sharing works | Pausing ends the session, closes the chats and disconnects the PC | `mode.test.ts` |
| 15 | The Telegram webhook checks the secret header | Constant time comparison; a wrong one gets 401 | `telegram.service.spec.ts`, `security.e2e-spec.ts`, live check in November |
| 16 | The audit log records the important actions, and the user can read it | Pairing, unpairing, sessions, rule changes, refused access, Telegram linking, account deletion, and what was approved, turned down or refused in an agent task. The page **Account history** shows only the entries of the own account | `audit` tests, `security.e2e-spec.ts` (another user sees none of them), system test |
| 17 | Passwords are handled only by Supabase | Signing in and changing a password never touch our server. The one exception is the lock of a PC: the server passes the password on to Supabase to check it, and does not log or save it | Code review, `lock.test.mjs` |
| 18 | Errors do not reveal internals | One exception filter; unknown errors answer "Internal server error". Input that cannot be read or saved gets a 4xx answer without the text of the database | `all-exceptions.filter.spec.ts` |
| 19 | Dependencies are checked with npm audit | See `TESTING.md` for the result | `npm audit` |
| 20 | Users are warned that whoever is signed in can start and control their games | The text is in the dialog that starts a session | Website, system test |
| 21 | No secrets are built into a Docker image | `.dockerignore` keeps `.env` files out; values are given when a container starts | Search in both images |
| 22 | The relay never logs, stores or decrypts payloads | It forwards `iv` and `ct` only and has no key | T21, all tables searched for the chat text in T11 |
| 23 | Fresh keys for each channel, a new IV for each message | `packages/shared/src/e2e.ts` | `e2e.test.ts`, `realtime.test.ts` (T22) |
| 24 | The website image holds no secrets | `env.js` has only the three public values | T24, search in the image |
| 25 | Only an admin sees the list of accounts, and nobody can make themselves an admin | The role is in `app_metadata`, which only the service role key can write, and is read from Supabase on every request | `admin.guard.spec.ts`, `admin.e2e-spec.ts`, system test |
| 26 | A new account needs a real Google address | Supabase refuses other domains before it makes the user, and the account works only after the code from the email. Needs the settings of `DEPLOYMENT.md`, part 3 | `sign-up.test.mjs` with the real SQL function |
| 27 | The agent cannot run a dangerous script | Only scripts that are part of the app can run, and their files are written again before every run. The model gives only a name, never a command. None runs while the app has administrator rights. Every run needs a yes | `agent-files.test.ts`, `agent.test.ts` |
| 28 | The website can start only games on the PC | Steam and Epic links, or a program inside a folder of games, with links followed. No free command lines, no batch files. Checked by the server, when a game is added, and again at every start. A browser that a game opens is not shown and gets no input | `games.test.ts`, `game-watch.test.ts`, `sessions.test.ts`, `games.service.spec.ts` |
| 29 | SQL in the input is only text | Every value goes to PostgreSQL and SQLite as a parameter, never inside the SQL text. IDs must be UUIDs, and unknown fields are refused | `security.e2e-spec.ts`, code review of every query, and 250 tries on 28 December |
| 30 | Nobody at a locked PC can use it without the password | The lock covers every screen, and only input marked as coming from the website passes. The app keeps a salted scrypt hash, encrypted by Windows, never the password. After 5 wrong passwords every try has to wait. Opening the Task Manager or ending the app locks Windows itself. Limits: without a password for Windows that protects nothing, a restart, and a game controller plugged into the PC | `pc-lock.test.ts`, `lock.test.mjs` |
