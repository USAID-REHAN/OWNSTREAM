<p align="center">
  <img src="assets/icon.png" alt="Ownstream Host app icon" width="96" height="96">
</p>

# Ownstream Host

[Project overview](../../README.md) · [Website](../web/README.md) · [Backend](../server/README.md)

Ownstream Host is the Electron app that runs on the Windows gaming PC. It runs local AI through Ollama, manages the PC's game library, handles WebRTC game capture, and keeps chat history and approved agent work on the machine.

## Install and pair

1. On the gaming PC, open the [latest GitHub release](https://github.com/USAID-REHAN/OWNSTREAM/releases/latest) and download the Windows setup `.exe` under **Assets**.
2. Run setup, then open Ownstream Host from the Start menu. The installer built from this repository also offers an optional desktop shortcut.
3. On the website, sign in, open **Devices**, and enter the six-digit code shown on the PC.
4. For AI, install [Ollama](https://ollama.com/) on the same PC. Open **AI model** in Host to download `qwen2.5:3b` or select an installed model for agent tasks.
5. For streaming, add a game on Host's **Games** page and launch it in **Play** mode from the website.

Host runs on Windows 10 and 11. The gaming PC needs to be awake and connected while you use it remotely. The [user guide](../../docs/USER_GUIDE.md) covers pairing, models, games, and agent approvals in detail.

## What runs on the PC

| Area | What Host handles |
| --- | --- |
| AI mode | Starts Ollama when needed and serves local chat and agent requests. Chat history stays in local SQLite. |
| Agent tasks | Gives the agent access to `D:\OWNSTREAM-LINKWORK` only, and asks for approval before writes or running one of the built-in scripts. |
| Play mode | Starts a game from the library and streams its window and audio over WebRTC. The browser sends back game input. |
| Sharing controls | Shows pairing, active connections, and mode. The tray can pause or resume sharing. It shows a green dot when active and turns grey with a pause sign when paused. |

## Run from source

On Windows, run from the repository root after starting the [local API](../server/README.md#run-locally).

```bash
npm ci
npm run build:shared
npm run dev:host
```

The source app defaults to `http://localhost:3000`. The installed app defaults to the production API. If the development API runs on another PC, set `OWNSTREAM_SERVER_URL` to an address the Windows PC can reach. Copy [`.env.example`](.env.example) to `apps/host/.env` to set development overrides.

| Variable | Default | Purpose |
| --- | --- | --- |
| `OWNSTREAM_SERVER_URL` | Local API from source, production API when installed | Select which API Host connects to. |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Address of Ollama on the same PC. Host accepts loopback addresses for Ollama. |
| `DEFAULT_MODEL` | `qwen2.5:3b` | Default model offered by Host and used for agent tasks unless changed. |
| `OWNSTREAM_DATA_DIR` | The app's folder under Windows AppData | Directory for local storage, and the encrypted device token. |

## Build and preview the installer

From the repository root on Windows:

```bash
npm run package:host
```

The build writes `Ownstream-Host-Setup-<version>.exe` to `apps/host/release`. To preview the wizard, open the `.exe`, click **Next** until you reach **Desktop shortcut**, then click **Cancel** before **Install**. The checkbox starts unchecked. Setup creates a desktop shortcut only when it is checked.

- The [installer script](installer/installer.nsh) defines the branded welcome screen and shortcut option.
- The [icon generator](scripts/make-icons.mjs) draws the Ownstream logo, a ring of blue and orange light around a PC fan, for the app icon, tray variants, website favicon, and wizard images. Run `npm run icons -w apps/host` after changing it.
- The [release workflow](../../.github/workflows/release_host.yml) builds and publishes the installer when a `host-v*` tag is pushed. See the [release procedure](../../docs/DEPLOYMENT.md#4-host-app-installer).

## Source and tests

| Path | What it contains |
| --- | --- |
| [`src/main`](src/main) | Electron startup, tray, native dialogs, and IPC |
| [`src/renderer`](src/renderer) | Host window, pairing, games, AI model, activity, and settings |
| [`src/core`](src/core) | Configuration, local storage, game library, Ollama, and agent execution |
| [`src/stream`](src/stream) | Windows game capture, WebRTC, and input handling |
| [`test`](test) | Host behavior tests with fake services |

```bash
npm run build:host
npm run test -w apps/host
npm run lint -w apps/host
```

For a live capture test on Windows, see the [test prerequisites](../../docs/TESTING.md) and run `npm run test:stream` from the repository root.
