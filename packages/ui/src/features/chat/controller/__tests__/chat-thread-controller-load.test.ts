/** Loading a chat: the REST seed, the facade attach, and the side-band subscription. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));

import { getChat, getChatWorkflowRuns, resumeChat } from '../../../../lib/api/chats';
import { AcpChatController } from '../acp-chat-controller';
import {
  CHAT_ID,
  makeChat,
  makeController,
  makeFakeAcpClient,
  makeFakeWs,
  makeMsg,
  PORT,
  SESSION_CWD,
} from './acp-test-kit';

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getChat).mockReset().mockResolvedValue(makeChat());
});

it('captures a failed seed, retries it on the next load, and fetches again after that only on refresh', async () => {
  const boom = new Error('boom');
  vi.mocked(getChat)
    .mockRejectedValueOnce(boom)
    .mockResolvedValueOnce(makeChat({ model: 'opus' }));
  const { ctrl } = makeController();

  await ctrl.load();
  expect(ctrl.getState().loadState).toEqual({ type: 'error', error: boom });

  await ctrl.load();
  expect(ctrl.getState().loadState.type).toBe('ready');
  expect(ctrl.getState().chatConfig?.model).toBe('opus');

  await ctrl.load();
  expect(getChat).toHaveBeenCalledTimes(2);
  await ctrl.refresh();
  expect(getChat).toHaveBeenCalledTimes(3);
});

const retried = (historyRetry: true | string) =>
  expect.objectContaining({ sessionId: CHAT_ID, cwd: SESSION_CWD, replayFrom: { type: 'start' }, historyRetry });

it('asks for the history again when its replay failed, and for one segment of it on request', async () => {
  const { ctrl, acpClient } = makeController();
  const resume = vi.spyOn(acpClient, 'resume');
  resume.mockRejectedValueOnce({ code: -32603, message: 'invalid paginated history lineage' });
  await ctrl.load();
  expect(ctrl.getState().loadState.type).toBe('error');

  await ctrl.refresh();
  expect(resume).toHaveBeenCalledTimes(2);
  expect(resume).toHaveBeenLastCalledWith(retried(true));
  expect(ctrl.getState().loadState.type).toBe('ready');

  await ctrl.retrySegmentHistory('segment-2');
  expect(resume).toHaveBeenLastCalledWith(retried('segment-2'));
});

it('tells state listeners of a change until they leave, without opening a live subscription', async () => {
  const { ctrl } = makeController();
  const listener = vi.fn();
  const leave = ctrl.subscribeState(listener);

  await ctrl.load();
  expect(listener).toHaveBeenCalled();
  expect(resumeChat).not.toHaveBeenCalled();

  leave();
  listener.mockClear();
  await ctrl.refresh();
  expect(listener).not.toHaveBeenCalled();
});

it('opens one live subscription for all its viewers, warming the chat, until the last one leaves', () => {
  const { ctrl, ws } = makeController();
  const subscribe = vi.spyOn(ws.fakeClient, 'subscribe');
  const unsubscribe = vi.spyOn(ws.fakeClient, 'unsubscribe');

  const leaveFirst = ctrl.subscribeLive();
  const leaveSecond = ctrl.subscribeLive();
  expect(subscribe).toHaveBeenCalledOnce();
  expect(resumeChat).toHaveBeenCalledWith(PORT, CHAT_ID, { waitFor: 'transcript', initialWindow: true });

  leaveFirst();
  leaveFirst();
  expect(unsubscribe).not.toHaveBeenCalled();
  leaveSecond();
  leaveSecond();
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it.each(['before', 'after'])(
  'loads a chat opened offline by itself when its load failed %s the socket opened',
  async (when) => {
    let fail!: () => void;
    vi.mocked(getChat).mockReturnValueOnce(new Promise((_, reject) => (fail = () => reject(new Error('offline')))));
    const socket = { connected: false, active: false };
    const { ctrl, ws, acpClient } = makeController(CHAT_ID, socket);
    const connection = (connected: boolean) => {
      socket.connected = connected;
      ws.connectionListeners.forEach((listener) => listener());
    };
    ctrl.subscribeLive();
    ctrl.setActive(true);
    connection(false);
    if (when === 'before') {
      fail();
      await ctrl.load();
      expect(ctrl.getState().loadState.type).toBe('error');
    }
    connection(true);
    if (when === 'after') fail();

    await vi.waitFor(() => expect(ctrl.getState().loadState.type).toBe('ready'));
    expect(acpClient.resumeCalls).toHaveLength(1);
  },
);

it.each(['the socket comes back', 'the chat is opened again'])(
  'shows a workflow that ended unheard as completed once %s',
  async (how) => {
    const workflow = (status: ClaudeWorkflowRun['status']): ClaudeWorkflowRun[] => [
      { taskId: 'wf', status, source: 'snapshot', totalTokens: 0, durationMs: 0, phases: [], agents: [] },
    ];
    vi.mocked(getChatWorkflowRuns)
      .mockResolvedValueOnce(workflow('running'))
      .mockResolvedValueOnce(workflow('completed'));
    const socket = { connected: true };
    const { ctrl, ws } = makeController(CHAT_ID, socket);
    const leave = ctrl.subscribeLive();
    await ctrl.load();
    await vi.waitFor(() => expect(ctrl.getState().workflowRuns.wf?.status).toBe('running'));

    if (how === 'the chat is opened again') {
      leave();
      ctrl.subscribeLive();
    } else {
      for (const connected of [false, true]) {
        socket.connected = connected;
        ws.connectionListeners.forEach((listener) => listener());
      }
    }
    await vi.waitFor(() => expect(ctrl.getState().workflowRuns.wf?.status).toBe('completed'));
  },
);

it('keeps a workflow update that arrived while the runs were being read', async () => {
  const run = (taskId: string, status: ClaudeWorkflowRun['status']): ClaudeWorkflowRun => {
    const empty = { totalTokens: 0, durationMs: 0, phases: [], agents: [] };
    return { taskId, status, source: 'snapshot', ...empty };
  };
  let answer!: (runs: ClaudeWorkflowRun[]) => void;
  vi.mocked(getChatWorkflowRuns).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const { ctrl, ws } = makeController();
  ctrl.subscribeLive();
  await ctrl.load();
  await vi.waitFor(() => expect(getChatWorkflowRuns).toHaveBeenCalled());

  ws.pushEvent({ type: 'claude_workflow.run.updated', chatId: CHAT_ID, run: run('wf', 'completed') });
  answer([run('wf', 'running'), run('other', 'running')]);

  await vi.waitFor(() => expect(ctrl.getState().workflowRuns.other?.status).toBe('running'));
  expect(ctrl.getState().workflowRuns.wf?.status).toBe('completed');
});

it('resumes a side chat of a scratch chat in the directory its record names, on load and on a later send', async () => {
  const home = '/data/scratch/parent-1';
  const side = { id: 'side-1', projectId: 'none', noProject: true, temporary: true, parentChatId: 'parent-1' };
  vi.mocked(getChat).mockResolvedValue(makeChat({ ...side, scratchPath: home }));
  const acpClient = Object.assign(makeFakeAcpClient(), { sessionCapabilities: { scratchRoot: '/data/scratch' } });
  const ctrl = new AcpChatController(side.id, PORT, makeFakeWs().fakeClient, () => acpClient);
  ctrl.setActive(true);

  await ctrl.load();
  acpClient.bumpConnectionGenerationSilently();
  await ctrl.sendMessage(makeMsg('hi'));

  expect(acpClient.resumeCalls.map(({ cwd }) => cwd)).toEqual([home, home]);
  expect(acpClient.promptCalls).toHaveLength(1);
});
