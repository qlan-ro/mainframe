import { it, expect } from 'vitest';
import { useUnreadStore } from '../unread-store';

it('tracks unread chats independently and clears one without touching the other', () => {
  useUnreadStore.setState({ unread: new Set() });
  const { markUnread, clearUnread, isUnread } = useUnreadStore.getState();
  markUnread('a');
  markUnread('b');
  expect(useUnreadStore.getState().unread.size).toBe(2);
  clearUnread('a');
  expect(useUnreadStore.getState().unread.size).toBe(1);
  expect(isUnread('a')).toBe(false);
  expect(isUnread('b')).toBe(true);
});
