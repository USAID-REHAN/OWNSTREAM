import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

/** Ollama itself, the program. The app starts it when nobody else has. */
export interface OllamaProgram {
  /** The path of the program, or null when Ollama is not installed. */
  find(): string | null;
  /** Starts the Ollama server without a window, listening on the address of url. Null when this app may not start it. */
  start?(path: string, url: string): RunningOllama;
}

export interface RunningOllama {
  /** Ends the server and the model runners it started. */
  stop(): void;
  exited: Promise<void>;
}

const PROGRAM = process.platform === 'win32' ? 'ollama.exe' : 'ollama';

/** The places the Ollama installer uses, then every folder on the PATH (D:\Ollama\App on the gaming PC). */
export function findOllama(env: NodeJS.ProcessEnv = process.env): string | null {
  const folders = [
    ...(env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, 'Programs', 'Ollama')] : []),
    ...(env.ProgramFiles ? [join(env.ProgramFiles, 'Ollama')] : []),
    ...(env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean),
  ];
  for (const folder of folders) {
    const path = join(folder, PROGRAM);
    if (existsSync(path)) return path;
  }
  return null;
}

/** "ollama serve" as a hidden child of this app. It gets the same settings as a start by hand, such as OLLAMA_MODELS. */
export function ollamaOnThisPc(): OllamaProgram {
  return {
    find: () => findOllama(),
    start(path, url) {
      const { host } = new URL(url);
      const child = spawn(path, ['serve'], { windowsHide: true, stdio: 'ignore', env: { ...process.env, OLLAMA_HOST: host } });
      const exited = new Promise<void>((resolve) => {
        child.once('exit', () => resolve());
        child.once('error', () => resolve());
      });
      return {
        exited,
        stop() {
          if (child.exitCode !== null || !child.pid) return;
          // The server starts one runner per model; /T ends them with it, so their memory is free for the game.
          if (process.platform === 'win32') execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => undefined);
          else child.kill();
        },
      };
    },
  };
}
