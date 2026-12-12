# Ownstream: build plan for the final part (December 2026)

The backend (Deliverable 3) is finished. This plan covers everything after it: the website, the Windows host app,
deployment, testing, the bonus streaming module and the final submission at the end of December.
The full specification stays in `Ownstream_Implementation_Plan_v3.pdf`; this file says what is built in which order.

## Sprints

| Sprint | Dates | Goal |
|---|---|---|
| Sprint 2: Website, host app and AI | 12 to 19 December | The core works end to end: pair a PC, chat with the local AI, run an agent task, launch a game |
| Sprint 3: Streaming, testing and submission | 20 to 31 December | Bonus streaming, live tests, security review, user guide, demo and the final zip |

## Order of work

1. **Shared contract** (`packages/shared/src/secure.ts`): the message shapes inside the encrypted chat and agent events.
   The website and the host app are both built against it.
2. **Backend gaps** found while planning (table below).
3. **Website shell** (SCRUM-66, 67): routing, login state, API client, socket client, secure channel, runtime settings, Docker image.
4. **Website screens** (SCRUM-68 to 76).
5. **Host app** (SCRUM-77 to 82): plain Node.js modules that can be tested without a window, with Electron as a thin shell
   for the tray, the window and safe token storage.
6. **End to end tests** of the core on one PC, then on the deployed system (SCRUM-89, 90, 92).
7. **Deployment** (SCRUM-85, 86, 87): website service on Render, Docker builds in CI, host installer on GitHub Releases.
8. **Bonus streaming** (SCRUM-97, 99, 100, 101), only after the core works.
9. **Report and demo** (SCRUM-93 to 96), then the final zip (SCRUM-63).

## Backend gaps to close first

| Gap | Change |
|---|---|
| Security checklist item 5 says pairing codes expire in 5 minutes, the server used 10 | Expiry is 5 minutes |
| Deleting an account left the PC and open browser tabs connected until they reconnected | Both are disconnected at once |
| A queued agent task did not start when the PC switched back to AI mode | The switch sends the next task |
| Approving an agent step was only possible on the website | The PC can send `agent:decision` too, as in the mockup |
| No signalling for the built in stream | `rtc:offer`, `rtc:answer` and `rtc:ice` are relayed between the two sides of an active session |

## Differences from the mockups

- **Pairing:** the mockup shows the website creating the code. For security the PC creates and shows the code, and the user
  types it on the website (decision in section 7 of `CHANGES_AND_DECISIONS.md`).
- **Devices:** only PCs are listed. A browser does not need pairing, so there is no "Viewer" row.
- **Telegram card on the dashboard:** it shows whether the chat is linked and which alerts are on. Sent messages are not stored.

## Who does what

Coding and testing are split on the Jira board. Work that only a person can do (logins, a second PC, a classmate, the demo)
is assigned to Bilal.
