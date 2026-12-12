import { DEFAULT_MODEL } from '@ownstream/shared';

export const PRODUCTION_SERVER_URL = 'https://ownstream-server.onrender.com';
export const DEVELOPMENT_SERVER_URL = 'http://localhost:3000';
export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';

export interface HostConfig {
  /** Without a slash at the end. */
  serverUrl: string;
  ollamaUrl: string;
  defaultModel: string;
  /** Folder for the local database, the encrypted device token and the approved scripts. */
  dataDir: string;
}

export interface ConfigDefaults {
  /** True in the installed app, false when it runs from the source folder. */
  packaged: boolean;
  dataDir: string;
}

type Env = Record<string, string | undefined>;

/** Reads the settings from the environment. Throws an error with a plain message when one is wrong. */
export function loadConfig(env: Env, defaults: ConfigDefaults): HostConfig {
  const serverUrl = env.OWNSTREAM_SERVER_URL?.trim() || (defaults.packaged ? PRODUCTION_SERVER_URL : DEVELOPMENT_SERVER_URL);
  const ollamaUrl = env.OLLAMA_URL?.trim() || DEFAULT_OLLAMA_URL;
  const defaultModel = env.DEFAULT_MODEL?.trim() || DEFAULT_MODEL;
  if (!/^[A-Za-z0-9._:/-]{1,60}$/.test(defaultModel)) throw new Error('DEFAULT_MODEL is not a valid Ollama model name');

  return {
    serverUrl: checkServerUrl(serverUrl),
    ollamaUrl: checkOllamaUrl(ollamaUrl),
    defaultModel,
    dataDir: env.OWNSTREAM_DATA_DIR?.trim() || defaults.dataDir,
  };
}

/** The device token travels to this address, so plain http is only fine on this PC or the home network. */
function checkServerUrl(value: string): string {
  const url = parseHttpUrl(value, 'OWNSTREAM_SERVER_URL');
  if (url.protocol === 'http:' && !isLoopback(url.hostname) && !isHomeNetwork(url.hostname)) {
    throw new Error('OWNSTREAM_SERVER_URL must start with https:// unless the server is on this PC or the home network');
  }
  return url.origin;
}

/** Prompts are sent to this address in readable form, so it must never leave this PC. */
function checkOllamaUrl(value: string): string {
  const url = parseHttpUrl(value, 'OLLAMA_URL');
  if (!isLoopback(url.hostname)) throw new Error('OLLAMA_URL must point to this PC, for example http://127.0.0.1:11434');
  return url.origin;
}

function parseHttpUrl(value: string, name: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not a valid address`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`${name} must start with http:// or https://`);
  return url;
}

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname);
}

function isHomeNetwork(hostname: string): boolean {
  return /^(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}$/.test(hostname);
}
