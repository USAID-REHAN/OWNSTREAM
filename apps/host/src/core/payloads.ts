import {
  AGENT_TOOLS,
  APP_MODES,
  AgentDecisionPayload,
  AgentRunPayload,
  AgentTool,
  AppMode,
  E2eWelcomePayload,
  LAUNCH_TYPES,
  LaunchType,
  RelayedPayload,
  STREAM_ENGINES,
  SessionRequestPayload,
  StreamEngine,
} from '@ownstream/shared';

/**
 * Checks on what the server sends. The host starts programs and touches files, so it does not trust the
 * shape of a message just because it came over its own connection. Each returns a clean copy or null.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Hard limits of an agent task, whatever the server asks for (Implementation Plan section 12.4). */
export const MAX_AGENT_STEPS = 8;
export const MAX_AGENT_SECONDS = 300;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v);
const isPositive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** mode:set reaches the host as { mode }, without the hostId the browser sent. */
export function parseMode(body: unknown): AppMode | null {
  return isObj(body) && isOneOf(APP_MODES, body.mode) ? body.mode : null;
}

/** e2e:hello reaches the host as { channelId, publicKey }. */
export function parseChannelHello(body: unknown): E2eWelcomePayload | null {
  if (!isObj(body) || !isUuid(body.channelId) || !isText(body.publicKey, 200)) return null;
  return { channelId: body.channelId, publicKey: body.publicKey };
}

export function parseChannelId(body: unknown): string | null {
  return isObj(body) && isUuid(body.channelId) ? body.channelId : null;
}

export function parseRelayed(body: unknown): RelayedPayload | null {
  if (!isObj(body) || !isUuid(body.channelId) || !isText(body.iv, 32) || !isText(body.ct, 256 * 1024)) return null;
  return { channelId: body.channelId, iv: body.iv, ct: body.ct };
}

export function parseConversationId(body: unknown): string | null {
  return isObj(body) && isUuid(body.conversationId) ? body.conversationId : null;
}

export function parseSessionId(body: unknown): string | null {
  return isObj(body) && isUuid(body.sessionId) ? body.sessionId : null;
}

export function parseTaskId(body: unknown): string | null {
  return isObj(body) && isUuid(body.taskId) ? body.taskId : null;
}

export function parseAgentRun(body: unknown): AgentRunPayload | null {
  if (!isObj(body) || !isUuid(body.taskId)) return null;
  if (!isText(body.title, 200) || !isText(body.instruction, 4000) || !isText(body.workspaceFolder, 300)) return null;
  if (!Array.isArray(body.tools) || !body.tools.every((t): t is AgentTool => isOneOf(AGENT_TOOLS, t))) return null;
  if (!isPositive(body.maxSteps) || !isPositive(body.timeLimitSeconds)) return null;
  return {
    taskId: body.taskId,
    title: body.title,
    instruction: body.instruction,
    tools: [...new Set(body.tools)],
    workspaceFolder: body.workspaceFolder,
    maxSteps: Math.max(1, Math.min(MAX_AGENT_STEPS, Math.floor(body.maxSteps))),
    timeLimitSeconds: Math.min(MAX_AGENT_SECONDS, body.timeLimitSeconds),
  };
}

export function parseAgentDecision(body: unknown): AgentDecisionPayload | null {
  if (!isObj(body) || !isUuid(body.taskId)) return null;
  if (body.decision !== 'approve' && body.decision !== 'reject' && body.decision !== 'cancel') return null;
  return { taskId: body.taskId, decision: body.decision };
}

export function parseSessionRequest(body: unknown): SessionRequestPayload | null {
  if (!isObj(body) || !isUuid(body.sessionId) || !isOneOf<StreamEngine>(STREAM_ENGINES, body.engine)) return null;
  const game = parseGame(body.game);
  const profile = parseProfile(body.profile);
  if (game === undefined || profile === undefined) return null;
  return {
    sessionId: body.sessionId,
    engine: body.engine,
    game,
    profile,
    // Anything other than a clear "no" means the person at the PC is asked.
    needsApproval: body.needsApproval !== false,
    idleTimeoutMinutes: isPositive(body.idleTimeoutMinutes) ? body.idleTimeoutMinutes : null,
  };
}

function parseGame(value: unknown): SessionRequestPayload['game'] | undefined {
  if (value === null || value === undefined) return null;
  if (!isObj(value) || !isUuid(value.id) || !isText(value.title, 300)) return undefined;
  if (!isOneOf<LaunchType>(LAUNCH_TYPES, value.launch) || !isText(value.launchTarget, 1000)) return undefined;
  return { id: value.id, title: value.title, launch: value.launch, launchTarget: value.launchTarget };
}

function parseProfile(value: unknown): SessionRequestPayload['profile'] | undefined {
  if (value === null || value === undefined) return null;
  if (!isObj(value)) return undefined;
  const { width, height, frameRate, bitrateKbps } = value;
  if (!isPositive(width) || !isPositive(height) || !isPositive(frameRate) || !isPositive(bitrateKbps)) return undefined;
  return { width, height, frameRate, bitrateKbps };
}
