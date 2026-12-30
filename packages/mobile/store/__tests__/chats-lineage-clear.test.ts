import { describe, it, expect, beforeEach } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { useChatsStore } from '../chats';
import { routeEvent } from '../../lib/event-router';

const outbox = [{ entryId: 'e1', fromChatId: 'child', preview: 'pong' }];
const delegation = { taskId: 't1', role: 'review', status: 'running' };

function chatUpdated(chat: Record<string, unknown>): void {
  routeEvent({ type: 'chat.updated', chat } as never);
}

function chatInStore(id: string): Chat {
  return useChatsStore.getState().chats.find((c) => c.id === id)!;
}

describe('chat.updated and optional lineage fields', () => {
  beforeEach(() => {
    useChatsStore.setState({
      chats: [
        { id: 'parent', title: 'Parent', agentOutbox: outbox, delegatedWaiting: true } as unknown as Chat,
        { id: 'child', title: 'Child', delegation } as unknown as Chat,
      ],
    });
  });

  it('clears a missing folder once it is back', () => {
    const missing = { missingInputFolders: ['/work/docs'], directoryMissing: true, missingDirectoryPath: '/work' };
    chatUpdated({ id: 'parent', ...missing });
    expect(chatInStore('parent')).toMatchObject(missing);
    chatUpdated({ id: 'parent', directoryMissing: false });
    expect(chatInStore('parent').missingInputFolders).toBeUndefined();
    expect(chatInStore('parent').missingDirectoryPath).toBeUndefined();
  });

  it('forgets why a turn failed once the next one starts', () => {
    const stoppedBy = { by: 'limit' as const, waitsForYou: true };
    const failed = { failedAt: '2026-12-26T10:00:00Z', failureReason: 'Usage limit reached', stoppedBy };
    chatUpdated({ id: 'parent', ...failed });
    expect(chatInStore('parent')).toMatchObject(failed);
    chatUpdated({ id: 'parent', isRunning: true });
    expect(chatInStore('parent').failedAt).toBeUndefined();
    expect(chatInStore('parent').failureReason).toBeUndefined();
    expect(chatInStore('parent').stoppedBy).toBeUndefined();
  });

  it('clears the agent outbox when the daemon omits it once the outbox is empty', () => {
    // The daemon skips `agentOutbox` when nothing is held, so an emptied outbox arrives as an absent key.
    chatUpdated({ id: 'parent', title: 'Parent', isRunning: false });

    expect(chatInStore('parent').agentOutbox).toBeUndefined();
  });

  it('clears delegatedWaiting and decisionWaiting when the daemon omits them', () => {
    chatUpdated({ id: 'parent', decisionWaiting: true });
    expect(chatInStore('parent').decisionWaiting).toBe(true);
    chatUpdated({ id: 'parent', title: 'Parent' });

    expect(chatInStore('parent').decisionWaiting).toBeUndefined();

    expect(chatInStore('parent').delegatedWaiting).toBeUndefined();
  });

  it('keeps a task chat delegation that a snapshot does not carry', () => {
    // `delegation` is read from the database row, not recomputed per event, so an absent key means
    // "this snapshot does not know", not "the task is gone": the task chat must stay read-only.
    chatUpdated({ id: 'child', title: 'Child' });

    expect(chatInStore('child').delegation).toEqual(delegation);
  });

  it('replaces the agent outbox when the update carries a new one', () => {
    const next = [{ entryId: 'e2', fromChatId: 'other', preview: 'later' }];
    chatUpdated({ id: 'parent', agentOutbox: next, delegatedWaiting: true });

    expect(chatInStore('parent').agentOutbox).toEqual(next);
  });

  it('keeps the other fields of the chat and leaves other chats alone', () => {
    chatUpdated({ id: 'parent', isRunning: true });

    expect(chatInStore('parent')).toMatchObject({ title: 'Parent', isRunning: true });
    expect(chatInStore('child').delegation).toEqual(delegation);
  });

  it('does not clear lineage when a local partial patch (rename, config) is applied', () => {
    useChatsStore.getState().updateChat({ id: 'parent', title: 'Renamed' });

    expect(chatInStore('parent').agentOutbox).toEqual(outbox);
  });
});
