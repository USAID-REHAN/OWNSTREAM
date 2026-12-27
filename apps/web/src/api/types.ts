import type {
  AccessRuleType,
  AgentTool,
  AlertEvent,
  AppMode,
  DeviceRole,
  LaunchType,
  SessionStatus,
  StreamEngine,
  TaskStatus,
} from '@ownstream/shared';

// What the server answers (dates arrive as ISO text).

export interface Me {
  id: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  telegramLinked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Device {
  id: string;
  name: string;
  role: DeviceRole;
  os: string | null;
  isOnline: boolean;
  currentMode: AppMode;
  lastSeenAt: string | null;
  createdAt: string;
}

export interface Game {
  id: string;
  title: string;
  rawgId: number | null;
  coverUrl: string | null;
  description: string | null;
  genres: string[];
  released: string | null;
  launch: LaunchType;
  launchTarget: string | null;
  hostDeviceId: string | null;
  profileId: string | null;
  isFavorite: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StreamProfile {
  id: string;
  name: string;
  width: number;
  height: number;
  frameRate: number;
  bitrateKbps: number;
  engine: StreamEngine;
}

export interface StreamSession {
  id: string;
  hostDeviceId: string;
  gameId: string | null;
  gameTitle: string | null;
  profileId: string | null;
  engine: StreamEngine;
  status: SessionStatus;
  startedAt: string | null;
  endedAt: string | null;
  lengthSeconds: number | null;
  avgFps: number | null;
  avgLatencyMs: number | null;
  note: string | null;
  createdAt: string;
}

export interface Persona {
  id: string;
  name: string;
  systemPrompt: string;
  creativity: number;
}

export interface Conversation {
  id: string;
  hostDeviceId: string | null;
  personaId: string | null;
  title: string;
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentTask {
  id: string;
  hostDeviceId: string;
  title: string;
  instruction: string;
  allowedTools: AgentTool[];
  workspaceFolder: string;
  status: TaskStatus;
  resultSummary: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface AlertRule {
  id: string;
  event: AlertEvent;
  enabled: boolean;
}

export interface AccessRule {
  id: string;
  ruleType: AccessRuleType;
  settings: Record<string, unknown>;
  enabled: boolean;
}

export interface TelegramLinkCode {
  code: string;
  expiresAt: string;
  link: string | null;
}

/** GET /admin/accounts, for admins only. */
export interface AccountsPage {
  total: number;
  page: number;
  perPage: number;
  totals: { pcs: number; pcsOnline: number; games: number; sessions: number };
  accounts: {
    id: string;
    email: string | null;
    /** Null when the profile of the account is missing. */
    displayName: string | null;
    isAdmin: boolean;
    createdAt: string;
    lastSignInAt: string | null;
    pcs: number;
    games: number;
    sessions: number;
  }[];
}

export interface AuditEntry {
  id: string;
  /** For example "device.paired". */
  action: string;
  entity: string | null;
  ip: string | null;
  createdAt: string;
}
