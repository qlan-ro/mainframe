import { expect, it } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { chatToThreadCustom } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { makeChat } from './session-chat-fixtures';

it('fills the defaults of a bare chat and reads its times as milliseconds', () => {
  expect(chatToThreadCustom(makeChat())).toEqual({
    status: 'regular',
    remoteId: 'chat-1',
    custom: {
      projectId: 'proj-1',
      adapterId: 'claude',
      tags: [],
      pinned: false,
      status: 'active',
      displayStatus: 'idle',
      hasPending: false,
      detectedPrs: [],
      worktreeMissing: false,
      transcriptMissing: false,
      directoryMissing: false,
      temporary: false,
      noProject: false,
      createdAt: 1767225600000,
      updatedAt: 1780315200000,
      isRunning: false,
      sideChatWaiting: false,
      sideChatRunning: false,
      delegatedWaiting: false,
      decisionWaiting: false,
      computerWaiting: undefined,
      agentOutbox: [],
    },
  });
});

it('forwards what the chat says', () => {
  const forwarded: Partial<Chat> = {
    taskKey: 'today:notes',
    waitingReason: 'permission',
    waitingText: 'Read the project brief',
    failedAt: '2026-01-01T10:00:00Z',
    failureReason: 'The usage limit was reached.',
    tags: ['bug', 'urgent'],
    pinned: true,
    detectedPrs: [{ url: 'https://github.com/o/r/pull/1', owner: 'o', repo: 'r', number: 1, source: 'created' }],
    worktreePath: '/home/user/wt',
    worktreeMissing: true,
    transcriptMissing: true,
    directoryMissing: true,
    branchName: 'feat/x',
    temporary: true,
    noProject: true,
    isRunning: true,
    parentChatId: 'chat-parent',
    sideChatId: 'chat-side-1',
    sideChatWaiting: true,
    sideChatUpdatedAt: '2026-01-01T09:00:00Z',
    decisionWaiting: true,
    createdByChatId: 'boss',
    delegation: { taskId: 'task_1', role: 'review', status: 'running' },
    agentOutbox: [{ entryId: 'ob1', fromChatId: 'boss', preview: 'hi' }],
  };
  const result = chatToThreadCustom(makeChat({ ...forwarded, title: 'My Session', claudeSessionId: 'cli-sess-abc' }));
  expect(result).toMatchObject({ title: 'My Session', remoteId: 'chat-1', custom: forwarded });
  // The agent CLI's own session id, not the chat's.
  expect(result.custom.vendorSessionId).toBe('cli-sess-abc');
  expect(chatToThreadCustom(makeChat({ parentChatId: null, sideChatId: null })).custom).toMatchObject({
    parentChatId: null,
    sideChatId: null,
  });
});

it.each([
  ['active', 'regular'],
  ['ended', 'regular'],
  ['paused', 'regular'],
  ['archived', 'archived'],
] as const)('lists a chat that is %s as %s', (status, listed) => {
  expect(chatToThreadCustom(makeChat({ status }))).toMatchObject({ status: listed, custom: { status } });
});

it('is pending only while the chat waits', () => {
  expect(chatToThreadCustom(makeChat({ displayStatus: 'waiting' })).custom.hasPending).toBe(true);
  const working = chatToThreadCustom(makeChat({ displayStatus: 'working' })).custom;
  expect(working).toMatchObject({ displayStatus: 'working', hasPending: false });
});
