import { describe, expect, it } from 'vitest';
import type { SessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import {
  becameUnread,
  isSessionUnread,
  isSessionUnreadById,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/session-unread';

function item(id: string, remoteId?: string): SessionItem {
  return {
    id,
    remoteId,
    title: id,
    status: 'regular',
    custom: {
      projectId: 'p',
      adapterId: 'claude',
      tags: [],
      pinned: false,
      status: 'active',
      displayStatus: 'idle',
      hasPending: false,
      detectedPrs: [],
      worktreeMissing: false,
      temporary: false,
      noProject: false,
      transcriptMissing: false,
      updatedAt: 0,
    },
  };
}

describe('session unread id matching', () => {
  it('matches the stable thread id', () => {
    expect(isSessionUnread(item('thread-1', 'chat-1'), new Set(['thread-1']))).toBe(true);
  });

  it('matches the daemon remote id for adopted threads', () => {
    expect(isSessionUnread(item('thread-1', 'chat-1'), new Set(['chat-1']))).toBe(true);
  });

  it('supports callback-based unread checks', () => {
    expect(isSessionUnreadById(item('thread-1', 'chat-1'), (id) => id === 'chat-1')).toBe(true);
  });
});

const idle = { displayStatus: 'idle', isRunning: false, updatedAt: 1 } as const;
const running = { displayStatus: 'working', isRunning: true, updatedAt: 1 } as const;
const waiting = { displayStatus: 'waiting', isRunning: false, updatedAt: 1 } as const;

it.each([
  ['a turn ended', running, { ...idle, updatedAt: 2 }, true],
  ['a turn died without a result', running, idle, true],
  ['a turn ended and its background work goes on', running, { ...running, isRunning: false, updatedAt: 2 }, true],
  ['a whole turn went by', idle, { ...idle, updatedAt: 2 }, true],
  ['a request opened', running, waiting, true],
  ['the same request is still open', waiting, waiting, false],
  ['a turn began', idle, { ...running, updatedAt: 2 }, false],
  ['only background work ended', { ...running, isRunning: false }, idle, false],
  ['nothing happened', idle, idle, false],
])('between two reads, when %s', (_, was, now, unread) => {
  expect(becameUnread(was, now)).toBe(unread);
});
