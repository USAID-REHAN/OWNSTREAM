# Demonstration script

About ten minutes. Both members present; the other one answers questions while one person clicks.

## Before the demonstration

- Open https://ownstream-server.onrender.com/api/health a few minutes earlier, because the free server sleeps.
- Start Ownstream Host on the gaming PC. The window says "Connected to Ownstream server". Ollama does not have to be
  started: the host app starts it when the PC is in AI mode.
- Close big programs on the gaming PC. It has no page file, so Windows closes a game when the memory runs out.
- The screen of the gaming PC changes to 1920 x 1080 by itself while a game runs, and back afterwards.
- Use a second computer, or at least a phone hotspot, so it is clear that the website is not on the same PC.
- Put a folder with two or three short text files into `D:\OWNSTREAM-LINKWORK`, the only folder the agent may use.
- Link Telegram once and turn on "PC goes offline" and "An agent task needs you".
- For the backend part, start Docker Desktop and run `docker compose up -d --build redis server1 server2 lb` (with
  `$env:LB_PORT=3080` first if port 3000 is taken). Open http://localhost:3000/api/docs (or 3080).

## Script

| Time | Who | Show | Say |
|---|---|---|---|
| 0:00 | Usaid | Sign in page | What the project does: your own PC as a private AI and game server, used from any browser |
| 1:00 | Bilal | Devices: unpair and pair the PC again | The PC shows the code, so only somebody who sees the PC can pair it. The code works once, for five minutes |
| 2:00 | Bilal | Home | Live readings over WebSockets, and the two modes. One graphics card cannot run a game and a model well at the same time |
| 3:00 | Usaid | AI chat with a persona | The model runs on the PC. Compare the safety code in the browser with the one in the host window |
| 4:30 | Usaid | Render log next to the chat | Only event names and encrypted text pass through the server |
| 5:30 | Usaid | Agent task in `D:\OWNSTREAM-LINKWORK` | It cannot use any other folder. It reads files there freely, but has to ask before it writes. Approve it, then open the new file on the PC |
| 7:00 | Bilal | Alerts and rules: set allowed hours in the past, then press Play. Then open **Account history** on the same page | The server refuses, with the reason, and the history keeps it. Nobody can change this list. Turn the rule off |
| 8:00 | Bilal | Add a game in the host app, see it appear on the website, then play it | Games are added only on the PC. Mode change, launch on the PC, video and input over WebRTC, end the session |
| 9:30 | Bilal | Close Ownstream Host | The website shows offline and the phone gets a Telegram alert |
| 10:00 | Usaid | Backend part, below | The five terms the course asks for: endpoints, JWT, Redis, Bloom filter, load balancing |

## Backend part (about four minutes)

Commands for PowerShell; use port 3080 instead of 3000 if that is what `LB_PORT` was set to.

| Show | Say |
|---|---|
| http://localhost:3000/api/docs | **Endpoints.** Swagger UI made by the server itself from its controllers: 57 REST endpoints, grouped, each with the login it needs. `docs/API_ENDPOINTS.md` is made from the same document, and also lists the Socket.IO events |
| `1..6 \| % { (Invoke-WebRequest http://localhost:3000/api/health -UseBasicParsing).Headers['X-Served-By'] }` | **Load balancing.** nginx sends each request to the copy with the fewest open connections (`least_conn`), so the answers alternate between server1 and server2. Stop one copy with `docker compose stop server2` and run it again: everything goes to server1, nothing fails |
| `docker compose exec redis redis-cli KEYS 'ownstream:*'` | **Redis.** Both copies write here: which copy is alive, which PC is connected to which copy, revoked tokens, the rate-limit counts. The Socket.IO Redis adapter passes events between the copies, so a browser on server1 reaches a PC on server2 |
| In Postman (Ownstream API, F2 Host): **POST /host/token**, then **GET /host/device (JWT)** | **JWT.** The host app swaps its long pairing token for a JWT of 15 minutes, HS256. Paste it into jwt.io: header, payload with `sub`, `aud`, `exp`, and the signature. The website's tokens are Supabase JWTs with ES256, checked with the public keys of Supabase |
| **DELETE /host/device**, then **GET /host/device (JWT)** again, then http://localhost:3000/api/health | **Bloom filter.** A JWT cannot be taken back by itself, so removed PCs go on a revocation list. Every request asks a Bloom filter first: "surely not revoked" is answered in memory without a lookup. `revocations.answeredByBloomFilter` in the health answer counts how often that happened |

## If something fails

- Play the backup video, `Ownstream_Demo_Video.mp4` (4 minutes, with subtitles). It is not in the repository because of its
  size, so keep a copy on both laptops and on a USB stick. It shows our website, server and host app on one PC, with the
  real AI model and a real game. Only the login service is a local stand-in, and the video says so. It has: account, pairing, chat, an agent
  task, an access rule, the history, Mafia: Definitive Edition, Swagger and the measured results of the load balancer.
- `node tests/system/load-balancer.mjs` checks the load balancer, Redis, the rate limit and the JWT by itself (the containers
  have to run, see above).
- On a network that blocks direct connections, put both computers on one phone hotspot.

## Questions to expect

- **Where is a chat stored?** In a SQLite file on the PC. The server has only the title, the model and the time.
- **How does the encryption work?** Both sides make an ECDH P-256 key pair for each connection and exchange the public
  keys through the server. HKDF makes one AES-GCM key from the shared secret. Every message has a new random IV.
- **Could the server replace the keys?** Yes, like in any such system, and that is what the safety code is for. It is
  calculated from both public keys, so the two numbers would differ.
- **Why two databases?** Supabase does only the logins. Everything else is in Neon. The server joins them by user ID.
- **How do you stop user B from reading the data of user A?** The user ID comes from the verified token, never from the
  request, and is part of every query. An ID of somebody else answers 404.
- **What can the agent do?** Four tools, in one fixed folder. Writing a note and running a script need a click every
  time. Only scripts that are part of the app can run, and none with administrator rights. It cannot delete anything.
- **What happens when the internet breaks during a session?** The PC releases all keys at once. The session goes
  on when the browser is back within a minute, and ends otherwise.
- **Can the browser control the whole PC?** No. It gets only the window and the sound of the game, and every key and click
  is checked against the window in front. Sharing the desktop and Pro mode (Sunshine and Moonlight, which show the whole
  screen) were removed in version 0.3.0, so a session without a game is refused by the server and by the PC.
- **What is in a JWT, and why is it safe without a database?** Three base64url parts: header (`alg`, `kid`), payload
  (claims) and signature. The server computes the signature again with its key; a changed payload no longer matches.
  The server fixes the algorithm itself and never takes it from the token, so "alg: none" and the HS256-with-public-key
  trick do not work. `exp` ends it after 15 minutes.
- **Why a Bloom filter?** It answers "is this ID on the list?" with "surely not" or "maybe", in a few bits per entry. Most
  requests are from PCs that were never revoked, so they get "surely not" at once. A "maybe" is checked in the exact
  list, so a false positive costs one lookup and never refuses a good token. Size: m = -n ln p / (ln 2)^2 bits and
  k = (m / n) ln 2 hash functions. For n = 10 000 entries and p = 0.1 % that is 143 776 bits (18 KB) and k = 10.
- **Why least connections and not round robin?** A game stream keeps a WebSocket open for hours. Round robin counts
  requests, so one copy could end up with all the long connections; least connections counts what is open now.
- **Why no sticky sessions?** Both apps use WebSocket only, so a connection never moves between copies, and all state that
  two copies need to share is in Redis.
- **What happens when Redis is down?** Each copy goes on alone with its memory, and the health answer says `redis: down`.
  On the free Render plan there is one copy and no Redis is needed.
- **Why Electron for the host app?** Screen capture and WebRTC need Chromium, and the same TypeScript code is used in
  all parts of the project.

## If something fails

- Server asleep or Render down: run `docker compose up` and use http://localhost:4173.
- Ollama does not answer: the host window shows it under Services. Press AI again, so the host app starts it; if its log
  says that it could not be started, start Ollama by hand.
- No second network: use a phone hotspot for the second computer.
