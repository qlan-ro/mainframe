// @vitest-environment jsdom
/** What a Stop gives back: each prompt it withdrew comes back once, to the window that sent it. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MainframeCapabilities, PromptDraft, QueuedMessageRef } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));

import { getChat } from '../../../../lib/api/chats';
import { useHeldQueue } from '../../composer/queue/held-queue-store';
import { CHAT_ID, flushMicrotasks, makeChat, makeController, makeMsg, userMessageUpdate } from './acp-test-kit';

const SENT_AT = '2026-11-24T10:00:05.000Z';
const QUEUED_AT = '2026-11-24T10:00:06.000Z';
const QUEUE: MainframeCapabilities = { queuedPrompts: true };
const heldRows = () => useHeldQueue.getState().byChat[CHAT_ID] ?? [];
/** What a reload would find. */
const storedRows = () => JSON.parse(localStorage.getItem('mf:held-queue') ?? '{}').state?.byChat?.[CHAT_ID] ?? [];
const draft = (messageId: string, content: string): PromptDraft => ({ messageId, content, timestamp: QUEUED_AT });
/** How the daemon answers a prompt a Stop withdrew; `draft` when it agreed to send copies. */
const withdrawn = (copy?: PromptDraft) => ({
  code: -32800,
  message: 'Request cancelled',
  data: { '_mainframe.dev': { withdrawn: 'session_cancel', ...(copy && { draft: copy }) } },
});
const queued = (messageId: string, content: string, second: number): QueuedMessageRef => ({
  messageId,
  chatId: CHAT_ID,
  uuid: `u-${messageId}`,
  content,
  timestamp: `2026-11-24T10:00:0${second}.000Z`,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getChat).mockResolvedValue(null as never);
  localStorage.clear();
  useHeldQueue.setState({ byChat: {} });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(SENT_AT));
});
afterEach(() => void vi.useRealTimers());

async function running(adapterId: string, capabilities: MainframeCapabilities | null = QUEUE) {
  vi.mocked(getChat).mockResolvedValueOnce(makeChat({ adapterId }));
  const rig = makeController(CHAT_ID, { capabilities });
  await rig.ctrl.load();
  rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'running' });
  return rig;
}

it.each(['claude', 'codex', 'mock'])(
  'gives back what a %s Stop withdrew once each, as last edited on any device, across a reload',
  async (adapterId) => {
    useHeldQueue.getState().hold(CHAT_ID, queued('b', 'B', 1));
    useHeldQueue.getState().hold(CHAT_ID, queued('c', 'C', 2));
    const { ctrl, acpClient } = await running(adapterId);
    await ctrl.sendHeld('b');
    await ctrl.sendHeld('c');
    expect(heldRows()).toEqual([]);
    acpClient.emitQueueState(CHAT_ID, [queued('qb', 'B, reworded', 8), queued('qc', 'C', 9)]);

    await ctrl.cancel();
    acpClient.promptCalls[0]!.refuse(withdrawn(draft('qb', 'B, reworded')));
    acpClient.promptCalls[1]!.refuse(withdrawn(draft('qc', 'C')));
    acpClient.emitQueueState(CHAT_ID, []);
    await flushMicrotasks();

    const back = [
      { messageId: 'qb', content: 'B, reworded' },
      { messageId: 'qc', content: 'C' },
    ];
    expect(heldRows()).toMatchObject(back);
    expect(storedRows()).toMatchObject(back);
  },
);

it.each([
  ['its own words when the daemon sends no copies', null, { content: 'after this', timestamp: SENT_AT }],
  ['the daemon’s copy', QUEUE, { messageId: 'q-1', content: 'after this, edited', timestamp: QUEUED_AT }],
])('gives back what this window queued and a Stop withdrew: %s', async (_name, capabilities, row) => {
  const rig = await running('claude', capabilities);
  await rig.ctrl.sendMessage(makeMsg('after this'));
  vi.setSystemTime(new Date('2026-11-24T10:00:09.000Z'));

  await rig.ctrl.cancel();
  rig.acpClient.promptCalls[0]!.refuse(withdrawn(draft('q-1', 'after this, edited')));
  await flushMicrotasks();

  expect(heldRows()).toEqual([expect.objectContaining(row)]);
  expect(rig.ctrl.getState().pendingUserMessages).toEqual({});
});

it.each([
  ['in before the Stop reached it, holds nothing', true, []],
  ['withdrawn by the Stop, comes back', false, ['race']],
])('a send racing a Stop, %s', async (_name, inserted, back) => {
  const rig = await running('claude');
  await rig.ctrl.sendMessage(makeMsg('race'));

  await rig.ctrl.cancel();
  if (inserted) {
    rig.acpClient.promptCalls[0]!.insert('m-race');
    rig.acpClient.emitUpdate(CHAT_ID, userMessageUpdate('m-race', 'race'));
  } else rig.acpClient.promptCalls[0]!.refuse(withdrawn());
  await flushMicrotasks();

  expect(heldRows().map((row) => row.content)).toEqual(back);
  expect(rig.ctrl.getState().pendingUserMessages).toEqual({});
});

it('keeps a send made while a Stop winds down, and runs it once the stopped turn ends', async () => {
  vi.useRealTimers();
  const { ctrl, acpClient } = await running('codex');
  await ctrl.cancel();
  expect(ctrl.getState().runState.type).toBe('cancelling');
  await ctrl.sendMessage(makeMsg('next'));

  acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'idle', stopReason: 'cancelled' });
  await vi.waitFor(() => expect(ctrl.getState().runState.type).toBe('idle'));
  acpClient.promptCalls[0]!.insert('m-next');
  acpClient.emitUpdate(CHAT_ID, userMessageUpdate('m-next', 'next'));
  acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'running' });
  await flushMicrotasks();

  expect(ctrl.getState().runState.type).toBe('running');
  expect(acpClient.cancelCalls).toEqual([CHAT_ID]);
  expect(acpClient.promptCalls.map(({ text }) => text)).toEqual(['next']);
  expect(ctrl.getState().pendingUserMessages).toEqual({});
  expect(heldRows()).toEqual([]);
});
