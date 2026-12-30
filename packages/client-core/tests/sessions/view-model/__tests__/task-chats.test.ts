import { describe, it, expect } from 'vitest';
import type { ChatDelegation } from '@qlan-ro/mainframe-types';
import type {
  SessionCustom,
  SessionItem,
  ThreadListEntry,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { pickInitialSession } from '@qlan-ro/mainframe-client-core/sessions/view-model/initial-session';
import {
  isNestedTaskChat,
  listedThreadItemsToSessionItems,
  loadedChatIds,
  withoutTaskChats,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/task-chats';

const CUSTOM: SessionCustom = {
  projectId: 'proj-a',
  adapterId: 'claude',
  tags: [],
  pinned: false,
  temporary: false,
  noProject: false,
  status: 'active',
  displayStatus: 'idle',
  hasPending: false,
  detectedPrs: [],
  worktreeMissing: false,
  transcriptMissing: false,
  updatedAt: 1,
};

const TASK: ChatDelegation = { taskId: 'task_kid', role: 'review', status: 'running' };

function item(id: string, custom: Partial<SessionCustom> = {}, status: SessionItem['status'] = 'regular'): SessionItem {
  return { id, remoteId: id, title: id, status, custom: { ...CUSTOM, ...custom } };
}

function entry(it: SessionItem): ThreadListEntry {
  return { id: it.id, remoteId: it.remoteId, title: it.title, status: it.status, custom: { ...it.custom } };
}

describe('task chats', () => {
  it('drops a task chat whose parent is loaded, and keeps forks', () => {
    const items = [
      item('parent'),
      item('fork', { parentChatId: 'parent' }),
      item('kid', { parentChatId: 'parent', delegation: TASK }),
    ];
    expect(withoutTaskChats(items).map((it) => it.id)).toEqual(['parent', 'fork']);
  });

  it('keeps an orphaned task chat listed — its parent is gone, so no card can open it', () => {
    const orphan = item('kid', { parentChatId: 'deleted', delegation: TASK });
    expect(withoutTaskChats([orphan])).toEqual([orphan]);
  });

  it.each([
    ['the session that asked shows it', { delegatedWaiting: true }, 'regular', ['asked']],
    ['that session is archived', { delegatedWaiting: true }, 'archived', ['asked', 'bot']],
    ['its worker doesn’t show it there', {}, 'regular', ['asked', 'bot']],
  ] as const)('lists a bot that waits for the person once: %s', (_when, shows, status, listed) => {
    const items = [item('asked', shows, status), item('bot', { askedByChatId: 'asked', hasPending: true })];
    expect(withoutTaskChats(items).map((it) => it.id)).toEqual(listed);
  });

  it('matches the parent by its daemon id when the thread id differs', () => {
    const parent: SessionItem = { ...item('__LOCALID_1'), remoteId: 'chat-p' };
    const ids = loadedChatIds([parent]);
    expect(isNestedTaskChat({ parentChatId: 'chat-p', delegation: TASK }, ids)).toBe(true);
    expect(isNestedTaskChat({ parentChatId: 'chat-p' }, ids)).toBe(false);
  });

  it('lists regular sessions only, finding an archived parent for a task chat', () => {
    const entries = [
      item('parent', {}, 'archived'),
      item('kid', { parentChatId: 'parent', delegation: TASK }),
      item('solo'),
    ].map(entry);
    expect(listedThreadItemsToSessionItems(entries).map((it) => it.id)).toEqual(['solo']);
  });

  it('omits a directly opened automation chat from listings and boot selection', () => {
    const ordinary = item('regular');
    const automation = item('automation', { updatedAt: 2, hiddenAutomationChat: true });
    const items = [ordinary, automation];
    expect(pickInitialSession(items, 'automation')).toBe('regular');
    expect(withoutTaskChats(items)).toEqual([ordinary]);
  });
});

describe('the original of a moved chat', () => {
  it.each([
    ['finished', { to: 'worker:s', chatId: 'copy' }, []],
    ['unfinished', { to: 'worker:s' }, ['original']],
    ['to a person', { to: 'member:m' }, ['original']],
  ])('is listed only while it is the one entry: a move that is %s', (_, moved, listed) => {
    expect(withoutTaskChats([item('original', { moved })]).map(({ id }) => id)).toEqual(listed);
  });

  it.each([
    ['is nested while the original is listed', { to: 'worker:s' }, ['original']],
    ['has a row once the original is gone', { to: 'worker:s', chatId: 'copy' }, ['task']],
  ])('leaves a task chat that %s', (_, moved, listed) => {
    const task = item('task', { parentChatId: 'original', delegation: TASK });
    const items = [item('original', { moved }), task];
    expect(withoutTaskChats(items).map(({ id }) => id)).toEqual(listed);
    expect(pickInitialSession(items)).toBe(listed[0]);
  });

  it('is not what the app starts on once another chat stands for it', () => {
    const original = item('original', { updatedAt: 2, moved: { to: 'worker:s', chatId: 'copy' } });
    expect(pickInitialSession([original, item('other')], 'original')).toBe('other');
    expect(pickInitialSession([original], 'original')).toBeNull();
  });
});
