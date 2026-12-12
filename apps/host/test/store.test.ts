import type { StoredChatMessage } from '@ownstream/shared';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SqliteStore } from '../src/core/store';
import { tempFolder } from './helpers/host';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
let id = 0;
const message = (role: 'user' | 'assistant', text: string): StoredChatMessage => ({ id: `m${id++}`, role, text, at: '2026-12-12T10:00:00.000Z' });

describe('local store', () => {
  let folder: string;
  let file: string;
  let store: SqliteStore;

  beforeEach(() => {
    folder = tempFolder();
    file = join(folder, 'data', 'ownstream.db');
    store = new SqliteStore(file);
  });
  afterEach(() => {
    store.close();
    rmSync(folder, { recursive: true, force: true });
  });

  it('keeps messages in order and gives them back after a restart', () => {
    const question = message('user', 'What is ECDH? میں');
    const answer = { ...message('assistant', 'A key exchange.'), model: 'qwen2.5:3b' };
    store.saveExchange(A, question, answer);
    store.close();
    store = new SqliteStore(file);
    expect(store.messages(A)).toEqual([question, answer]);
    expect(store.messages(B)).toEqual([]);
  });

  it('deletes the conversations the server no longer has, and their text is really gone from the file', () => {
    store.saveExchange(A, message('user', 'keep me'), message('assistant', 'yes'));
    store.saveExchange(B, message('user', 'SECRET-TEXT-42'), message('assistant', 'ok'));
    expect(readFileSync(file).includes('SECRET-TEXT-42')).toBe(true);
    expect(store.keepOnlyConversations([A])).toBe(1);
    expect(store.messages(A)).toHaveLength(2);
    expect(store.messages(B)).toEqual([]);
    expect(readFileSync(file).includes('SECRET-TEXT-42')).toBe(false);
  });

  it('keeps agent lines, settings and allowed programs', () => {
    const line = { taskId: A, seq: 0, at: '2026-12-12T10:00:00.000Z', kind: 'tool' as const, text: 'Read x', tool: 'read_file' as const, detail: 'd' };
    store.addAgentLine(line);
    store.addAgentLine({ ...line, seq: 1, kind: 'info', tool: undefined, detail: undefined });
    expect(store.agentLines(A)[0]).toEqual(line);
    expect(store.agentLines(A)[1]).not.toHaveProperty('tool');

    store.setSetting('paused', '1');
    expect(store.setting('paused')).toBe('1');
    store.setSetting('paused', null);
    expect(store.setting('paused')).toBeNull();

    store.allowProgram('exe', 'C:\\Games\\a.exe');
    store.allowProgram('exe', 'C:\\Games\\a.exe');
    expect(store.isProgramAllowed('exe', 'C:\\Games\\a.exe')).toBe(true);
    expect(store.isProgramAllowed('command', 'C:\\Games\\a.exe')).toBe(false);
    const [program] = store.allowedPrograms();
    expect(store.allowedPrograms()).toHaveLength(1);
    store.forgetProgram(program.id);
    expect(store.isProgramAllowed('exe', 'C:\\Games\\a.exe')).toBe(false);
  });

  it('keeps only the latest activity', () => {
    // In memory, because each entry is written to the disk on its own and this test needs 510 of them.
    store.close();
    store = new SqliteStore(':memory:');
    for (let i = 0; i < 510; i++) store.addActivity('2026-12-12T10:00:00.000Z', `entry ${i}`);
    const all = store.activity(1000);
    expect(all).toHaveLength(500);
    expect(all[0].text).toBe('entry 509');
  });

  it('starts with an empty store when the file is damaged, and keeps the damaged file', () => {
    store.close();
    writeFileSync(file, 'this is not a database, it is a text file that is long enough to be read as one');
    store = new SqliteStore(file);
    expect(store.messages(A)).toEqual([]);
    expect(readdirSync(join(folder, 'data')).some((name) => name.includes('.damaged-'))).toBe(true);
  });
});
