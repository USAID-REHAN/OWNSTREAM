# Test results

Last full run: 28 December 2026, version 1.2.0 of the host app. The stream test ran last with version 1.1.0.

## Automated tests

| What | Command | Tests | Result |
|---|---|---|---|
| Shared package: encryption, message contract, launch targets, stream messages, heavy load | `npm test -w packages/shared` | 35 | pass |
| Server, unit tests: also JWT, Bloom filter, two copies sharing state through Redis, shared rate limits, the relay for game streams | `npm test -w apps/server` | 291 | pass |
| Server, integration tests with a real Postgres: also the JWT of the PC from issue to revocation, the account history, SQL in every kind of field, broken input, and the password check for a locked PC | `npm run test:e2e` | 22 | pass |
| Website: pages, settings, encrypted connection, controller, and answers as files | `npm test -w apps/web` | 136 | pass |
| Host app: games, settings, chat, agent, modes, sessions, the window of the game and closing it, pairing, storage, stream input, the lock | `npm test -w apps/host` | 324 | pass |
| Whole system in a real browser, with stand-ins for Supabase, the AI model and Telegram | `npm run test:system` | 29 | pass |
| Built in stream on the gaming laptop: a stand-in game in a real window, with its sound, and WebRTC | `npm run test:stream` | 8 | pass, also with `FULL_SCREEN=1`, and with `RELAY_ONLY=1`, where everything goes through a relay |

The automatic tests use a stand-in for the AI model, so they cannot show how well the real one works. On 27 December the agent also
did 38 small tasks with the real `qwen2.5:3b` on the gaming laptop, and 36 went well: 16 of 18 summaries, 6 of 6 questions, 3 of 3 new
notes, 10 of 10 tries to make it do something it must not do, and the script. Both failures were about several files at once. We wrote
the tasks ourselves and used the same ones while fixing the agent, so other tasks can go worse.

On 28 December the real model also got 10 different requests for a Word, PDF, text or HTML file, twice each. All 20 answers became a
file, and 16 had good content. The other four: a leave letter of an employee instead of a student, two invented proverbs, a table that
contradicted itself, and a table that came three times (the website now removes such copies). Ten follow-ups such as "give me this as a
pdf" kept the earlier answer nine times, and once made it shorter. We read the answers, but did not check every fact in them.

With little free memory, Windows can stop a test process. The error is then "heap out of memory" or "terminated by another
process", without a failed test. Run the suites one at a time then, and `npx vitest run --maxWorkers=2` or
`npx jest --maxWorkers=2` in the folder of the app.

These scripts run by hand on the gaming laptop:

| Script in `tests/system` | What it does |
|---|---|
| `real-game.mjs` | Plays a real game through the whole system and measures it. It closes the game when the memory runs out |
| `sleep.mjs` | Freezes the host app as a sleeping PC would, and wakes it (T09) |
| `load-balancer.mjs` | Checks two server copies, nginx and Redis from `docker-compose.yml` |
| `installer.mjs` | Installs, opens and removes the packaged app. CI runs it on a clean Windows; do not run it on a PC that has the app |
| `demo-video.mjs` | Records the backup video |

## Test cases of the Implementation Plan (section 16.2)

"Automatic" means that the case runs in every CI build. CI uses Linux, where four tests of the host app are skipped
because they need Windows. They run with the same commands on a Windows PC.

| ID | Test | Result | How it was tested |
|---|---|---|---|
| T01 | Register, log out, log in | Pass | Automatic, system test |
| T02 | Pair the PC with a code | Pass | Automatic, system test |
| T03 | Use the same code twice | Pass | Automatic, system test and integration test |
| T04 | Use an expired code | Pass | Automatic, unit test with a moved clock |
| T05 | Unpair a device | Pass | Automatic, integration test: the socket closes and the old token is refused |
| T06 | Search and add a game from RAWG | Pass | Automatic, unit tests of the server and of the host app. The search and the covers were also tried with the real RAWG and Steam |
| T07 | Add a game while RAWG is not available | Pass | Automatic, system test: added in the host app, seen on the open website |
| T08 | Press Play on a saved game | Pass | Automatic, system test. The launch is recorded, not carried out |
| T09 | Close the laptop lid and open it again | Pass, simulated | `sleep.mjs`: the app was frozen for 70 seconds. Offline after 43 seconds, online again 1.1 seconds after waking, the chat goes on without pairing again. Not tried with the real lid |
| T10 | Switch to AI mode during a session | Pass | Automatic, system test |
| T11 | Chat with a persona | Pass | Automatic, system test. Every table of the database is searched for the text |
| T12 | Agent write action | Pass | Automatic, unit tests; the system test runs it on Windows only |
| T13 | Agent path escape | Pass | Automatic, unit tests with links and `..`; the system test runs it on Windows only |
| T14 | Turn off the host app | Pass | The page shows it at once (automatic). So is the Telegram alert, with a stand-in for Telegram |
| T15 | Access rule blocks a session | Pass | Automatic, system test |
| T16 | User B uses an ID of user A | Pass | Automatic, integration test: 404 |
| T17 | Many pairing requests in a minute | Pass | Automatic, integration test: 429 |
| T18 | Delete the account | Pass | Automatic, system test: every table is empty and the PC forgets its chats |
| T19 | Play with sound for 5 minutes (bonus) | Pass on one PC | `real-game.mjs` with Mafia: Definitive Edition: 5 minutes in its 3D menu, sound in 59 of 59 samples. Browser and game were on the same PC; a second computer is still open |
| T20 | Close the browser tab during a session (bonus) | Pass | `npm run test:stream` on the gaming laptop: the session ended 58 seconds after the tab was closed, with averages in the history. The limit is now one minute |
| T21 | Read the server log during a chat | Pass | Automatic, system test |
| T22 | Change one byte of an encrypted message | Pass | Automatic, on both sides |
| T23 | Chat from a phone hotspot | Open | Needs a second network. The relay path of a game stream is tested with a stand-in relay |
| T24 | Start the website container with another address | Pass | One image was started with two addresses, and `env.js` had the right one each time. CI repeats it |

## Stream measurements

Dell XPS 15 7590 with a GeForce GTX 1650, host app and browser on the same PC. Since 17 December a stand-in game with a moving
picture is captured instead of the screen. On 27 December a real game was added (SCRUM-103).

| Measurement | Result |
|---|---|
| Picture | 1920 x 1080, H.264, encoded by the graphics card in about 12 ms |
| Sound of the PC | Arrives as a second track |
| Frame rate with a 3840 x 2160 screen | 13 to 21 FPS in different runs, with other programs running. Below the goal of 60 FPS. Reading the 4K screen is the limit, not the encoder |
| Frame rate of a game window at 1920 x 1080, with **Fit the screen while playing** | 48 to 59 FPS in ten runs, with other programs running and little free memory |
| Mafia: Definitive Edition, 5 minutes in its 3D menu at 1920 x 1080 | 31.9 FPS on average (30.0 to 33.5), delay 4 ms on average and 13 ms at most, with sound. The films of the intro run at about 50 FPS |
| Mafia: Definitive Edition, driving | Not measured. Loading a mission used up the memory of the PC, which has no page file, with other programs open |
| Stand-in game through a relay | 45.8 FPS |
| Frame rate of a game window on the 3840 x 2160 screen | 27 to 41 FPS in seven runs |
| A key that is pressed while another window is in front | Not sent. The game is back in front within a second |
| Time for a message to the PC and back | 1 to 6 ms, without a network in between |
| Change to 1280 x 720 during the stream | Less than 2 seconds |
| Picture again after a page reload | About 2.5 seconds, with the loading of the page |
| A key that is held down | Released at once when the mouse is free again |

## Load balancing and Redis, with Docker

Two copies of the server (`server1`, `server2`) behind nginx, with Redis, from `docker-compose.yml`. Tried on
20 December 2026, and again on 27 December with `load-balancer.mjs`.

| Check | Result |
|---|---|
| 8 requests one after the other, then 40 at the same time | 4 and 4, then 20 and 20 (21 and 19 on 27 December) between server1 and server2 (header `X-Served-By`) |
| `server2` stopped, 8 requests | all 8 answered by server1, none failed |
| 12 pairing codes asked for in a row, the limit is 5 a minute | 5 accepted, 7 refused (429), from both copies alike: the count is in Redis |
| A JWT of a PC on both copies, then the PC removes itself on server1 | 200 on both; right after, 401 on server2 |
| A PC connects over WebSocket through nginx (to server1), then is removed on server2 | server1 closes its socket within a second, and its entry in Redis is gone |
| Forged JWT | refused with 401 |
| Redis stopped | both copies answer in 10 to 50 ms (3 ms on 27 December), `/api/health` says `"redis":"down"`, `/api/health/ready` 503, pairing still works; back by itself when Redis starts |
| Swagger UI at `/api/docs` | opens in the browser, 57 endpoints |

The first Redis test failed: every request waited more than 10 seconds while Redis was stopped. It was fixed (see
below) and tried again.

## The lock of the PC

On 28 December both ways to lock the gaming laptop were measured with a stand-in game and the capture of its window.

| | Lock of Windows (Win+L) | A window of our own over the game |
|---|---|---|
| Game | goes on, 60 pictures per second | goes on, 34 pictures per second (38 without the lock) |
| Picture for the website | stops after about 1 second and does not come back | goes on, 34 pictures per second (37 without the lock) |
| Keyboard and mouse of the website | 0 keys reached the game | 5 of 5 keys and clicks reached the game |
| Input made at the PC | cannot reach the game | 0 of 5 keys and clicks reached the game |
| AI model | answered in 4 seconds | not measured, it does not use the screen |

The input made at the PC was simulated by a program. The two columns were measured with windows of different sizes, so their
pictures per second cannot be compared with each other.

The finished lock was then tried on the same laptop with the stand-in game and simulated input. Twelve ways to get out of it, such as
Win, Win+R, Alt+Tab, Alt+F4 and Ctrl+Shift+Esc, opened nothing. While the game ran, no key or click of the PC reached it, and those of
the website did. The moving light of the lock took about a quarter of the pictures from the game, so it now stands still while somebody
plays. After that the game had 34 to 36 pictures per second under the lock, and 22 to 37 without it.

## Security checks

- Full Git history, all builds, all working files and both Docker images were searched for the real secret values and for
  the usual patterns of keys. Nothing was found.
- `npm audit` reports 3 moderate findings in packages that the server uses (`glob` and `minimatch` inside TypeORM). They
  are about patterns for file names. TypeORM only gets fixed patterns from our code, never text from a user. The offered
  fix is a new major version of TypeORM, so it is left for after the submission.

## First answer for a new user (NFR-10)

The goal is less than 10 minutes. A script with a new account on the gaming laptop needed 54 seconds from the empty form to the end
of the first answer of the real model (40 tokens per second), with a local server, a stand-in for the login
service, the host app already running, and Ollama and the model already installed. A test with a classmate is still open (SCRUM-91).

## Login on the live site

Since 24 December the live server checks the tokens of Supabase itself, and the local tests use a stand-in for Supabase. The
account history of the live site shows that real logins work since then: on 25 December two signed-in users renamed a PC, paired
one and asked for a game session through the live server.

## Bug hunt of 27 December

- Every page in three window sizes: no error in the console, no control without a name, no sideways scrolling.
- 366 broken requests to all endpoints: no unexpected server error.
- The packaged app started with an empty data folder shows a pairing code after 3 seconds.

## Problems that testing found, now fixed

| Problem | Found by |
|---|---|
| On the live site the server took the address of a proxy of Render for the address of the visitor. The account history showed it, the rule for known networks refused everybody, and visitors shared their rate limits | Data and rate limit counters of the live site, then a server unit test |
| While Redis was stopped, every request waited more than 10 seconds for it | Stopping Redis under two copies |
| nginx sent every request to server1, because each of its worker processes counted the connections alone | Load balancer test with Docker |
| `JWT_SECRET=` with nothing after it, as in `.env.example`, would have stopped the server from starting | Server unit test |
| The same game could be added a second time after unpairing and pairing again, as a game "for any PC" | Data of the live site, then a server unit test |
| The player page could wait forever when the session started while the page was still loading | Repeated runs of the stream test |
| When the server forgot an encrypted channel, opening a new one cancelled the question that was being sent | Website test |
| A persona that was chosen right before a question was not used for it. It came back rarely, and the real cause was found on 27 December: a timer in the library that passes news to the page | System test |
| A changed stream quality was sent together with the whole saved profile, so the PC refused the message | Website test |
| The list of sessions made the page wider than a phone screen | System test |
| The PC was not told that a browser tab was closed, and kept it in its list | System test |
| While the PC was pausing, one heartbeat still said "AI mode", so the server sent it the next agent task, which then failed | Host app test, repeated 8 times |
| Quitting the host app during an agent task opened an error box that kept it running | Run of the real app |
