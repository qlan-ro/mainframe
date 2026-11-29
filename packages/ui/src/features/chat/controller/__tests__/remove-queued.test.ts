// @vitest-environment jsdom
/**
 * Remove on a queued row (`remove-queued.ts`). A Remove that loses the race
 * to the write (`cancelled: false`) must not pass silently: the user learns
 * whether the message went out or may have.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api/chats', () => ({ cancelQueuedMessage: vi.fn() }));
vi.mock('@/lib/toast', () => ({
  mfToast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn(), permission: vi.fn() },
}));

import { cancelQueuedMessage } from '../../../../lib/api/chats';
import { mfToast } from '@/lib/toast';
import type { ChatActionHost } from '../chat-actions';
import { removeQueuedMessage } from '../remove-queued';
import { createChatThreadState } from '../chat-thread-state';

const CHAT_ID = 'chat-remove';

function host(queued: QueuedMessageRef[]): ChatActionHost {
  const state = createChatThreadState(CHAT_ID);
  const withQueued = {
    ...state,
    interactions: { ...state.interactions, queued: Object.fromEntries(queued.map((ref) => [ref.uuid, ref])) },
  };
  return {
    getPort: () => 0,
    getDaemonId: () => CHAT_ID,
    getState: () => withQueued,
    dispatch: vi.fn(),
    load: () => Promise.resolve(),
    sendPrompt: vi.fn(),
    announceUserSend: vi.fn(),
  };
}

function ref(delivery?: string): QueuedMessageRef {
  return {
    chatId: CHAT_ID,
    messageId: 'm1',
    uuid: 'u1',
    content: 'queued',
    timestamp: '2026-11-29T10:00:00.000Z',
    ...(delivery && { delivery }),
  };
}

beforeEach(() => vi.clearAllMocks());

describe('removeQueuedMessage', () => {
  it('removes the row without a notice when the daemon takes it back', async () => {
    vi.mocked(cancelQueuedMessage).mockResolvedValue(true);
    await expect(removeQueuedMessage(host([ref()]), 'm1')).resolves.toBe(true);
    expect(cancelQueuedMessage).toHaveBeenCalledExactlyOnceWith(0, CHAT_ID, 'm1');
    expect(mfToast.info).not.toHaveBeenCalled();
    expect(mfToast.warning).not.toHaveBeenCalled();
  });

  it('says the message was already sent when its line went out', async () => {
    vi.mocked(cancelQueuedMessage).mockResolvedValue(false);
    await expect(removeQueuedMessage(host([ref()]), 'm1')).resolves.toBe(false);
    expect(mfToast.info).toHaveBeenCalledExactlyOnceWith('This message was already sent', expect.anything());
    expect(mfToast.warning).not.toHaveBeenCalled();
  });

  it('says the same once the row has already left the queue', async () => {
    vi.mocked(cancelQueuedMessage).mockResolvedValue(false);
    await expect(removeQueuedMessage(host([]), 'm1')).resolves.toBe(false);
    expect(mfToast.info).toHaveBeenCalledExactlyOnceWith('This message was already sent', expect.anything());
  });

  it('says delivery is uncertain when the row is marked unconfirmed', async () => {
    vi.mocked(cancelQueuedMessage).mockResolvedValue(false);
    await expect(removeQueuedMessage(host([ref('unconfirmed')]), 'm1')).resolves.toBe(false);
    expect(mfToast.warning).toHaveBeenCalledExactlyOnceWith(
      'This message may already have been sent',
      expect.anything(),
    );
    expect(mfToast.info).not.toHaveBeenCalled();
  });
});
