# Jira cards and their commits

Sprint 1 (Deliverable 3, backend) has 43 tasks on the Jira board (space OWNSTREAM, key SCRUM). Every commit message
starts with the key of the card it belongs to, so each card below links to its commits on GitHub. The team pushed
straight to `main` from each member's own account (no pull requests), and CI checked every push.

Cards without a commit are hands-on tasks done in a dashboard or on a PC; the last column says where to see them.

| Card | Task | Assigned | Commits or evidence |
|---|---|---|---|
| [SCRUM-23](https://ownstream.atlassian.net/browse/SCRUM-23) | Update proposal, implementation plan and design document to version 3 | Usaid | Documents in `docs/` (added with the SCRUM-24 commit) |
| [SCRUM-24](https://ownstream.atlassian.net/browse/SCRUM-24) | Monorepo skeleton, shared package and CI workflow | Usaid | [`b4ca55f`](https://github.com/USAID-REHAN/OWNSTREAM/commit/b4ca55fbf0bb7617095fbd49ac6e17bc87cb0eb2) Mon 23 Nov |
| [SCRUM-25](https://ownstream.atlassian.net/browse/SCRUM-25) | Add the instructor to the GitHub repository and the Jira space | Usaid | GitHub collaborator Obaidullah704 (accepted) and access to the Jira space |
| [SCRUM-26](https://ownstream.atlassian.net/browse/SCRUM-26) | Create the Neon project (main and dev branches) and run db/neon_schema.sql | Bilal | Done in the Neon dashboard (project ownstream, branches main and dev) |
| [SCRUM-27](https://ownstream.atlassian.net/browse/SCRUM-27) | Create the Supabase project, run db/supabase_schema.sql and collect the keys | Bilal | Done in the Supabase dashboard; keys are kept out of Git |
| [SCRUM-28](https://ownstream.atlassian.net/browse/SCRUM-28) | Get the RAWG API key, create the Telegram bot with BotFather, create the Render account | Bilal | Done in the RAWG, Telegram (BotFather) and Render dashboards; keys are kept out of Git |
| [SCRUM-29](https://ownstream.atlassian.net/browse/SCRUM-29) | Server foundation: config validation, database connection, health check, security middleware | Usaid | [`880fc45`](https://github.com/USAID-REHAN/OWNSTREAM/commit/880fc45e02f3e3b959de3411016c4cda2492a717) Mon 23 Nov |
| [SCRUM-30](https://ownstream.atlassian.net/browse/SCRUM-30) | Supabase token guard with a 60 second cache | Usaid | [`880fc45`](https://github.com/USAID-REHAN/OWNSTREAM/commit/880fc45e02f3e3b959de3411016c4cda2492a717) Mon 23 Nov |
| [SCRUM-31](https://ownstream.atlassian.net/browse/SCRUM-31) | Profile endpoints: GET, PATCH and DELETE /api/me | Usaid | [`880fc45`](https://github.com/USAID-REHAN/OWNSTREAM/commit/880fc45e02f3e3b959de3411016c4cda2492a717) Mon 23 Nov |
| [SCRUM-32](https://ownstream.atlassian.net/browse/SCRUM-32) | Pairing code endpoints: create, status polling, claim once, expiry, rate limits | Usaid | [`14ac9b0`](https://github.com/USAID-REHAN/OWNSTREAM/commit/14ac9b05a48bd3dbcf664eff24899232d0d6b5c2) Tue 24 Nov |
| [SCRUM-33](https://ownstream.atlassian.net/browse/SCRUM-33) | Device token hashing with a pepper and the device guard | Usaid | [`6424550`](https://github.com/USAID-REHAN/OWNSTREAM/commit/642455068d6726f6f3e25f685bc6abfa83f9795b) Tue 24 Nov |
| [SCRUM-34](https://ownstream.atlassian.net/browse/SCRUM-34) | Device list, rename and unpair (revoke token, drop live sockets) | Usaid | [`bd1e889`](https://github.com/USAID-REHAN/OWNSTREAM/commit/bd1e889ab25cfbd9700261922c12876f3371119b) Tue 24 Nov |
| [SCRUM-35](https://ownstream.atlassian.net/browse/SCRUM-35) | Stream profiles CRUD module with three default presets | Bilal | [`d0ea63c`](https://github.com/USAID-REHAN/OWNSTREAM/commit/d0ea63c2f89644cc908540ce4563da6f86a6a3bf) Mon 23 Nov |
| [SCRUM-36](https://ownstream.atlassian.net/browse/SCRUM-36) | Postman collection and environment: F1, F2 and F4 requests | Bilal | [`e530df0`](https://github.com/USAID-REHAN/OWNSTREAM/commit/e530df0e2906988dd5d3d205d814702e35f657be) Tue 24 Nov |
| [SCRUM-37](https://ownstream.atlassian.net/browse/SCRUM-37) | Realtime gateway: host and viewer authentication, heartbeats, presence | Usaid | [`ff39139`](https://github.com/USAID-REHAN/OWNSTREAM/commit/ff39139a94832c93fabd0b655159f2a21b037cc4) Tue 24 Nov |
| [SCRUM-38](https://ownstream.atlassian.net/browse/SCRUM-38) | Offline scheduler: mark hosts offline after 45 seconds without a heartbeat | Usaid | [`ff39139`](https://github.com/USAID-REHAN/OWNSTREAM/commit/ff39139a94832c93fabd0b655159f2a21b037cc4) Tue 24 Nov |
| [SCRUM-39](https://ownstream.atlassian.net/browse/SCRUM-39) | Shared e2e.ts encryption module with unit tests | Usaid | [`ad691bd`](https://github.com/USAID-REHAN/OWNSTREAM/commit/ad691bdb59d8465277e95d51d7aa08d08265978f) Mon 23 Nov |
| [SCRUM-40](https://ownstream.atlassian.net/browse/SCRUM-40) | Encrypted relay service for e2e, chat and agent step events with ownership checks | Usaid | [`1bf0241`](https://github.com/USAID-REHAN/OWNSTREAM/commit/1bf02419f9bded71f926036fd4d604ac26a39665) Tue 24 Nov |
| [SCRUM-41](https://ownstream.atlassian.net/browse/SCRUM-41) | Conversations CRUD (metadata only) and chat:purge to the host | Usaid | [`4399c5c`](https://github.com/USAID-REHAN/OWNSTREAM/commit/4399c5c92f2d4964e907cb2d4a9631c509d1964a) Tue 24 Nov |
| [SCRUM-42](https://ownstream.atlassian.net/browse/SCRUM-42) | Personas CRUD module | Bilal | [`e13427a`](https://github.com/USAID-REHAN/OWNSTREAM/commit/e13427acef5907bee0e15896f3a87a06c446cfcf) Tue 24 Nov |
| [SCRUM-43](https://ownstream.atlassian.net/browse/SCRUM-43) | Create three starter personas on first login | Bilal | [`e13427a`](https://github.com/USAID-REHAN/OWNSTREAM/commit/e13427acef5907bee0e15896f3a87a06c446cfcf) Tue 24 Nov |
| [SCRUM-44](https://ownstream.atlassian.net/browse/SCRUM-44) | Postman: F6 and F7 requests | Bilal | [`e530df0`](https://github.com/USAID-REHAN/OWNSTREAM/commit/e530df0e2906988dd5d3d205d814702e35f657be) Tue 24 Nov |
| [SCRUM-45](https://ownstream.atlassian.net/browse/SCRUM-45) | Agent tasks CRUD and status flow | Usaid | [`775f98a`](https://github.com/USAID-REHAN/OWNSTREAM/commit/775f98aec81376ef06dc5f3962ec0977b0b01cc8) Wed 25 Nov |
| [SCRUM-46](https://ownstream.atlassian.net/browse/SCRUM-46) | Approval flow: agent:approval, waiting_approval, PATCH approve, agent:decision, agent:log_fetch | Usaid | [`775f98a`](https://github.com/USAID-REHAN/OWNSTREAM/commit/775f98aec81376ef06dc5f3962ec0977b0b01cc8) Wed 25 Nov |
| [SCRUM-47](https://ownstream.atlassian.net/browse/SCRUM-47) | Access rules CRUD module | Bilal | [`9ecaed6`](https://github.com/USAID-REHAN/OWNSTREAM/commit/9ecaed682686e0eae0fbde67171206b030058d3c) Wed 25 Nov |
| [SCRUM-48](https://ownstream.atlassian.net/browse/SCRUM-48) | Rules engine checked before every session request | Usaid | [`80484ff`](https://github.com/USAID-REHAN/OWNSTREAM/commit/80484ffb952f690b8d5521ddefc5c66ddbc25b26) Wed 25 Nov |
| [SCRUM-49](https://ownstream.atlassian.net/browse/SCRUM-49) | RAWG client: search proxy, detail fetch and caching | Usaid | [`29c4ab8`](https://github.com/USAID-REHAN/OWNSTREAM/commit/29c4ab861fad9c4cc17862affdd7115839bf3141) Wed 25 Nov, [`c86735b`](https://github.com/USAID-REHAN/OWNSTREAM/commit/c86735b4ac41afd9eabe8d02ae7ab8ca4acb82db) Wed 16 Dec |
| [SCRUM-50](https://ownstream.atlassian.net/browse/SCRUM-50) | Games CRUD with launch target validation | Usaid | [`29c4ab8`](https://github.com/USAID-REHAN/OWNSTREAM/commit/29c4ab861fad9c4cc17862affdd7115839bf3141) Wed 25 Nov, [`c86735b`](https://github.com/USAID-REHAN/OWNSTREAM/commit/c86735b4ac41afd9eabe8d02ae7ab8ca4acb82db) Wed 16 Dec |
| [SCRUM-51](https://ownstream.atlassian.net/browse/SCRUM-51) | Session control plane: request, rules check, host approval, game launch, end, history | Usaid | [`a54df19`](https://github.com/USAID-REHAN/OWNSTREAM/commit/a54df19aba66ed30cb052e164ee86856bc1a78cb) Thu 26 Nov |
| [SCRUM-52](https://ownstream.atlassian.net/browse/SCRUM-52) | Alert rules CRUD module | Bilal | [`5ed860c`](https://github.com/USAID-REHAN/OWNSTREAM/commit/5ed860cd5b91d59b9b23e8e48de7303213d83552) Wed 25 Nov |
| [SCRUM-53](https://ownstream.atlassian.net/browse/SCRUM-53) | Postman: F3, F5, F8, F9 and F10 requests | Bilal | [`79ac61f`](https://github.com/USAID-REHAN/OWNSTREAM/commit/79ac61fafd115eaf784d4962d2de0f2d34180f21) Wed 25 Nov |
| [SCRUM-54](https://ownstream.atlassian.net/browse/SCRUM-54) | Telegram link codes, webhook with secret check and alert dispatcher | Usaid | [`19ae012`](https://github.com/USAID-REHAN/OWNSTREAM/commit/19ae0126dac7d71c0f897e9e3f22fc4b99666017) Thu 26 Nov |
| [SCRUM-55](https://ownstream.atlassian.net/browse/SCRUM-55) | Audit interceptor for pairing, sessions, rule changes and account deletion | Usaid | [`d7864fe`](https://github.com/USAID-REHAN/OWNSTREAM/commit/d7864fe8d62cee712d0b2e3e56957ad3bc2686a2) Thu 26 Nov |
| [SCRUM-56](https://ownstream.atlassian.net/browse/SCRUM-56) | Per route rate limits and abuse tests | Usaid | [`41de782`](https://github.com/USAID-REHAN/OWNSTREAM/commit/41de78209410d92a0ca9d68601e7674a560f95e1) Thu 26 Nov |
| [SCRUM-57](https://ownstream.atlassian.net/browse/SCRUM-57) | Unit and integration tests (Jest and Supertest) running in CI | Usaid | [`21edca7`](https://github.com/USAID-REHAN/OWNSTREAM/commit/21edca7e9b16b07bbc754c0566881c0b2e108a72) Thu 26 Nov |
| [SCRUM-58](https://ownstream.atlassian.net/browse/SCRUM-58) | Server Dockerfile, docker-compose.yml and render.yaml | Usaid | [`d44bd2c`](https://github.com/USAID-REHAN/OWNSTREAM/commit/d44bd2c3a6ded01ef661bedbfcb240ebac4ee111) Thu 26 Nov |
| [SCRUM-59](https://ownstream.atlassian.net/browse/SCRUM-59) | Two account security tests (T03, T04, T16, T17) and bug reports in Jira | Bilal | `docs/postman/Ownstream_Security_Tests.postman_collection.json`, run with Newman against the Render server on Sun 29 Nov (27 of 27 checks pass); report screenshots in the submission zip |
| [SCRUM-60](https://ownstream.atlassian.net/browse/SCRUM-60) | Database evidence: screenshots of Neon tables and Supabase users | Bilal | Neon and Supabase screenshots in the submission zip |
| [SCRUM-61](https://ownstream.atlassian.net/browse/SCRUM-61) | README: how to run the backend, environment variables and endpoint list | Bilal | [`a73f9d5`](https://github.com/USAID-REHAN/OWNSTREAM/commit/a73f9d5942d02a398deaafd7292e0d6585cbcb2c) Thu 26 Nov |
| [SCRUM-62](https://ownstream.atlassian.net/browse/SCRUM-62) | Run docker compose on a second machine and report any build problems | Bilal | docker compose on Bilal's PC; screenshot in the submission zip |
| [SCRUM-63](https://ownstream.atlassian.net/browse/SCRUM-63) | Package the backend zip and submit Deliverable 3 | Usaid | Committed on Fri 27 Nov (`docs/DELIVERABLE_3.md`); the zip is built from the repository |
| [SCRUM-64](https://ownstream.atlassian.net/browse/SCRUM-64) | Jira upkeep for Deliverable 3: card status, links to pull requests | Bilal | This file, committed on Fri 27 Nov |
| [SCRUM-65](https://ownstream.atlassian.net/browse/SCRUM-65) | Work log for Deliverable 3 | Bilal | `team/usaid/WORKLOG.md` and `team/bilal/WORKLOG.md`, updated every day |

## Sprint 2: website, host app and deployment

Cards without a commit (SCRUM-83, 84, 87, 89, 91, 92, 95, 96, 98, 102 and 103) are installations, tests, rehearsals and
the demo video. Their results go into the comments of the cards. The code of SCRUM-102 came with SCRUM-54.

| Card | Task | Assigned | Commits |
|---|---|---|---|
| [SCRUM-66](https://ownstream.atlassian.net/browse/SCRUM-66) | React app shell: routing, auth flow, API and socket clients | Usaid | [`9c5035f`](https://github.com/USAID-REHAN/OWNSTREAM/commit/9c5035fa955656560a1373e2d0326827f1b51a39), [`0286047`](https://github.com/USAID-REHAN/OWNSTREAM/commit/028604756d08615d60b1abf077a4ddfc2741010f) Sat 12 Dec |
| [SCRUM-67](https://ownstream.atlassian.net/browse/SCRUM-67) | Runtime settings (env.js) and website Dockerfile with entrypoint | Usaid | [`9f7e301`](https://github.com/USAID-REHAN/OWNSTREAM/commit/9f7e301fc5b48f21b44b023a1dd4b0f3a56102d3) Sat 12 Dec, [`95f6447`](https://github.com/USAID-REHAN/OWNSTREAM/commit/95f64479e3f7363d26e0c1a02bc78b14dc0381cf) Wed 16 Dec |
| [SCRUM-68](https://ownstream.atlassian.net/browse/SCRUM-68) | AI chat screen with encrypted streaming replies | Usaid | [`dd17da0`](https://github.com/USAID-REHAN/OWNSTREAM/commit/dd17da01a47c926641a5a85bd5c6c46ff62983a4) Sat 12 Dec |
| [SCRUM-69](https://ownstream.atlassian.net/browse/SCRUM-69) | Agent tasks screen with live encrypted log and approvals | Usaid | [`1df1b91`](https://github.com/USAID-REHAN/OWNSTREAM/commit/1df1b916f1aa1ab3c2b4c261bfba581ee32908d9) Sat 12 Dec |
| [SCRUM-70](https://ownstream.atlassian.net/browse/SCRUM-70) | Dashboard with live host status and mode switch | Usaid | [`26ee2ba`](https://github.com/USAID-REHAN/OWNSTREAM/commit/26ee2ba207e72d5f08f49ad68bb2250ec7b1dc05) Sat 12 Dec, [`c4f93d9`](https://github.com/USAID-REHAN/OWNSTREAM/commit/c4f93d90b9fa5bf58c11088e6efd9aca61eb32b8), [`a59285b`](https://github.com/USAID-REHAN/OWNSTREAM/commit/a59285b56be171c9c8abb34c9bdbd66a58c3061e) Wed 16 Dec |
| [SCRUM-71](https://ownstream.atlassian.net/browse/SCRUM-71) | Login and register screens | Bilal | [`f188620`](https://github.com/USAID-REHAN/OWNSTREAM/commit/f18862033bbefd532c96d2d5c406a104cc1256bc), [`5fd7959`](https://github.com/USAID-REHAN/OWNSTREAM/commit/5fd7959df75c8f0698f8759c2a8759963a00f233) Sat 12 Dec |
| [SCRUM-72](https://ownstream.atlassian.net/browse/SCRUM-72) | Devices and pairing screen | Bilal | [`f5be9c3`](https://github.com/USAID-REHAN/OWNSTREAM/commit/f5be9c380b532f3c875f4f2b6d6574dad96b1ba8) Sat 12 Dec |
| [SCRUM-73](https://ownstream.atlassian.net/browse/SCRUM-73) | Game library screen with RAWG search | Bilal | [`a64f247`](https://github.com/USAID-REHAN/OWNSTREAM/commit/a64f247ce13a532d145f2667b830b62d90688e83) Sat 12 Dec, [`c4f93d9`](https://github.com/USAID-REHAN/OWNSTREAM/commit/c4f93d90b9fa5bf58c11088e6efd9aca61eb32b8) Wed 16 Dec |
| [SCRUM-74](https://ownstream.atlassian.net/browse/SCRUM-74) | Stream profiles and session history screens | Bilal | [`a185c3b`](https://github.com/USAID-REHAN/OWNSTREAM/commit/a185c3bbdc7bb02218f77685d9e49638c1502d59) Sat 12 Dec |
| [SCRUM-75](https://ownstream.atlassian.net/browse/SCRUM-75) | Alerts and access rules screens | Bilal | [`9d22e90`](https://github.com/USAID-REHAN/OWNSTREAM/commit/9d22e901cc4d8cacf03267bbed658ea96674d25e) Sat 12 Dec |
| [SCRUM-76](https://ownstream.atlassian.net/browse/SCRUM-76) | Settings and delete account screen | Bilal | [`2c28ff1`](https://github.com/USAID-REHAN/OWNSTREAM/commit/2c28ff171d4ed97ab0f0f3e09b2828643ffe1181) Sat 12 Dec, [`c4f93d9`](https://github.com/USAID-REHAN/OWNSTREAM/commit/c4f93d90b9fa5bf58c11088e6efd9aca61eb32b8) Wed 16 Dec |
| [SCRUM-77](https://ownstream.atlassian.net/browse/SCRUM-77) | Electron host skeleton: tray, pairing window, safeStorage token | Usaid | [`b337a57`](https://github.com/USAID-REHAN/OWNSTREAM/commit/b337a5710dc61149cfe4a2d997a72b666e099f9b) Sat 12 Dec, [`37edb55`](https://github.com/USAID-REHAN/OWNSTREAM/commit/37edb5518f39dccba253258bfb646eeb82ef9e76), [`a39d387`](https://github.com/USAID-REHAN/OWNSTREAM/commit/a39d387b1c14784173da6ebb59db02495ae2e850) Wed 16 Dec |
| [SCRUM-78](https://ownstream.atlassian.net/browse/SCRUM-78) | Host realtime client and heartbeats with system stats | Usaid | [`b337a57`](https://github.com/USAID-REHAN/OWNSTREAM/commit/b337a5710dc61149cfe4a2d997a72b666e099f9b) Sat 12 Dec (with SCRUM-77) |
| [SCRUM-79](https://ownstream.atlassian.net/browse/SCRUM-79) | Ollama service (load, unload, streaming) and the mode machine | Usaid | [`12806a1`](https://github.com/USAID-REHAN/OWNSTREAM/commit/12806a16782d86118a6078ff85be1101e98eafa4) Sat 12 Dec |
| [SCRUM-80](https://ownstream.atlassian.net/browse/SCRUM-80) | Host relay client: key exchange, decrypt questions, encrypt reply chunks | Usaid | [`2680f3f`](https://github.com/USAID-REHAN/OWNSTREAM/commit/2680f3f9bee73bb65e51351611d560e665e699eb) Sat 12 Dec |
| [SCRUM-81](https://ownstream.atlassian.net/browse/SCRUM-81) | Agent runner with safe tools, path checks, step and time limits | Usaid | [`7f05c8a`](https://github.com/USAID-REHAN/OWNSTREAM/commit/7f05c8a4c938fac03b3b80d384ef136a5bb6a7df) Sat 12 Dec |
| [SCRUM-82](https://ownstream.atlassian.net/browse/SCRUM-82) | Game launcher, session approval prompt and Pause sharing | Usaid | [`1f5ac81`](https://github.com/USAID-REHAN/OWNSTREAM/commit/1f5ac8135f257a7e4d7c64f5738d57bfdfce3099) Sat 12 Dec, [`37edb55`](https://github.com/USAID-REHAN/OWNSTREAM/commit/37edb5518f39dccba253258bfb646eeb82ef9e76) Wed 16 Dec |
| [SCRUM-85](https://ownstream.atlassian.net/browse/SCRUM-85) | CI pipeline with Docker image builds for server and website | Usaid | [`529f6f0`](https://github.com/USAID-REHAN/OWNSTREAM/commit/529f6f0c90cd88b0a9f9fe178d1cd36e8796c906) Sat 12 Dec, [`2856b3f`](https://github.com/USAID-REHAN/OWNSTREAM/commit/2856b3f3ab64394d345d4bbf82b35047ded745b7) Wed 16 Dec |
| [SCRUM-86](https://ownstream.atlassian.net/browse/SCRUM-86) | Host installer release workflow (GitHub Releases) | Usaid | [`9829585`](https://github.com/USAID-REHAN/OWNSTREAM/commit/9829585fb400510d490067ff67dae3d05bef6a26) Sat 12 Dec |
| [SCRUM-90](https://ownstream.atlassian.net/browse/SCRUM-90) | Security checklist review (24 items) | Usaid | [`a16fe7c`](https://github.com/USAID-REHAN/OWNSTREAM/commit/a16fe7c4ccb4d51dd6b0bef01d7c9b1aaccbc369) Sat 12 Dec |
| [SCRUM-93](https://ownstream.atlassian.net/browse/SCRUM-93) | Demo script and architecture walkthrough | Usaid | [`a16fe7c`](https://github.com/USAID-REHAN/OWNSTREAM/commit/a16fe7c4ccb4d51dd6b0bef01d7c9b1aaccbc369) Sat 12 Dec (with SCRUM-90) |
| [SCRUM-94](https://ownstream.atlassian.net/browse/SCRUM-94) | Final report formatting and user guide with screenshots | Bilal | [`8dda55c`](https://github.com/USAID-REHAN/OWNSTREAM/commit/8dda55c6b956ae547db028c845b00dd2536d76e7), [`37891eb`](https://github.com/USAID-REHAN/OWNSTREAM/commit/37891ebca16201e92610df01ea99766563868460) Sat 12 Dec, [`f12fcd6`](https://github.com/USAID-REHAN/OWNSTREAM/commit/f12fcd6d043085320731e237f7ff9f475fd6f126) Wed 16 Dec |
| [SCRUM-97](https://ownstream.atlassian.net/browse/SCRUM-97) | Pro mode: Sunshine service and website switch | Usaid | [`eebeed0`](https://github.com/USAID-REHAN/OWNSTREAM/commit/eebeed08ad46a3edab343fe5d909f3273002c920) Sat 12 Dec (with SCRUM-99) |
| [SCRUM-99](https://ownstream.atlassian.net/browse/SCRUM-99) | Capture spike and Built in WebRTC video | Usaid | [`eebeed0`](https://github.com/USAID-REHAN/OWNSTREAM/commit/eebeed08ad46a3edab343fe5d909f3273002c920) Sat 12 Dec |
| [SCRUM-100](https://ownstream.atlassian.net/browse/SCRUM-100) | Game audio and keyboard and mouse input | Usaid | [`eebeed0`](https://github.com/USAID-REHAN/OWNSTREAM/commit/eebeed08ad46a3edab343fe5d909f3273002c920) Sat 12 Dec (with SCRUM-99) |
| [SCRUM-101](https://ownstream.atlassian.net/browse/SCRUM-101) | Live quality change and stats overlay | Usaid | [`2843ed0`](https://github.com/USAID-REHAN/OWNSTREAM/commit/2843ed0725325ab1f8409b2a2986b315b6075e2a) Sat 12 Dec |
| [SCRUM-104](https://ownstream.atlassian.net/browse/SCRUM-104) | Shared secure message contract and backend gaps found before the website | Usaid | [`dfb3910`](https://github.com/USAID-REHAN/OWNSTREAM/commit/dfb39101ba1492f04d0ee557379a91ac79e2ce3c) Sat 12 Dec |

## Commits without a card

| Commit | By | Day | What |
|---|---|---|---|
| [`73802d6`](https://github.com/USAID-REHAN/OWNSTREAM/commit/73802d69aa321dbcb7e3c7bfd529f2a35e96f0c0) | Usaid | Sun 04 Oct | Initial commit |
| [`db42644`](https://github.com/USAID-REHAN/OWNSTREAM/commit/db4264436284503ac4e5415d97a09dba1d90029a) | Usaid | Mon 23 Nov | Add team work logs |
| [`75cce38`](https://github.com/USAID-REHAN/OWNSTREAM/commit/75cce3806e7a762887a4d3e39b468739fe8eeac5) | Bilal | Mon 23 Nov | Add work log entry for 23 Nov |
| [`e211519`](https://github.com/USAID-REHAN/OWNSTREAM/commit/e211519ab5260fbaed9eb542e8dac75d2a0b74f8) | Usaid | Tue 24 Nov | Grant profiles table access for new Supabase projects |
| [`d6c1939`](https://github.com/USAID-REHAN/OWNSTREAM/commit/d6c1939cc891c57fbf2cf6773c78bf69f4da3b7a) | Bilal | Tue 24 Nov | Add work log entry for 24 Nov |

## Commits per member, Sprint 1

| Member | Commits up to Thu 26 Nov |
|---|---|
| Usaid | 21 |
| Bilal | 9 |
