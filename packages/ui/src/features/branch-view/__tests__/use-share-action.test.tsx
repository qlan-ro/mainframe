import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { shareRequests, useShareAction } from '../use-share-action';

const fake = vi.hoisted(() => ({ item: {} as Record<string, unknown>, shared: vi.fn() }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAuiState: (select: (state: unknown) => unknown) => select({ threads: { threadItems: [fake.item] } }),
}));
vi.mock('../../cloud/workspace', () => ({ useSharedWork: fake.shared }));

const account = { id: 'me' };
const requests = vi.fn((e: Event) => (e as CustomEvent).detail as unknown);

beforeEach(() => {
  fake.item = { id: 'chat', remoteId: 'chat', status: 'regular', custom: { projectId: 'p' } };
  fake.shared.mockImplementation((id?: string) => ({
    account,
    project: id === 'p' ? { id: 'cloud-p', membershipId: 'm' } : undefined,
  }));
  shareRequests.addEventListener('share', requests);
});
afterEach(() => {
  shareRequests.removeEventListener('share', requests);
  vi.clearAllMocks();
});

it('asks for the Share dialog of a session in a shared project', () => {
  const { result } = renderHook(() => useShareAction('chat'));
  expect(result.current).toMatchObject({ label: 'Share…', state: { kind: 'ready' } });
  result.current.run();
  expect(requests).toHaveReturnedWith({ localId: 'p', chatId: 'chat', member: 'm', project: 'cloud-p', account });
});

it.each([
  ['a private project', { custom: { projectId: 'private' } }],
  ['no project', { custom: { projectId: 'p', noProject: true } }],
  ['a temporary session', { custom: { projectId: 'p', temporary: true } }],
  ['an archived session', { status: 'archived' }],
  ['a session that is not listed', { id: 'other', remoteId: 'other' }],
])('says why it can’t share: %s', (_, change) => {
  Object.assign(fake.item, change);
  const { result } = renderHook(() => useShareAction('chat'));
  expect(result.current.state).toEqual({
    kind: 'unavailable',
    reason: 'Only sessions in a shared project can be shared.',
  });
  result.current.run();
  expect(requests).not.toHaveBeenCalled();
});
