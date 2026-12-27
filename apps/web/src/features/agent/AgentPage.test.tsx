import { AGENT_FOLDER, AgentLogLine, RealtimeEvent } from '@ownstream/shared';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { FakePc } from '@/test/fake-pc';
import { fakeApi, PC, renderPage } from '@/test/render';
import { AgentPage } from './AgentPage';

const TASK = {
  id: '44444444-4444-4444-8444-444444444444',
  hostDeviceId: PC.id,
  title: 'Summarise my notes',
  instruction: 'Read every file.',
  allowedTools: ['list_files', 'read_file', 'write_note'],
  workspaceFolder: AGENT_FOLDER,
  status: 'waiting_approval',
  resultSummary: null,
  createdAt: '2026-12-12T09:00:00Z',
  startedAt: '2026-12-12T09:00:01Z',
  finishedAt: null,
};
const line = (seq: number, change: Partial<AgentLogLine>): AgentLogLine => ({ taskId: TASK.id, seq, at: '2026-12-12T09:00:02Z', kind: 'info', text: '', ...change });

let pc: FakePc;
beforeEach(() => {
  pc = new FakePc();
  pc.onLogRequest = async ({ requestId }) => {
    await pc.reply(RealtimeEvent.AgentStep, { type: 'line', requestId, line: line(0, { kind: 'tool', text: 'Read exam.txt' }) });
    await pc.reply(RealtimeEvent.AgentStep, { type: 'line', requestId, line: line(1, { kind: 'approval', text: 'Wants to write summary.md', detail: 'Chapter 1 covers keys.' }) });
    await pc.reply(RealtimeEvent.AgentStep, { type: 'log_end', taskId: TASK.id, requestId, lines: 2 });
  };
});

describe('AgentPage', () => {
  it('shows exactly what will be written before the user can approve it (T12)', async () => {
    const user = userEvent.setup();
    const calls = fakeApi({ 'GET /devices': [PC], 'GET /agent-tasks': [TASK], [`PATCH /agent-tasks/${TASK.id}`]: { ...TASK, status: 'running' } });
    renderPage(<AgentPage />, { pc });

    expect(await screen.findByRole('button', { name: 'Approve' })).toBeDisabled();
    expect((await screen.findAllByText('Chapter 1 covers keys.')).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Approve' }));

    expect(calls.find((c) => c.route.startsWith('PATCH'))?.body).toEqual({ action: 'approve' });
  });

  it('adds live lines to the log and ignores lines of other tasks', async () => {
    fakeApi({ 'GET /devices': [PC], 'GET /agent-tasks': [{ ...TASK, status: 'running' }] });
    renderPage(<AgentPage />, { pc });
    await screen.findByText('Read exam.txt');

    await act(async () => {
      await pc.reply(RealtimeEvent.AgentStep, { type: 'line', line: line(2, { kind: 'result', text: 'Wrote summary.md' }) });
      await pc.reply(RealtimeEvent.AgentStep, { type: 'line', line: { ...line(3, { text: 'Not mine' }), taskId: 'another' } });
    });
    expect(await screen.findByText('Wrote summary.md')).toBeInTheDocument();
    expect(screen.queryByText('Not mine')).not.toBeInTheDocument();
  });

  it('creates a task with only the tools that were chosen', async () => {
    const user = userEvent.setup();
    const calls = fakeApi({ 'GET /devices': [PC], 'GET /agent-tasks': [], 'POST /agent-tasks': { ...TASK, status: 'queued' } });
    renderPage(<AgentPage />, { pc });

    await user.type(await screen.findByLabelText('Title'), 'Tidy');
    await user.type(screen.getByLabelText('What should it do?'), 'List the files');
    expect(screen.getByText(AGENT_FOLDER)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Folder/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /Read files/ }));
    await user.click(screen.getByRole('button', { name: 'Start task' }));

    expect(calls.find((c) => c.route === 'POST /agent-tasks')?.body).toEqual({
      hostDeviceId: PC.id,
      title: 'Tidy',
      instruction: 'List the files',
      workspaceFolder: AGENT_FOLDER,
      allowedTools: ['list_files'],
    });
  });
});
