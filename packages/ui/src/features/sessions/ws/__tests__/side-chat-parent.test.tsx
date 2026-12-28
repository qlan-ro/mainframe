/** What a side chat's change does to the row of the session it stands beside. */
import { expect, it } from 'vitest';
import { asked, emit, item, open, updated } from './router-fixture';

it('refreshes the archive warning when a side chat starts working', () => {
  open(null, [
    item('c1', 1, { custom: { projectId: 'p1', updatedAt: 1, sideChatId: 'side', sideChatWaiting: false } }),
  ]);
  emit(updated({ id: 'side', temporary: true, parentChatId: 'c1', displayStatus: 'working' }));
  expect(asked()).toEqual([['c1']]);
});

it('reads nothing for a side chat whose parent the daemon keeps up to date', () => {
  const known = { sideChatId: 'side', sideChatUpdatedAt: '2026-12-01T10:00:00.000Z' };
  open(null, [item('c1', 1, { custom: { projectId: 'p1', updatedAt: 1, ...known } })]);
  emit(updated({ id: 'side', temporary: true, parentChatId: 'c1', displayStatus: 'working' }));
  expect(asked()).toEqual([]);
});

it('reads the parent once its side chat waits in a Computer Use panel, and again once it doesn’t', () => {
  const side = { id: 'side', temporary: true, parentChatId: 'c1', displayStatus: 'idle' as const };
  const parent = (sideChatWaiting: boolean) => {
    const known = { sideChatId: 'side', sideChatWaiting };
    return item('c1', 1, { custom: { projectId: 'p1', updatedAt: 1, ...known } });
  };
  const view = open(null, [parent(false)]);
  emit(updated(side));
  expect(asked()).toEqual([]);
  emit(updated({ ...side, computerWaiting: 'app' }));
  expect(asked()).toEqual([['c1']]);
  view.show({ threadItems: [parent(true)] });
  emit(updated({ ...side, computerWaiting: 'app' }));
  expect(asked()).toHaveLength(1);
});
