# Test results

Last full run: 20 December 2026.

## Automated tests

| What | Command | Tests | Result |
|---|---|---|---|
| Shared package: encryption, message contract, launch targets, stream messages | `npm test -w packages/shared` | 30 | pass |
| Server, unit tests: also JWT, Bloom filter, two copies sharing state through Redis, shared rate limits | `npm test -w apps/server` | 274 | pass |
| Server, integration tests with a real Postgres: also the JWT of the PC from issue to revocation | `npm run test:e2e` | 16 | pass |
| Website: pages, settings and encrypted connection | `npm test -w apps/web` | 69 | pass |
| Host app: games, settings, chat, agent, modes, sessions, the window of the game, pairing, storage, stream input | `npm test -w apps/host` | 245 | pass |
| Whole system in a real browser | `npm run test:system` | 15 | pass |
| Built in stream on the gaming laptop: a stand-in game in a real window, with its sound, and WebRTC | `npm run test:stream` | 8 | pass, also with `FULL_SCREEN=1` |

## Test cases of the Implementation Plan (section 16.2)

"Automatic" means that the case runs in every CI build. CI uses Linux, where two tests are skipped
because they need Windows: one of the host app and one system test. They run with the same commands on a Windows PC.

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
| T09 | Close the laptop lid and open it again | Open | Needs a person at the PC. A restart of the app reconnects by itself (automatic) |
| T10 | Switch to AI mode during a session | Pass | Automatic, system test |
| T11 | Chat with a persona | Pass | Automatic, system test. Every table of the database is searched for the text |
| T12 | Agent write action | Pass | Automatic, unit tests; the system test runs it on Windows only |
| T13 | Agent path escape | Pass | Automatic, unit tests with links and `..`; the system test runs it on Windows only |
| T14 | Turn off the host app | Pass | The page shows it at once (automatic). The Telegram alert has unit tests |
| T15 | Access rule blocks a session | Pass | Automatic, system test |
| T16 | User B uses an ID of user A | Pass | Automatic, integration test: 404 |
| T17 | Many pairing requests in a minute | Pass | Automatic, integration test: 429 |
| T18 | Delete the account | Pass | Automatic, system test: every table is empty and the PC forgets its chats |
| T19 | Play with sound for 5 minutes (bonus) | Open | Needs a person, a game and a second computer |
| T20 | Close the browser tab during a session (bonus) | Pass | `npm run test:stream` on the gaming laptop: the session ended 58 seconds after the tab was closed, with averages in the history. The limit is now one minute |
| T21 | Read the server log during a chat | Pass | Automatic, system test |
| T22 | Change one byte of an encrypted message | Pass | Automatic, on both sides |
| T23 | Chat from a phone hotspot | Open | Needs a second network |
| T24 | Start the website container with another address | Pass | One image was started with two addresses, and `env.js` had the right one each time. CI repeats it |

## Stream measurements

Dell XPS 15 7590 with a GeForce GTX 1650, host app and browser on the same PC. Since 17 December a stand-in game with a moving
picture is captured instead of the screen. A real game uses the graphics card itself, so it can be slower. That is still open
(SCRUM-103).

| Measurement | Result |
|---|---|
| Picture | 1920 x 1080, H.264, encoded by the graphics card in about 12 ms |
| Sound of the PC | Arrives as a second track |
| Frame rate with a 3840 x 2160 screen | 13 to 21 FPS in different runs, with other programs running. Below the goal of 60 FPS. Reading the 4K screen is the limit, not the encoder |
| Frame rate of a game window at 1920 x 1080, with **Fit the screen while playing** | 48 to 59 FPS in ten runs, with other programs running and little free memory |
| Frame rate of a game window on the 3840 x 2160 screen | 27 to 41 FPS in seven runs |
| A key that is pressed while another window is in front | Not sent. The game is back in front within a second |
| Time for a message to the PC and back | 1 to 6 ms, without a network in between |
| Change to 1280 x 720 during the stream | Less than 2 seconds |
| Picture again after a page reload | About 2.5 seconds, with the loading of the page |
| A key that is held down | Released at once when the mouse is free again |

## Load balancing and Redis, with Docker

Two copies of the server (`server1`, `server2`) behind nginx, with Redis, from `docker-compose.yml`. Tried on
20 December 2026.

| Check | Result |
|---|---|
| 8 requests one after the other, then 40 at the same time | 4 and 4, then 20 and 20 between server1 and server2 (header `X-Served-By`) |
| `server2` stopped, 8 requests | all 8 answered by server1, none failed |
| 12 pairing codes asked for in a row, the limit is 5 a minute | 5 accepted, 7 refused (429), from both copies alike: the count is in Redis |
| A JWT of a PC on both copies, then the PC removes itself on server1 | 200 on both; right after, 401 on server2 |
| A PC connects over WebSocket through nginx (to server1), then is removed on server2 | server1 closes its socket within a second, and its entry in Redis is gone |
| Redis stopped | both copies answer in 10 to 50 ms, `/api/health` says `"redis":"down"`, `/api/health/ready` 503, pairing still works; back by itself when Redis starts |
| Swagger UI at `/api/docs` | opens in the browser, 54 endpoints |

The first Redis test failed: every request waited more than 10 seconds while Redis was stopped. It was fixed (see
below) and tried again.

## Security checks

- Full Git history, all builds, all working files and both Docker images were searched for the real secret values and for
  the usual patterns of keys. Nothing was found.
- `npm audit` reports 3 moderate findings in packages that the server uses (`glob` and `minimatch` inside TypeORM). They
  are about patterns for file names. TypeORM only gets fixed patterns from our code, never text from a user. The offered
  fix is a new major version of TypeORM, so it is left for after the submission.

## Problems that testing found, now fixed

| Problem | Found by |
|---|---|
| While Redis was stopped, every request waited more than 10 seconds for it | Stopping Redis under two copies |
| nginx sent every request to server1, because each of its worker processes counted the connections alone | Load balancer test with Docker |
| `JWT_SECRET=` with nothing after it, as in `.env.example`, would have stopped the server from starting | Server unit test |
| The same game could be added a second time after unpairing and pairing again, as a game "for any PC" | Data of the live site, then a server unit test |
| The player page could wait forever when the session started while the page was still loading | Repeated runs of the stream test |
| When the server forgot an encrypted channel, opening a new one cancelled the question that was being sent | Website test |
| A persona that was chosen right before a question was not used for it | System test |
| A changed stream quality was sent together with the whole saved profile, so the PC refused the message | Website test |
| The list of sessions made the page wider than a phone screen | System test |
| The PC was not told that a browser tab was closed, and kept it in its list | System test |
| While the PC was pausing, one heartbeat still said "AI mode", so the server sent it the next agent task, which then failed | Host app test, repeated 8 times |
| Quitting the host app during an agent task opened an error box that kept it running | Run of the real app |
