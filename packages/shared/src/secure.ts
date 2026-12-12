// What is inside the encrypted messages (docs/BUILD_PLAN.md).
// These objects are sealed with seal() before they are sent, so the server only ever sees { channelId, iv, ct }.
// The website and the host app are both built against this file.
import type { AgentTool } from './enums';

/** Longest question the host accepts, in characters. */
export const MAX_QUESTION_LENGTH = 8000;
/** The host sends one encrypted chat:chunk about every 50 ms while the model writes. */
export const CHUNK_INTERVAL_MS = 50;
export const DEFAULT_MODEL = 'qwen2.5:3b';
/** A sealed message must stay well under the server's 256 KB limit, so long replies to the browser are split. */
export const MAX_PLAINTEXT_CHARS = 60_000;

export interface SecurePersona {
  name: string;
  systemPrompt: string;
}

export interface StoredChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  /** ISO date and time. */
  at: string;
  /** Set on replies: the model that wrote it. */
  model?: string;
}

// ---- Browser to host -------------------------------------------------------------------------

/** Sealed inside chat:msg. requestId is made by the browser and repeated in every answer. */
export type ChatRequest =
  | {
      type: 'ask';
      requestId: string;
      conversationId: string;
      text: string;
      model: string;
      persona: SecurePersona | null;
      creativity: number;
    }
  /** Stop writing the reply to an earlier question. */
  | { type: 'stop'; requestId: string }
  /** Read the saved messages of one conversation from the host's local store. */
  | { type: 'history'; requestId: string; conversationId: string }
  /** List the models installed on the host. */
  | { type: 'models'; requestId: string };

/** Sealed inside agent:log_fetch. */
export interface AgentLogRequest {
  requestId: string;
  taskId: string;
}

// ---- Host to browser -------------------------------------------------------------------------

/** Sealed inside chat:chunk. seq starts at 0 and grows by 1 for each request. */
export type ChatChunk =
  | { type: 'text'; requestId: string; seq: number; text: string }
  | { type: 'history'; requestId: string; seq: number; messages: StoredChatMessage[] };

/** Sealed inside chat:done. chunks is how many chat:chunk messages came before it. */
export type ChatDone =
  | {
      type: 'reply';
      requestId: string;
      chunks: number;
      message: { id: string; at: string; model: string };
      stopped: boolean;
      /** How fast the model wrote, when Ollama reports it. */
      tokensPerSecond: number | null;
    }
  | { type: 'history'; requestId: string; chunks: number }
  | { type: 'models'; requestId: string; chunks: number; models: string[] };

/** Sealed inside chat:error. requestId is null when the host could not read the request at all. */
export interface ChatFailure {
  type: 'error';
  requestId: string | null;
  message: string;
}

export type AgentLogKind = 'info' | 'tool' | 'approval' | 'result' | 'error';

export interface AgentLogLine {
  taskId: string;
  /** Starts at 0 for each task. */
  seq: number;
  at: string;
  kind: AgentLogKind;
  text: string;
  tool?: AgentTool;
  /** More to show under the line, for example the text the agent wants to write. */
  detail?: string;
}

/** Sealed inside agent:step. requestId is set when the lines answer an agent:log_fetch. */
export type AgentStepMessage =
  | { type: 'line'; line: AgentLogLine; requestId?: string }
  | { type: 'log_end'; taskId: string; requestId: string; lines: number };

// ---- Checks used by the host on what it decrypts ---------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_ID = /^[A-Za-z0-9-]{1,64}$/;
const MODEL = /^[A-Za-z0-9._:/-]{1,60}$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

/** Returns a clean copy with only the expected fields, or null. */
export function parseChatRequest(body: unknown): ChatRequest | null {
  if (!isObj(body) || typeof body.requestId !== 'string' || !REQUEST_ID.test(body.requestId)) return null;
  const { requestId } = body;
  if (body.type === 'stop') return { type: 'stop', requestId };
  if (body.type === 'models') return { type: 'models', requestId };

  const { conversationId } = body;
  if (typeof conversationId !== 'string' || !UUID.test(conversationId)) return null;
  if (body.type === 'history') return { type: 'history', requestId, conversationId };
  if (body.type !== 'ask') return null;

  const { text, model, creativity } = body;
  if (!isText(text, MAX_QUESTION_LENGTH)) return null;
  if (typeof model !== 'string' || !MODEL.test(model)) return null;
  if (typeof creativity !== 'number' || !Number.isFinite(creativity) || creativity < 0 || creativity > 1.5) return null;
  const persona = parsePersona(body.persona);
  if (persona === undefined) return null;
  return { type: 'ask', requestId, conversationId, text, model, persona, creativity };
}

function parsePersona(value: unknown): SecurePersona | null | undefined {
  if (value === null || value === undefined) return null;
  if (!isObj(value) || !isText(value.name, 60) || !isText(value.systemPrompt, 4000)) return undefined;
  return { name: value.name, systemPrompt: value.systemPrompt };
}

export function parseAgentLogRequest(body: unknown): AgentLogRequest | null {
  if (!isObj(body) || typeof body.requestId !== 'string' || !REQUEST_ID.test(body.requestId)) return null;
  if (typeof body.taskId !== 'string' || !UUID.test(body.taskId)) return null;
  return { requestId: body.requestId, taskId: body.taskId };
}
