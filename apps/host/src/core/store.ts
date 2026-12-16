import type { AgentLogKind, AgentLogLine, AgentTool, LaunchType, StoredChatMessage } from '@ownstream/shared';
import { mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import type { DatabaseSync, SQLInputValue, StatementSync } from 'node:sqlite';

export interface ActivityEntry {
  id: number;
  at: string;
  text: string;
}

/** A program the person at this PC allowed the website to start. */
export interface AllowedProgram {
  id: number;
  launch: LaunchType;
  target: string;
  allowedAt: string;
}

/** Everything the host keeps on this PC. Nothing in it is secret except the chat text. */
export interface HostStore {
  messages(conversationId: string): StoredChatMessage[];
  saveExchange(conversationId: string, question: StoredChatMessage, answer: StoredChatMessage): void;
  deleteConversation(conversationId: string): void;
  /** Deletes the messages of every conversation that is not in the list. Returns how many conversations went. */
  keepOnlyConversations(conversationIds: readonly string[]): number;

  addAgentLine(line: AgentLogLine): void;
  agentLines(taskId: string): AgentLogLine[];

  addActivity(at: string, text: string): ActivityEntry;
  /** Newest first. */
  activity(limit: number): ActivityEntry[];
  clearActivity(): void;

  setting(key: string): string | null;
  setSetting(key: string, value: string | null): void;

  isProgramAllowed(launch: LaunchType, target: string): boolean;
  allowProgram(launch: LaunchType, target: string): void;
  forgetProgram(id: number): void;
  allowedPrograms(): AllowedProgram[];

  /** This PC left the account: its chats, agent logs and allowed programs go with it. */
  clearAccountData(): void;
  close(): void;
}

const MAX_ACTIVITY_ROWS = 500;
const MAX_AGENT_TASKS = 100;

const SCHEMA = `
  PRAGMA secure_delete = ON;
  CREATE TABLE IF NOT EXISTS messages (
    position INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL,
    text TEXT NOT NULL,
    model TEXT,
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS messages_by_conversation ON messages (conversation_id, position);
  CREATE TABLE IF NOT EXISTS agent_lines (
    task_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    at TEXT NOT NULL,
    kind TEXT NOT NULL,
    text TEXT NOT NULL,
    tool TEXT,
    detail TEXT,
    PRIMARY KEY (task_id, seq)
  );
  CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, text TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS allowed_programs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    launch TEXT NOT NULL,
    target TEXT NOT NULL,
    allowed_at TEXT NOT NULL,
    UNIQUE (launch, target)
  );
`;

type Row = Record<string, string | number | null>;

/** The store as one SQLite file, using the SQLite that ships with Node.js (and so with Electron). */
export class SqliteStore implements HostStore {
  private readonly db: DatabaseSync;
  private readonly statements = new Map<string, StatementSync>();
  private closed = false;

  constructor(file: string) {
    this.db = file === ':memory:' ? openDatabase(file) : openOrReplace(file);
  }

  messages(conversationId: string): StoredChatMessage[] {
    const rows = this.all('SELECT id, role, text, model, at FROM messages WHERE conversation_id = ? ORDER BY position', conversationId);
    return rows.map((r) => ({
      id: String(r.id),
      role: r.role === 'user' ? 'user' : 'assistant',
      text: String(r.text),
      at: String(r.at),
      ...(r.model === null ? {} : { model: String(r.model) }),
    }));
  }

  saveExchange(conversationId: string, question: StoredChatMessage, answer: StoredChatMessage): void {
    const insert = 'INSERT INTO messages (id, conversation_id, role, text, model, at) VALUES (?, ?, ?, ?, ?, ?)';
    this.together(() => {
      for (const m of [question, answer]) this.run(insert, m.id, conversationId, m.role, m.text, m.model ?? null, m.at);
    });
  }

  deleteConversation(conversationId: string): void {
    this.run('DELETE FROM messages WHERE conversation_id = ?', conversationId);
  }

  keepOnlyConversations(conversationIds: readonly string[]): number {
    const keep = new Set(conversationIds);
    const gone = this.all('SELECT DISTINCT conversation_id AS id FROM messages')
      .map((r) => String(r.id))
      .filter((id) => !keep.has(id));
    this.together(() => gone.forEach((id) => this.deleteConversation(id)));
    return gone.length;
  }

  addAgentLine(line: AgentLogLine): void {
    this.run(
      'INSERT OR REPLACE INTO agent_lines (task_id, seq, at, kind, text, tool, detail) VALUES (?, ?, ?, ?, ?, ?, ?)',
      line.taskId,
      line.seq,
      line.at,
      line.kind,
      line.text,
      line.tool ?? null,
      line.detail ?? null,
    );
    if (line.seq === 0) this.forgetOldTasks();
  }

  agentLines(taskId: string): AgentLogLine[] {
    return this.all('SELECT * FROM agent_lines WHERE task_id = ? ORDER BY seq', taskId).map((r) => ({
      taskId: String(r.task_id),
      seq: Number(r.seq),
      at: String(r.at),
      kind: String(r.kind) as AgentLogKind,
      text: String(r.text),
      ...(r.tool === null ? {} : { tool: String(r.tool) as AgentTool }),
      ...(r.detail === null ? {} : { detail: String(r.detail) }),
    }));
  }

  addActivity(at: string, text: string): ActivityEntry {
    const id = Number(this.run('INSERT INTO activity (at, text) VALUES (?, ?)', at, text).lastInsertRowid);
    this.run('DELETE FROM activity WHERE id <= ?', id - MAX_ACTIVITY_ROWS);
    return { id, at, text };
  }

  activity(limit: number): ActivityEntry[] {
    return this.all('SELECT id, at, text FROM activity ORDER BY id DESC LIMIT ?', limit).map((r) => ({
      id: Number(r.id),
      at: String(r.at),
      text: String(r.text),
    }));
  }

  clearActivity(): void {
    this.run('DELETE FROM activity');
  }

  setting(key: string): string | null {
    const row = this.all('SELECT value FROM settings WHERE key = ?', key)[0];
    return row ? String(row.value) : null;
  }

  setSetting(key: string, value: string | null): void {
    if (value === null) this.run('DELETE FROM settings WHERE key = ?', key);
    else this.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', key, value);
  }

  isProgramAllowed(launch: LaunchType, target: string): boolean {
    return this.all('SELECT id FROM allowed_programs WHERE launch = ? AND target = ?', launch, target).length > 0;
  }

  allowProgram(launch: LaunchType, target: string): void {
    const insert = 'INSERT OR IGNORE INTO allowed_programs (launch, target, allowed_at) VALUES (?, ?, ?)';
    this.run(insert, launch, target, new Date().toISOString());
  }

  forgetProgram(id: number): void {
    this.run('DELETE FROM allowed_programs WHERE id = ?', id);
  }

  allowedPrograms(): AllowedProgram[] {
    return this.all('SELECT id, launch, target, allowed_at FROM allowed_programs ORDER BY id').map((r) => ({
      id: Number(r.id),
      launch: String(r.launch) as LaunchType,
      target: String(r.target),
      allowedAt: String(r.allowed_at),
    }));
  }

  clearAccountData(): void {
    this.together(() => {
      for (const table of ['messages', 'agent_lines', 'allowed_programs']) this.run(`DELETE FROM ${table}`);
    });
  }

  /** Work that was still on its way when the app quits finds an empty store instead of an error. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.statements.clear();
    this.db.close();
  }

  /** Agent logs can hold file names and note text, so only those of the latest tasks are kept. */
  private forgetOldTasks(): void {
    this.run(
      `DELETE FROM agent_lines WHERE task_id NOT IN (
         SELECT task_id FROM agent_lines WHERE seq = 0 ORDER BY at DESC LIMIT ${MAX_AGENT_TASKS})`,
    );
  }

  private prepare(sql: string): StatementSync {
    let statement = this.statements.get(sql);
    if (!statement) {
      statement = this.db.prepare(sql);
      this.statements.set(sql, statement);
    }
    return statement;
  }

  private run(sql: string, ...values: SQLInputValue[]) {
    if (this.closed) return { changes: 0, lastInsertRowid: 0 };
    return this.prepare(sql).run(...values);
  }

  private all(sql: string, ...values: SQLInputValue[]): Row[] {
    return this.closed ? [] : (this.prepare(sql).all(...values) as Row[]);
  }

  private together(work: () => void): void {
    if (this.closed) return;
    this.db.exec('BEGIN');
    try {
      work();
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
}

function openDatabase(file: string): DatabaseSync {
  // Asked for at run time, because bundlers do not know this built-in module yet.
  const sqlite = process.getBuiltinModule?.('node:sqlite');
  if (!sqlite) throw new Error('This Node.js version has no built-in SQLite. Use Node.js 22.13 or newer.');
  const db = new sqlite.DatabaseSync(file);
  try {
    db.exec(SCHEMA);
  } catch (err) {
    db.close();
    throw err;
  }
  return db;
}

/** A damaged file (for example after a power cut) is put aside, so the app still starts. */
function openOrReplace(file: string): DatabaseSync {
  mkdirSync(dirname(file), { recursive: true });
  try {
    return openDatabase(file);
  } catch (err) {
    if (!/not a database|malformed/i.test((err as Error).message)) throw err;
    renameSync(file, `${file}.damaged-${Date.now()}`);
    return openDatabase(file);
  }
}
