import { afterEach, vi, type MockedFunction } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import type { SessionCustom } from '../../view-model/chat-to-thread-custom';

export function custom(c: Record<string, unknown> | undefined): SessionCustom {
  return c as unknown as SessionCustom;
}

import { fakeControllers } from './chats-remote-adapter-controllers';

export { makeChatsRemoteAdapter } from '../chats-remote-adapter';
export { resetSessionListLoadState, useSessionListLoadState } from '../list-load-state';
import { listChats, getChat, renameChat, archiveChat, discardChat, unarchiveChat } from '../../../../lib/api/chats';
import { takeArchiveChoice, takeDiscard, takeLocalOnlyRemoval } from '../archive-confirm-bridge';
import { createForLocal } from '../new-thread-coordinator';

export const mockListChats = listChats as MockedFunction<typeof listChats>;
export const mockGetChat = getChat as MockedFunction<typeof getChat>;
export const mockRenameChat = renameChat as MockedFunction<typeof renameChat>;
export const mockArchiveChat = archiveChat as MockedFunction<typeof archiveChat>;
export const mockDiscardChat = discardChat as MockedFunction<typeof discardChat>;
export const mockUnarchiveChat = unarchiveChat as MockedFunction<typeof unarchiveChat>;
export const mockTakeArchiveChoice = takeArchiveChoice as MockedFunction<typeof takeArchiveChoice>;
export const mockTakeDiscard = takeDiscard as MockedFunction<typeof takeDiscard>;
export const mockTakeLocalOnlyRemoval = takeLocalOnlyRemoval as MockedFunction<typeof takeLocalOnlyRemoval>;
export const mockCreateForLocal = createForLocal as MockedFunction<typeof createForLocal>;

export const FIXTURE: Chat = {
  id: 'chat-1',
  adapterId: 'claude',
  projectId: 'p1',
  status: 'active',
  displayStatus: 'waiting',
  createdAt: '2026-06-01T00:00:00.000Z',
  updatedAt: '2026-06-06T00:00:00.000Z',
  totalCost: 0,
  totalTokensInput: 0,
  totalTokensOutput: 0,
  lastContextTokensInput: 0,
  temporary: false,
  noProject: false,
  pinned: true,
  tags: ['backend'],
  detectedPrs: [{ number: 7, url: 'https://github.com/o/r/pull/7', owner: 'o', repo: 'r', source: 'created' as const }],
  worktreePath: '/wt/a',
};

export const FIXTURE_ARCHIVED: Chat = {
  ...FIXTURE,
  status: 'archived',
};

afterEach(() => {
  vi.clearAllMocks();
  fakeControllers.clear();
});
