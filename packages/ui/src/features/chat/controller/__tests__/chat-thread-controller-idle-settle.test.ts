/** A send in the moments after a turn's idle, while that idle is still settling, that never starts a turn of its own. */
import { beforeEach, expect, it, vi } from 'vitest';
import { PROMPT_REFUSED } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));

import { uploadAttachments } from '../../../../lib/api/attachments';
import { getChat } from '../../../../lib/api/chats';
import {
  CHAT_ID,
  flushMicrotasks,
  makeChat,
  makeCompleteAttachment,
  makeController,
  makeMsg,
  userMessageUpdate,
} from './acp-test-kit';

const REFUSED = {
  code: PROMPT_REFUSED,
  message: 'Prompt refused',
  data: { '_mainframe.dev': { reason: 'The agent is not ready', neverDelivered: true } },
};
const WITHDRAWN = {
  code: -32800,
  message: 'Request cancelled',
  data: { '_mainframe.dev': { withdrawn: 'session_cancel' } },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(uploadAttachments).mockResolvedValue(['att-1']);
  vi.mocked(getChat).mockResolvedValue(makeChat({ isRunning: false, processState: 'idle' }));
});

/** Runs one turn the daemon confirms, and ends it: its idle has only just arrived. */
async function afterTurn(rig: ReturnType<typeof makeController>, call: number) {
  await rig.ctrl.sendMessage(makeMsg('ship it'));
  rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'running' });
  rig.acpClient.emitUpdate(CHAT_ID, userMessageUpdate('m-1', 'ship it'));
  rig.acpClient.promptCalls[call]!.insert('m-1');
  await flushMicrotasks();
  rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'idle' });
}

it.each([
  { name: 'its files fail to upload', answer: 'upload' },
  { name: 'the daemon refuses it', answer: 'refuse' },
] as const)('ends the run a send right after the idle took over, when $name', async ({ answer }) => {
  const rig = makeController();
  await afterTurn(rig, 0);

  if (answer === 'upload') {
    vi.mocked(uploadAttachments).mockRejectedValueOnce(new Error('boom'));
    await expect(rig.ctrl.sendMessage(makeMsg('and this', [makeCompleteAttachment('plan.png')]))).rejects.toThrow();
  } else {
    await rig.ctrl.sendMessage(makeMsg('and this'));
    rig.acpClient.promptCalls[1]!.refuse(REFUSED);
  }

  await vi.waitFor(() => expect(rig.ctrl.getState().runState.type).toBe('error'));
});

it.each([
  { name: 'refused', error: REFUSED, run: 'error' },
  { name: 'withdrawn', error: WITHDRAWN, run: 'idle' },
] as const)('ends the run a Retry of a known failure right after the idle took over, $name', async ({ error, run }) => {
  const rig = makeController();
  await rig.ctrl.sendMessage(makeMsg('first'));
  rig.acpClient.promptCalls[0]!.refuse(REFUSED);
  await vi.waitFor(() =>
    expect(Object.values(rig.ctrl.getState().pendingUserMessages)).toMatchObject([{ status: 'failed' }]),
  );
  const [failed] = Object.values(rig.ctrl.getState().pendingUserMessages);
  expect(failed!.deliveryUnknown).toBeUndefined();
  await afterTurn(rig, 1);

  await rig.ctrl.retryMessage(failed!.clientId);
  rig.acpClient.promptCalls[2]!.refuse(error);

  await vi.waitFor(() => expect(rig.ctrl.getState().runState.type).toBe(run));
});
