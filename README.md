<p align="center">
  <img src="apps/host/assets/logo.png" alt="Ownstream logo" width="104" height="104">
</p>

# Ownstream

Ownstream turns your Windows gaming PC into a private AI and game-streaming server. Pair the PC once, then use a browser to chat with an AI running on your own hardware, delegate small file tasks, or play games installed on that PC.

<p align="center">
  <a href="https://github.com/USAID-REHAN/OWNSTREAM/releases/latest">
    <img src="https://img.shields.io/badge/Download-Ownstream_Host-2ea44f?style=for-the-badge&logo=github&logoColor=white" alt="Download Ownstream Host">
  </a>
  <a href="docs/USER_GUIDE.md">
    <img src="https://img.shields.io/badge/User-Guide-0969da?style=for-the-badge&logo=readthedocs&logoColor=white" alt="User guide">
  </a>
  <a href="#run-locally">
    <img src="https://img.shields.io/badge/Local-Setup-8250df?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Local setup">
  </a>
  <a href="docs/DEPLOYMENT.md">
    <img src="https://img.shields.io/badge/Deployment-Docs-e36209?style=for-the-badge&logo=docker&logoColor=white" alt="Deployment">
  </a>
</p>

## What you can do

| Feature | What it does |
| --- | --- |
| **Local AI chat** | Chat with Qwen through Ollama on the paired PC. Keep your conversations on the PC and use personas to shape how new chats respond. |
| **Agent tasks** | Ask the local AI to work in one fixed folder on the PC, `D:\OWNSTREAM-LINKWORK`. Writing a note or running one of the built-in scripts requires your approval. |
| **Game streaming** | Launch a game from the browser and stream its window, audio, and input over WebRTC. Choose a quality preset and review session history. |
| **PC management** | Pair a PC with a six-digit code, check live CPU, GPU, and memory readings, and switch between AI and Play modes. |
| **Rules and alerts** | Set allowed streaming hours, require approval on the PC, and receive Telegram or browser alerts. |
| **Shared appearance** | The website and Host app share themes and a 3D PC scene. You can turn the 3D effects off in Settings. |

Local AI chat and agent tasks are the core coursework deliverables. Game streaming is the bonus module.

## How it works

```mermaid
flowchart LR
    Web["Browser · React website"]
    API["NestJS API · Socket.IO"]
    Host["Windows PC · Ownstream Host"]
    Ollama["Ollama · local AI"]
    Neon["PostgreSQL · app records"]
    Auth["Supabase · accounts and profiles"]

    Web <-->|API and realtime| API
    Host <-->|Device connection and signalling| API
    Web <-->|WebRTC game stream and input| Host
    Host <--> Ollama
    API <--> Neon
    API <--> Auth
    Web <-->|Sign-in| Auth
```

The API handles accounts, device ownership, permissions, and signalling. Chat messages and agent logs travel end to end encrypted between the browser and the paired PC through the realtime gateway. Conversation metadata lives in PostgreSQL, while message history lives on the PC. Game capture is scoped to the selected game window. AI and Play modes share the same graphics hardware.

## Repository guide

| Component | Stack | Guide |
| --- | --- | --- |
| Backend | NestJS, TypeORM, PostgreSQL, Supabase, Socket.IO, optional Redis | [apps/server](apps/server/README.md) |
| Website | React, Vite, Tailwind CSS, React Router, TanStack Query | [apps/web](apps/web/README.md) |
| Windows Host | Electron, Ollama, SQLite, native Windows capture and input | [apps/host](apps/host/README.md) |
| Shared contracts | Types, constants, and encrypted message helpers | [packages/shared](packages/shared) |
| Shared visuals | Theme tokens, CSS, and the Three.js room | [packages/look](packages/look) |
| Data and system tests | SQL schemas and browser-to-Host tests | [db](db/README.md) · [tests/system](tests/system) |

## Try Ownstream

1. On your gaming PC, download the Windows setup `.exe` under **Assets** on the [latest Host release](https://github.com/USAID-REHAN/OWNSTREAM/releases/latest).
2. Open Ownstream Host to get a pairing code. Sign in to the website, open **Devices**, and enter the code.
3. Select **AI** to chat or run an agent task. To stream games, add a game in Host and select **Play** on the website.

AI features use [Ollama](https://ollama.com/) on the gaming PC. The default model is `qwen2.5:3b`. Host can download the model after Ollama is installed. See the [walkthrough with screenshots](docs/USER_GUIDE.md) for the full pairing and streaming flow.

## Run locally

Use Node.js 22.12 or newer in the Node.js 22 series, or Node.js 24 LTS. Run commands from the repository root.

1. Run `npm ci`.
2. Set up Supabase and PostgreSQL using the [database schemas](db/README.md).
3. Copy [the server template](apps/server/.env.example) to `apps/server/.env` and [the website template](apps/web/.env.example) to `apps/web/.env`. Use the same Supabase project in both files. Set `VITE_API_URL=http://localhost:3000` and `PUBLIC_WEB_URL=http://localhost:5173`.
4. Start the API and the website in separate terminals.

   ```bash
   npm run build:shared
   npm run dev:server
   ```

   ```bash
   npm run dev:web
   ```

5. Open the [website](http://localhost:5173), [API health](http://localhost:3000/api/health), or [Swagger UI](http://localhost:3000/api/docs). To test pairing, chat, or games, run `npm run dev:host` on Windows using the [Host setup guide](apps/host/README.md#run-from-source).

### Docker Compose

With the server and website env files configured, run `docker compose up --build`. It starts local PostgreSQL, Redis, two API instances behind nginx, and the website at [localhost:4173](http://localhost:4173). It uses the configured Supabase project for accounts. See the [deployment guide](docs/DEPLOYMENT.md) for the complete setup.

## Build and test

| Command | What it does |
| --- | --- |
| `npm run build` | Build the shared package and all three apps. |
| `npm run lint` | Check workspace and system test sources. |
| `npm test` | Run the workspace unit and component tests. |
| `npm run test:e2e` | Run backend integration tests against local PostgreSQL. |
| `npm run test:system` | Run the website, API, and Host together with a browser and local PostgreSQL. |
| `npm run test:stream` | Exercise live window and audio capture on Windows. |
| `npm run package:host` | Build the Windows setup executable into `apps/host/release`. |

Start PostgreSQL with `docker compose up -d postgres` before running the integration or system suite. See [test prerequisites and results](docs/TESTING.md).

## Project documentation

| Document | When to use it |
| --- | --- |
| [API and Socket.IO reference](docs/API_ENDPOINTS.md) · [Postman](docs/postman/README.md) | Integrating with or testing the API |
| [Deployment](docs/DEPLOYMENT.md) | Render, Supabase URLs, Redis, Docker, and Host releases |
| [Security checklist](docs/SECURITY_CHECKLIST.md) | Reviewing device access, data handling, and encryption |
| [Requirements and design](docs/DELIVERABLE_3.md) · [Build plan](docs/BUILD_PLAN.md) | Understanding the coursework scope and implementation |
| [Decisions log](docs/CHANGES_AND_DECISIONS.md) · [Demo script](docs/DEMO_SCRIPT.md) | Reviewing project changes and running the demonstration |

## Team

Full Stack Web Development Lab, BSCS 5A, Fall 2026.

- **[M. Usaidullah Rehan](https://github.com/USAID-REHAN)** (241815) · [Work log](team/usaid/WORKLOG.md)
- **[M. Bilal](https://github.com/codeBilal-exe)** (241914) · [Work log](team/bilal/WORKLOG.md)

For grading, there are two test accounts on the live website. Their passwords are not in this repository; the team gives them
to the instructor directly.

Work is tracked on the OWNSTREAM Jira board under the `SCRUM` project key.
