/** Loading a chat: the REST seed, the facade attach, and the side-band subscription. */
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));

import { getChat, resumeChat } from '../../../../lib/api/chats';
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
