/**
 * The controller's side of a window around a jump target: what takes the reader back to the tail
 * (their own send), and what makes the snapshot fetch again (the end of a turn, a compaction, a
 * cleared transcript).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
}));

import type { HistoryAroundResult, SessionUpdate } from '@qlan-ro/mainframe-types';
import { useUiPrefs } from '@/store/ui-prefs';
import { getChat } from '../../../../lib/api/chats';
import { exportConversation } from '../../messages/transcript-markdown';
import {
  CHAT_ID,
  compactionUpdate,
  flushMicrotasks,
  makeChat,
  makeController,
  makeMsg,
  type ControllerRig,
} from './acp-test-kit';

function item(id: string, role: 'user_message' | 'agent_message'): SessionUpdate {
  return {
    sessionUpdate: role,
    messageId: id,
    content: [{ type: 'text', text: id }],
    _meta: { '_mainframe.dev': { containerId: id } },
  } as SessionUpdate;
}

const WINDOW: HistoryAroundResult = {
  updates: [item('u2', 'user_message'), item('a2', 'agent_message')],
  hasBefore: true,
  hasAfter: true,
  firstItemId: 'u2',
  lastItemId: 'a2',
  targetItemId: 'a2',
};

async function away(): Promise<{ rig: ControllerRig; around: ReturnType<typeof vi.fn> }> {
  vi.mocked(getChat).mockResolvedValue(makeChat());
  const rig = makeController(CHAT_ID, { capabilities: { windowedHistory: true, historyAround: true } });
  rig.acpClient.nextResumeMeta = { history: { hasMore: true, floorItemId: 'u9' } } as never;
  await rig.ctrl.load();
  for (const update of [item('u9', 'user_message'), item('a9', 'agent_message')])
    rig.acpClient.emitUpdate(CHAT_ID, update);
  const around = vi.fn().mockResolvedValue(WINDOW);
  rig.acpClient.historyAround = around as never;
  expect(await rig.ctrl.loadEarlier('a2')).toBe(true);
  return { rig, around };
}

const live = (rig: ControllerRig) => rig.ctrl.getState().messages.map((m) => m.id);
const shown = (rig: ControllerRig) => rig.ctrl.getState().windowMessages?.map((m) => m.id) ?? null;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal('window', new EventTarget());
  useUiPrefs.setState({ transcriptScroller: 'plain', historyTurns: 2 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  useUiPrefs.setState({ transcriptScroller: 'virtualized' });
});

describe('a window around a jump target, in the controller', () => {
  it('shows the window apart from the live transcript, until a send takes the reader back to the tail', async () => {
    const { rig } = await away();
    expect(shown(rig)).toEqual(['u2', 'a2']);
    expect(rig.ctrl.shownMessages.map((m) => m.id)).toEqual(['u2', 'a2']);
    expect(rig.ctrl.getState().historyWindow.detached).toMatchObject({ hasBefore: true, hasAfter: true });

    await rig.ctrl.sendMessage(makeMsg('hello'));
    expect(rig.ctrl.getState().historyWindow.detached).toBeUndefined();
    expect(shown(rig)).toBeNull();
    expect(live(rig)).toEqual(['u9', 'a9']);
  });

  it('returns on request, and loadLater at the end of the window is the same way back', async () => {
    const { rig, around } = await away();
    around.mockResolvedValueOnce({
      ...WINDOW,
      updates: [item('a2', 'agent_message')],
      hasAfter: false,
      lastItemId: 'a2',
    });
    await rig.ctrl.loadLater();
    expect(rig.ctrl.getState().historyWindow.detached).toMatchObject({ hasAfter: false });
    await rig.ctrl.loadLater();
    expect(rig.ctrl.getState().historyWindow.detached).toBeUndefined();
    expect(shown(rig)).toBeNull();
  });

  it('keeps the live transcript for export, which pages the live window and leaves the jump window alone', async () => {
    const { rig, around } = await away();
    expect(live(rig)).toEqual(['u9', 'a9']);
    around.mockClear();
    rig.acpClient.historyPage = vi.fn(async (_params, apply) =>
      apply({
        hasMore: false,
        floorItemId: 'u8',
        updates: [item('u8', 'user_message'), item('a8', 'agent_message')],
      }),
    ) as never;
    const markdown = await exportConversation(rig.ctrl);
    expect(markdown).toContain('u8');
    expect(markdown).toContain('a9');
    expect(markdown).not.toContain('a2');
    expect(around).not.toHaveBeenCalled();
    expect(rig.acpClient.historyPage).toHaveBeenCalledWith(
      expect.objectContaining({ before: 'u9' }),
      expect.anything(),
    );
    expect(shown(rig)).toEqual(['u2', 'a2']);
    expect(rig.ctrl.getState().historyWindow.detached).toBeDefined();
  });

  it.each(['earlier', 'later'] as const)(
    'loads %s while the export page is pending and survives its rejection',
    async (direction) => {
      const { rig, around } = await away();
      let rejectPage!: (error: Error) => void;
      const page = new Promise<never>((_resolve, reject) => {
        rejectPage = reject;
      });
      rig.acpClient.historyPage = vi.fn(() => page) as never;
      const exported = exportConversation(rig.ctrl);
      const exportFailed = expect(exported).rejects.toThrow('export failed');
      await flushMicrotasks();
      expect(rig.acpClient.historyPage).toHaveBeenCalledTimes(1);
      const detached = direction === 'earlier' ? rig.ctrl.loadEarlier() : rig.ctrl.loadLater();
      const requestCount = around.mock.calls.length;
      const detachedResult = detached.catch((error: unknown) => error);
      rejectPage(new Error('export failed'));
      await exportFailed;
      expect(requestCount).toBe(2);
      expect(await detachedResult).toBe(true);
    },
  );

  it.each([
    [
      'the end of a turn',
      (rig: ControllerRig) =>
        rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'idle' } as SessionUpdate),
    ],
    [
      'a compaction',
      (rig: ControllerRig) =>
        rig.acpClient.emitUpdate(CHAT_ID, compactionUpdate('cmp_1', 'completed', { kind: 'system' })),
    ],
    ['a cleared transcript', (rig: ControllerRig) => rig.acpClient.emitTranscriptCleared(CHAT_ID)],
  ])('cuts the snapshot again after %s', async (_name, trigger) => {
    const { rig, around } = await away();
    around.mockClear();
    trigger(rig);
    await vi.advanceTimersByTimeAsync(2000);
    await flushMicrotasks();
    expect(around).toHaveBeenCalledWith({ sessionId: CHAT_ID, itemId: 'a2', before: 1, after: 0 });
  });
});

it.each([
  [null, false],
  [{}, false],
  [{ historyAround: true }, false],
  [{ historyAroundDescendants: true }, false],
  [{ historyAround: true, historyAroundDescendants: true }, true],
])(
  'asks for a sub-agent’s item with its steps only from a daemon that can send them (%j)',
  async (capabilities, asks) => {
    const { ctrl, acpClient } = makeController(CHAT_ID, { capabilities });
    const historyAround = vi.fn().mockResolvedValue(WINDOW);
    acpClient.historyAround = historyAround;

    expect(await ctrl.subagentHistory.around('call-1')).toEqual(asks ? WINDOW : null);

    const request = { sessionId: CHAT_ID, itemId: 'call-1', before: 0, after: 0, includeDescendants: true };
    expect(historyAround.mock.calls).toEqual(asks ? [[request]] : []);
  },
);
