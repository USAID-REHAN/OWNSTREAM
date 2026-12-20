# Demonstration script

About ten minutes. Both members present; the other one answers questions while one person clicks.

## Before the demonstration

- Open https://ownstream-server.onrender.com/api/health a few minutes earlier, because the free server sleeps.
- Start Ollama and Ownstream Host on the gaming PC. The window says "Connected to Ownstream server".
- Close big programs on the gaming PC. It has no page file, so Windows closes a game when the memory runs out.
- The screen of the gaming PC changes to 1920 x 1080 by itself while a game runs, and back afterwards.
- Use a second computer, or at least a phone hotspot, so it is clear that the website is not on the same PC.
- Put a folder with two or three short text files on the PC, for example `D:\Notes`.
- Link Telegram once and turn on "PC goes offline" and "An agent task needs you".

## Script

| Time | Who | Show | Say |
|---|---|---|---|
| 0:00 | Usaid | Sign in page | What the project does: your own PC as a private AI and game server, used from any browser |
| 1:00 | Bilal | Devices: unpair and pair the PC again | The PC shows the code, so only somebody who sees the PC can pair it. The code works once, for five minutes |
| 2:00 | Bilal | Home | Live readings over WebSockets, and the two modes. One graphics card cannot run a game and a model well at the same time |
| 3:00 | Usaid | AI chat with a persona | The model runs on the PC. Compare the safety code in the browser with the one in the host window |
| 4:30 | Usaid | Render log next to the chat | Only event names and encrypted text pass through the server |
| 5:30 | Usaid | Agent task on `D:\Notes` | It reads files freely, but has to ask before it writes. Approve it, then open the new file on the PC |
| 7:00 | Bilal | Alerts and rules: set allowed hours in the past, then press Play | The server refuses, with the reason. Turn the rule off |
| 8:00 | Bilal | Add a game in the host app, see it appear on the website, then play it | Games are added only on the PC. Mode change, launch on the PC, video and input over WebRTC, end the session |
| 9:30 | Bilal | Close Ownstream Host | The website shows offline and the phone gets a Telegram alert |

## Questions to expect

- **Where is a chat stored?** In a SQLite file on the PC. The server has only the title, the model and the time.
- **How does the encryption work?** Both sides make an ECDH P-256 key pair for each connection and exchange the public
  keys through the server. HKDF makes one AES-GCM key from the shared secret. Every message has a new random IV.
- **Could the server replace the keys?** Yes, like in any such system, and that is what the safety code is for. It is
  calculated from both public keys, so the two numbers would differ.
- **Why two databases?** Supabase does only the logins. Everything else is in Neon. The server joins them by user ID.
- **How do you stop user B from reading the data of user A?** The user ID comes from the verified token, never from the
  request, and is part of every query. An ID of somebody else answers 404.
- **What can the agent do?** Four tools. Reading works only inside one folder. Writing a note and running an approved
  script need a click every time.
- **What happens when the internet breaks during a session?** The PC releases all keys at once. The session goes
  on when the browser is back within a minute, and ends otherwise.
- **Can the browser control the whole PC?** No. It gets only the window and the sound of the game, and every key and click
  is checked against the window in front. The whole desktop must be allowed at the PC first.
- **Why Electron for the host app?** Screen capture and WebRTC need Chromium, and the same TypeScript code is used in
  all parts of the project.

## If something fails

- Server asleep or Render down: run `docker compose up` and use http://localhost:4173.
- Ollama does not answer: the host window shows it under Services. Start Ollama and press AI again.
- No second network: use a phone hotspot for the second computer.
