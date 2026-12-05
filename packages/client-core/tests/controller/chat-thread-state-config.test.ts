/**
 * Regression tests for the `chat.config.updated` reducer branch.
 *
 * The composer config toolbar was showing stale values when the daemon changed
 * chat config on its own (e.g. the agent exiting plan mode → planMode:false).
 * Fix: the controller now mirrors `chat.updated` into the `chatConfig` slice so
 * the toolbar always reads the daemon's latest values.
 *
 * All expected values are hardcoded. No reducer logic is re-derived here.
 */
import { describe, it, expect } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { createChatThreadState, reduceChatThreadState } from '../../src/controller/chat-thread-state';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const chat = {
  id: 'c1',
  planMode: true,
  permissionMode: 'default',
  model: null,
} as unknown as Chat;

const chat2 = {
  id: 'c1',
  planMode: false,
  permissionMode: 'plan',
  model: 'opus',
} as unknown as Chat;

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('reduceChatThreadState — chat.config.updated', () => {
  it('initial state has chatConfig set to null', () => {
    expect(createChatThreadState('c1').chatConfig).toBeNull();
  });

  it('chat.config.updated sets chatConfig to the event chat object', () => {
    const before = createChatThreadState('c1');
    const after = reduceChatThreadState(before, { type: 'chat.config.updated', chat });

    expect(after.chatConfig).toBe(chat);
    expect(after.chatConfig?.planMode).toBe(true);
  });

  it('a later chat.config.updated replaces the previous chatConfig', () => {
    const base = createChatThreadState('c1');
    const withFirst = reduceChatThreadState(base, { type: 'chat.config.updated', chat });
    const withSecond = reduceChatThreadState(withFirst, { type: 'chat.config.updated', chat: chat2 });

    expect(withSecond.chatConfig).toBe(chat2);
    expect(withSecond.chatConfig?.planMode).toBe(false);
    expect(withSecond.chatConfig?.permissionMode).toBe('plan');
  });

  it('does not disturb other state slices', () => {
    const before = createChatThreadState('c1');
    const after = reduceChatThreadState(before, { type: 'chat.config.updated', chat });

    expect(after.runState).toEqual({ type: 'idle' });
    expect(after.messages).toEqual([]);
    expect(after.interactions).toBe(before.interactions);
  });

  it('adopts a chat that differs only in worktreePath/branchName (worktree join)', () => {
    const joined = {
      ...chat,
      worktreePath: '/wt/feature-x',
      branchName: 'feature-x',
    } as unknown as Chat;

    const base = createChatThreadState('c1');
    const withFirst = reduceChatThreadState(base, { type: 'chat.config.updated', chat });
    const afterJoin = reduceChatThreadState(withFirst, { type: 'chat.config.updated', chat: joined });

    expect(afterJoin.chatConfig).toBe(joined);
    expect(afterJoin.chatConfig?.worktreePath).toBe('/wt/feature-x');
    expect(afterJoin.chatConfig?.branchName).toBe('feature-x');
  });

  it('adopts a chat whose worktree was detached (worktreePath cleared)', () => {
    const isolated = { ...chat, worktreePath: '/wt/feature-x', branchName: 'feature-x' } as unknown as Chat;
    const detached = { ...chat, worktreePath: undefined, branchName: undefined } as unknown as Chat;

    const base = createChatThreadState('c1');
    const withIsolated = reduceChatThreadState(base, { type: 'chat.config.updated', chat: isolated });
    const afterDetach = reduceChatThreadState(withIsolated, { type: 'chat.config.updated', chat: detached });

    expect(afterDetach.chatConfig).toBe(detached);
    expect(afterDetach.chatConfig?.worktreePath).toBeUndefined();
  });

  it('adopts a chat that differs only in directoryMissing', () => {
    const missing = { ...chat, directoryMissing: true, missingDirectoryPath: '/gone/proj' } as unknown as Chat;
    const recovered = { ...chat, directoryMissing: false, missingDirectoryPath: undefined } as unknown as Chat;

    const base = createChatThreadState('c1');
    const withMissing = reduceChatThreadState(base, { type: 'chat.config.updated', chat: missing });
    const afterRecovery = reduceChatThreadState(withMissing, { type: 'chat.config.updated', chat: recovered });

    expect(afterRecovery.chatConfig).toBe(recovered);
    expect(afterRecovery.chatConfig?.directoryMissing).toBe(false);
  });

  it('adopts a chat that differs only in missingDirectoryPath', () => {
    const missing = { ...chat, directoryMissing: true, missingDirectoryPath: '/gone/proj' } as unknown as Chat;
    const moved = { ...chat, directoryMissing: true, missingDirectoryPath: '/gone/elsewhere' } as unknown as Chat;

    const base = createChatThreadState('c1');
    const withMissing = reduceChatThreadState(base, { type: 'chat.config.updated', chat: missing });
    const afterPathChange = reduceChatThreadState(withMissing, { type: 'chat.config.updated', chat: moved });

    expect(afterPathChange.chatConfig).toBe(moved);
    expect(afterPathChange.chatConfig?.missingDirectoryPath).toBe('/gone/elsewhere');
  });

  it('adopts a chat that differs only in contextLostAt (todo #346)', () => {
    const lost = { ...chat, contextLostAt: '2026-09-24T00:00:00.000Z' } as unknown as Chat;

    const base = createChatThreadState('c1');
    const withFirst = reduceChatThreadState(base, { type: 'chat.config.updated', chat });
    const afterLoss = reduceChatThreadState(withFirst, { type: 'chat.config.updated', chat: lost });

    expect(afterLoss.chatConfig).toBe(lost);
    expect(afterLoss.chatConfig?.contextLostAt).toBe('2026-09-24T00:00:00.000Z');
  });

  it('adopts a chat that differs only in noProject (todo #346)', () => {
    const noProjectChat = { ...chat, noProject: true } as unknown as Chat;

    const base = createChatThreadState('c1');
    const withFirst = reduceChatThreadState(base, { type: 'chat.config.updated', chat });
    const afterNoProject = reduceChatThreadState(withFirst, { type: 'chat.config.updated', chat: noProjectChat });

    expect(afterNoProject.chatConfig).toBe(noProjectChat);
    expect(afterNoProject.chatConfig?.noProject).toBe(true);
  });

  it('adopts a chat that differs only in sideChatId (todo #344 open)', () => {
    const withSideChat = { ...chat, sideChatId: 'side-1' } as unknown as Chat;

    const base = createChatThreadState('c1');
    const withFirst = reduceChatThreadState(base, { type: 'chat.config.updated', chat });
    const afterOpen = reduceChatThreadState(withFirst, { type: 'chat.config.updated', chat: withSideChat });

    expect(afterOpen.chatConfig).toBe(withSideChat);
    expect(afterOpen.chatConfig?.sideChatId).toBe('side-1');
  });

  it('adopts a chat that differs only in sideChatId clearing (todo #344 close)', () => {
    const withSideChat = { ...chat, sideChatId: 'side-1' } as unknown as Chat;
    const cleared = { ...chat, sideChatId: undefined } as unknown as Chat;

    const base = createChatThreadState('c1');
    const withFirst = reduceChatThreadState(base, { type: 'chat.config.updated', chat: withSideChat });
    const afterClose = reduceChatThreadState(withFirst, { type: 'chat.config.updated', chat: cleared });

    expect(afterClose.chatConfig).toBe(cleared);
    expect(afterClose.chatConfig?.sideChatId).toBeUndefined();
  });

  it('still ignores identity-irrelevant churn (same config object fields)', () => {
    const churn = { ...chat, totalCost: 42 } as unknown as Chat;

    const base = createChatThreadState('c1');
    const withFirst = reduceChatThreadState(base, { type: 'chat.config.updated', chat });
    const afterChurn = reduceChatThreadState(withFirst, { type: 'chat.config.updated', chat: churn });

    expect(afterChurn.chatConfig).toBe(chat);
  });
});

it('applies an effective-mode report and clears it when the session ends', () => {
  const requested: Chat = { ...chat, permissionMode: 'auto' };
  const reported: Chat = { ...requested, effectivePermissionMode: 'acceptEdits' };
  const initial = reduceChatThreadState(createChatThreadState('c1'), { type: 'chat.config.updated', chat: requested });
  const updated = reduceChatThreadState(initial, { type: 'chat.config.updated', chat: reported });
  expect(updated.chatConfig).toBe(reported);
  const ended = reduceChatThreadState(updated, { type: 'chat.config.updated', chat: requested });
  expect(ended.chatConfig).toBe(requested);
});
