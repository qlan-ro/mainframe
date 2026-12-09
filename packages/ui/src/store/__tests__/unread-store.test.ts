import { describe, it, expect, beforeEach } from 'vitest';
import { useUnreadStore } from '../unread-store';

// Reset the singleton store between tests so each test starts with a clean slate.
beforeEach(() => {
  useUnreadStore.setState({ unread: new Set() });
});

// ---------------------------------------------------------------------------
// unread-store — initial state
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// unread-store — markUnread adds an id
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// unread-store — isUnread selector
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// unread-store — clearUnread removes an id
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// unread-store — clearUnread on never-marked id is a no-op
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// unread-store — marking the same id twice does not grow the set
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// unread-store — multiple ids are tracked independently
// ---------------------------------------------------------------------------

describe('unread-store — multiple ids are tracked independently', () => {
  it('tracks two ids separately and clearUnread on one leaves the other intact', () => {
    useUnreadStore.getState().markUnread('a');
    useUnreadStore.getState().markUnread('b');

    expect(useUnreadStore.getState().unread.size).toBe(2);
    expect(useUnreadStore.getState().isUnread('a')).toBe(true);
    expect(useUnreadStore.getState().isUnread('b')).toBe(true);

    useUnreadStore.getState().clearUnread('a');

    expect(useUnreadStore.getState().unread.size).toBe(1);
    expect(useUnreadStore.getState().isUnread('a')).toBe(false);
    expect(useUnreadStore.getState().isUnread('b')).toBe(true);
  });
});
