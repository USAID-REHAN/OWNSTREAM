import type { AgentLogLine, AgentTool } from '@ownstream/shared';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TestBrowser } from './helpers/browser';
import { sleep, useTool } from './helpers/fake-ollama';
import { question, startHost, TestHost, until } from './helpers/host';

const ALL: AgentTool[] = ['list_files', 'read_file', 'write_note', 'run_script'];
const NOTE = { path: 'summary.md', content: '# Summary\nMILK and BREAD' };

describe('agent tasks', () => {
  let host: TestHost;
  afterEach(() => host.stop());

  const add = (extra: { instruction?: string; tools?: AgentTool[]; maxSteps?: number; timeLimitSeconds?: number; title?: string } = {}) =>
    host.server.addTask({ instruction: 'Summarise my notes', workspaceFolder: host.workspace, tools: ALL, ...extra });
  const task = (id: string) => host.server.tasks.get(id)!;
  const ended = (id: string, timeoutMs?: number) => until(() => ['done', 'failed', 'cancelled'].includes(task(id).status), 'the task to end', timeoutMs);
  const log = (id: string): AgentLogLine[] => host.store.agentLines(id);
  const note = () => join(host.workspace, 'summary.md');

  it('reads, asks, writes exactly what was approved and reports only plain facts', async () => {
    host = await startHost();
    writeFileSync(join(host.workspace, 'a.md'), 'Buy MILK');
    const tab = await TestBrowser.open(host.server);
    host.ollama.script(useTool('list_files', {}), useTool('read_file', { path: 'a.md' }), useTool('write_note', NOTE), { text: 'I wrote summary.md about MILK.' });
    const id = add();

    const asked = await question(host, 'agent');
    expect(asked.detail).toBe(`File: summary.md\n\n${NOTE.content}`);
    expect(task(id).status).toBe('waiting_approval');
    expect(existsSync(note())).toBe(false);
    expect(host.controller.state.agent).toMatchObject({ taskId: id, status: 'waiting_approval', steps: 3 });

    await host.server.decide(id, 'approve');
    await ended(id);
    expect(readFileSync(note(), 'utf8')).toBe(NOTE.content);
    expect(task(id)).toMatchObject({ status: 'done', summary: 'Finished in 3 steps: looked in 1 folder, read 1 file, wrote 1 note.' });
    expect(host.controller.state.approvals).toEqual([]);

    const lines = log(id);
    expect(lines.map((l) => l.seq)).toEqual(lines.map((_, i) => i));
    expect(lines.map((l) => l.kind)).toEqual(['info', 'tool', 'tool', 'approval', 'info', 'tool', 'result', 'info']);
    expect(lines[3]).toMatchObject({ tool: 'write_note', detail: asked.detail });
    expect(lines[6].text).toBe('I wrote summary.md about MILK.');

    // The model got the real results, and only the four tools.
    const last = host.ollama.chats.at(-1)!;
    expect(last.stream).toBe(false);
    expect(last.tools?.map((t) => t.function.name)).toEqual(ALL);
    expect(last.messages.filter((m) => m.role === 'tool').map((m) => m.content)).toEqual(['a.md (8 bytes)', 'Buy MILK', 'The note summary.md was written.']);

    // The open tab saw every line; the server, the events and the activity log saw no contents.
    await until(() => tab.steps().length === lines.length, 'all lines in the tab');
    expect(tab.steps()).toEqual(lines.map((line) => ({ type: 'line', line })));
    const seen = JSON.stringify([host.server.fromHost, host.events, host.controller.state.activity]);
    expect(seen).not.toMatch(/MILK|BREAD|summary\.md/);
    tab.close();
  });

  it('replays the saved log to a tab that opens later', async () => {
    host = await startHost();
    host.ollama.script(useTool('list_files', {}), { text: 'Nothing there.' });
    const id = add();
    await ended(id);
    const tab = await TestBrowser.open(host.server);
    await tab.send('agent:log_fetch', { requestId: 'f1', taskId: id });
    await until(() => tab.steps().some((s) => s.type === 'log_end'), 'the end of the log');
    const lines = log(id);
    expect(tab.steps()).toEqual([...lines.map((line) => ({ type: 'line', line, requestId: 'f1' })), { type: 'log_end', taskId: id, requestId: 'f1', lines: lines.length }]);

    await tab.send('agent:log_fetch', { requestId: 'f2', taskId: randomUUID() });
    await until(() => tab.steps().length === lines.length + 2, 'the empty log');
    expect(tab.steps().at(-1)).toMatchObject({ type: 'log_end', requestId: 'f2', lines: 0 });
    tab.close();
  });

  it('writes nothing when the user refuses, and tells the model', async () => {
    host = await startHost();
    host.ollama.script(useTool('write_note', NOTE), { text: 'Understood.' });
    const id = add();
    await question(host, 'agent');
    await host.server.decide(id, 'reject');
    await ended(id);
    expect(existsSync(note())).toBe(false);
    expect(task(id)).toMatchObject({ status: 'done', summary: 'Finished in 1 step: 1 step not approved.' });
    expect(host.ollama.chats[1].messages.at(-1)).toMatchObject({ role: 'tool', content: expect.stringMatching(/did not approve/) });
  });

  it('lets the person at the PC approve, and tells the server before it goes on', async () => {
    host = await startHost();
    host.ollama.script(useTool('write_note', NOTE), { text: 'ok' });
    const id = add();
    const { id: approval } = await question(host, 'agent');
    expect(await host.controller.run({ cmd: 'approve', id: approval })).toBeNull();
    expect(host.server.sent('agent:decision')).toEqual([{ taskId: id, decision: 'approve' }]);
    await ended(id);
    expect(task(id).status).toBe('done');
    expect(existsSync(note())).toBe(true);
    expect(await host.controller.run({ cmd: 'approve', id: approval })).toMatch(/no longer open/);
  });

  it('does not act on an approval at the PC when the server refuses it', async () => {
    host = await startHost();
    host.ollama.script(useTool('write_note', NOTE), { text: 'ok' });
    const id = add();
    const { id: approval } = await question(host, 'agent');
    // The task ended on the server, for example because the server was restarted.
    task(id).status = 'failed';
    expect(await host.controller.run({ cmd: 'approve', id: approval })).toMatch(/already answered|closed/);
    await until(() => host.controller.state.agent === null, 'the task to stop here too');
    expect(existsSync(note())).toBe(false);
  });

  it('still works when the server is slow to change the status after an approval', async () => {
    host = await startHost();
    host.server.statusDelayMs = 60;
    host.ollama.script(useTool('write_note', NOTE), useTool('write_note', { ...NOTE, path: 'second.md' }), { text: 'ok' });
    const id = add();
    await question(host, 'agent');
    await host.server.decide(id, 'approve');
    await until(() => host.controller.state.approvals[0]?.detail?.includes('second.md') ?? false, 'the second question');
    await host.server.decide(id, 'approve');
    await ended(id);
    expect(task(id)).toMatchObject({ status: 'done', summary: 'Finished in 2 steps: wrote 2 notes.' });
  });

  it('stops the model at once when the task is cancelled, and runs the next one', async () => {
    host = await startHost();
    host.ollama.script({ hang: true }, useTool('list_files', {}), { text: 'ok' });
    const first = add();
    const second = add();
    await until(() => host.ollama.chats.length === 1, 'the model call');
    await host.server.decide(first, 'cancel');
    await until(() => host.ollama.aborted === 1, 'the model call to stop');
    await ended(second);
    expect(task(second).status).toBe('done');
    expect(host.server.sent('agent:finished')).toHaveLength(1);
    expect(log(first).at(-1)).toMatchObject({ kind: 'info', text: 'Cancelled from the website' });
  });

  it('closes the question when the task is cancelled while it waits', async () => {
    host = await startHost();
    host.ollama.script(useTool('write_note', NOTE));
    const id = add();
    await question(host, 'agent');
    await host.server.decide(id, 'cancel');
    await until(() => host.controller.state.approvals.length === 0 && host.controller.state.agent === null, 'the question to close');
    expect(existsSync(note())).toBe(false);
  });

  it('stops at the step limit after one last chance to answer', async () => {
    host = await startHost();
    host.ollama.script(useTool('list_files', {}));
    const id = add({ maxSteps: 3 });
    await ended(id);
    expect(host.ollama.chats).toHaveLength(4);
    expect(host.ollama.chats[3].tools).toBeUndefined();
    expect(task(id)).toMatchObject({ status: 'failed', summary: 'Stopped at the limit of 3 steps. Done so far: 3 steps: looked in 3 folders.' });

    host.ollama.script(useTool('list_files', {}), useTool('list_files', {}), { text: 'All done.' });
    const second = add({ maxSteps: 2 });
    await ended(second);
    expect(task(second).status).toBe('done');
  });

  it('never does more than 8 steps, also when the model asks for many tools at once', async () => {
    host = await startHost();
    host.ollama.script({ tools: Array.from({ length: 12 }, () => ({ name: 'list_files', arguments: {} })) }, { text: 'ok' });
    const id = add({ maxSteps: 100 });
    await ended(id);
    expect(log(id).filter((l) => l.kind === 'tool')).toHaveLength(8);
  });

  it('stops at the time limit, but time spent waiting for the user does not count', async () => {
    host = await startHost();
    host.ollama.script(useTool('write_note', NOTE), { text: 'ok' });
    const patient = add({ timeLimitSeconds: 2 });
    await question(host, 'agent');
    await sleep(2_200);
    await host.server.decide(patient, 'approve');
    await ended(patient);
    expect(task(patient).status).toBe('done');

    host.ollama.script({ hang: true });
    const slow = add({ timeLimitSeconds: 2 });
    await ended(slow);
    expect(task(slow)).toMatchObject({ status: 'failed', summary: expect.stringMatching(/time limit/) });
    await until(() => host.ollama.aborted === 1, 'the model call to stop');
  });

  it('fails the task when nobody answers the question', async () => {
    host = await startHost({ timings: { agentApprovalTimeoutMs: 60 } });
    host.ollama.script(useTool('write_note', NOTE));
    const id = add();
    await ended(id);
    expect(task(id)).toMatchObject({ status: 'failed', summary: expect.stringMatching(/Nobody answered/) });
    expect(existsSync(note())).toBe(false);
  });

  it('accepts tool calls that a small model prints as text', async () => {
    host = await startHost();
    writeFileSync(join(host.workspace, 'a.md'), 'Hello');
    host.ollama.script({ text: '```json\n{"name": "read_file", "arguments": {"path": "a.md"}}\n```' }, { text: 'It says hello.' });
    const id = add();
    await ended(id);
    expect(task(id)).toMatchObject({ status: 'done', summary: 'Finished in 1 step: read 1 file.' });
  });

  it.each(['..\\..\\secret.txt', '/etc/passwd', 'C:\\Windows\\win.ini', 'link/secret.txt', 'a.md:hidden', 'CON'])('refuses and logs the path %j (T13)', async (path) => {
    host = await startHost();
    const outside = join(dirname(host.workspace), 'data');
    writeFileSync(join(outside, 'secret.txt'), 'SECRET');
    symlinkSync(outside, join(host.workspace, 'link'), 'junction');
    host.ollama.script(useTool('read_file', { path }), useTool('write_note', { path, content: 'x' }), { text: 'I could not do it.' });
    const id = add();
    await ended(id);
    expect(log(id).filter((l) => l.kind === 'error' && l.tool)).toHaveLength(2);
    expect(host.ollama.chats[2].messages.filter((m) => m.role === 'tool').every((m) => m.content.startsWith('Error: '))).toBe(true);
    expect(JSON.stringify(host.ollama.chats)).not.toContain('SECRET');
    expect(task(id)).toMatchObject({ status: 'failed', summary: expect.stringMatching(/^Nothing was done/) });
    expect(host.server.sent('agent:approval')).toEqual([]);
    // The server hears that it happened, but never which path it was.
    const told = path === 'a.md:hidden' || path === 'CON' ? [] : [{ taskId: id, reason: 'path' }, { taskId: id, reason: 'path' }];
    expect(host.server.sent('agent:refused')).toEqual(told);
  });

  it('refuses a tool the task does not allow', async () => {
    host = await startHost();
    host.ollama.script(useTool('write_note', NOTE), { text: 'ok' });
    const id = add({ tools: ['list_files'] });
    await ended(id);
    expect(existsSync(note())).toBe(false);
    expect(log(id).some((l) => l.kind === 'error' && l.text.includes('not allowed in this task'))).toBe(true);
    expect(host.server.sent('agent:refused')).toEqual([{ taskId: id, reason: 'tool' }]);
  });

  it('runs only registered scripts, after an approval that shows what runs', { timeout: 60_000 }, async () => {
    host = await startHost();
    const type = process.platform === 'win32' ? 'ps1' : 'sh';
    writeFileSync(join(host.controller.scripts.folder, `hi.${type}`), 'echo "SCRIPT OUTPUT"');
    writeFileSync(join(host.controller.scripts.folder, 'scripts.json'), JSON.stringify([{ name: 'hi', file: `hi.${type}`, args: ['x'], description: 'Says hi' }]));
    host.ollama.script(useTool('run_script', { name: 'powershell -c calc' }), useTool('run_script', { name: 'hi' }), { text: 'ok' });
    const id = add();
    const asked = await question(host, 'agent');
    expect(asked.detail).toBe(`Script: hi\nWhat it does: Says hi\nFile: hi.${type} x\nRuns in: ${host.workspace}`);
    await host.server.decide(id, 'approve');
    await ended(id, 45_000);
    expect(task(id)).toMatchObject({ status: 'done', summary: 'Finished in 2 steps: ran 1 script, 1 step refused or failed.' });
    expect(log(id).find((l) => l.kind === 'tool')).toMatchObject({ tool: 'run_script', detail: 'SCRIPT OUTPUT' });
    expect(JSON.stringify(host.server.fromHost)).not.toContain('SCRIPT OUTPUT');
  });

  it('fails with a clear reason when the model does nothing useful, or cannot run', async () => {
    host = await startHost();
    host.ollama.script({ text: 'I am a SECRET-WORD model.' });
    const chatty = add();
    await ended(chatty);
    expect(host.ollama.chats).toHaveLength(2);
    expect(task(chatty)).toMatchObject({ status: 'failed', summary: expect.stringMatching(/without using any tool/) });

    host.ollama.script({ error: 'strange SECRET-WORD problem' });
    const broken = add();
    await ended(broken);
    expect(task(broken)).toMatchObject({ status: 'failed', summary: expect.stringMatching(/local model reported a problem/) });
    expect(log(broken).some((l) => l.text.includes('SECRET-WORD'))).toBe(true);

    host.ollama.installed = [];
    const missing = add();
    await ended(missing);
    expect(task(missing).summary).toMatch(/qwen2\.5:3b is not installed/);

    const noFolder = host.server.addTask({ instruction: 'x', workspaceFolder: join(host.workspace, 'missing') });
    await ended(noFolder);
    expect(task(noFolder).summary).toMatch(/workspace folder does not exist/);
    expect(JSON.stringify(host.server.sent('agent:finished'))).not.toContain('SECRET-WORD');
  });

  it('reports the end of a task again after a lost connection', async () => {
    host = await startHost();
    host.ollama.script({ hang: true }, { text: 'ok' });
    const id = add({ timeLimitSeconds: 2 });
    await until(() => host.ollama.chats.length === 1, 'the model call');
    // The server restarts: the task is still running in its database, as with the real one.
    const { port } = host.server;
    await host.server.stop();
    await until(() => host.controller.state.agent === null, 'the task to end while offline');
    task(id).status = 'running';
    await host.server.listen(port);
    await ended(id);
    expect(task(id)).toMatchObject({ status: 'failed', summary: expect.stringMatching(/time limit/) });
    const count = host.server.sent('agent:finished').length;
    await sleep(200);
    expect(host.server.sent('agent:finished')).toHaveLength(count);
  });

  it('gives up a report the server does not want any more', async () => {
    host = await startHost();
    // The server closes the task while the model is still answering.
    host.ollama.answer = () => {
      task(id).status = 'failed';
      return { text: 'ok' };
    };
    const id = add();
    await until(() => host.server.sent('agent:finished').length === 4, 'three more tries');
    await sleep(150);
    expect(host.server.sent('agent:finished')).toHaveLength(4);
  });

  it('gives up an old task when the server sends a new one', async () => {
    host = await startHost();
    host.ollama.script(useTool('write_note', NOTE), useTool('list_files', {}), { text: 'ok' });
    const old = add();
    await question(host, 'agent');
    host.server.host!.disconnect(true);
    await until(() => host.controller.state.server === 'connected' && host.server.host !== null && task(old).status === 'failed', 'the connection to return');
    const next = add();
    await ended(next);
    expect(task(next).status).toBe('done');
    expect(host.controller.state.approvals).toEqual([]);
    expect(existsSync(note())).toBe(false);
  });
});
