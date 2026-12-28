import { expect, it } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import {
  archiveStopsWork,
  sessionUnchanged,
  sideChatAsSeen,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/archive-decision';
import { chatToSessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { makeChat } from './session-chat-fixtures';

const seen = '2026-12-01T10:00:00.000Z';
const item = (change: Partial<Chat> = {}) =>
  chatToSessionItem(makeChat({ sideChatId: 'side', sideChatUpdatedAt: seen, ...change }));

it.each<[string, Partial<Chat>, boolean]>([
  ['nothing', {}, false],
  ['a turn', { isRunning: true }, true],
  ['work of the side chat', { sideChatRunning: true }, true],
  ['a decision', { decisionWaiting: true }, true],
  ['a held message', { agentOutbox: [{ entryId: 'e', fromChatId: 'boss', preview: 'Done' }] }, true],
])('an archive stops or drops work: %s', (_name, change, stops) => {
  expect(archiveStopsWork(item(change))).toBe(stops);
});

it('sees a session as changed once its side chat changed', () => {
  expect(sessionUnchanged(item(), item())).toBe(true);
  expect(sessionUnchanged(item(), item({ sideChatUpdatedAt: '2026-12-01T10:00:00.001Z' }))).toBe(false);
});

it('names the side chat as the person saw it, and nothing when a worker does not say', () => {
  expect(sideChatAsSeen(item())).toEqual({ id: 'side', updatedAt: seen });
  expect(sideChatAsSeen(item({ sideChatId: null, sideChatUpdatedAt: undefined }))).toBeNull();
  expect(() => sideChatAsSeen(item({ sideChatUpdatedAt: undefined }))).toThrow('Update Mainframe on it');
});
