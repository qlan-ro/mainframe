import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MoveLink } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { useShareRequest } from '../navigation';
import { useShareAction } from '../use-share-action';

const fake = vi.hoisted(() => ({ item: {} as Record<string, unknown>, cloud: true, moved: null as MoveLink | null }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAuiState: (select: (state: unknown) => unknown) => select({ threads: { threadItems: [fake.item] } }),
}));
const account = {
  profile: { id: 'me' },
  signal: new AbortController().signal,
  transport: async () => ({ status: 200, body: { data: [] } }),
};
vi.mock('../../cloud/workspace', () => ({
  useSharedWork: (id?: string) => ({
    account,
    project: fake.cloud && id === 'p' ? { id: 'cloud-p', name: 'Northwind', membershipId: 'm' } : undefined,
  }),
  hasLocalBinding: (id: string) => id === 'p',
}));
vi.mock('../../session-moves/status', () => ({ useMoveStatus: () => fake.moved }));

beforeEach(() => {
  Object.assign(fake, { cloud: true, moved: null });
  fake.item = { id: 'chat', remoteId: 'chat', status: 'regular', custom: { projectId: 'p' } };
});
afterEach(() => useShareRequest.setState({ request: null }));

const NOT_SHARED = 'Only sessions in a shared project can be shared.';

it.each([
  ['a private project', { custom: { projectId: 'private' } }, NOT_SHARED],
  ['no project', { custom: { projectId: 'p', noProject: true } }, NOT_SHARED],
  ['a temporary session', { custom: { projectId: 'p', temporary: true } }, NOT_SHARED],
  ['an archived session', { status: 'archived' }, NOT_SHARED],
  ['a session that is not listed', { id: 'other', remoteId: 'other' }, NOT_SHARED],
])('says why it can’t share: %s', (_, change, reason) => {
  Object.assign(fake.item, change);
  const { result } = renderHook(() => useShareAction('chat'));
  expect(result.current.state).toEqual({ kind: 'unavailable', reason });
  result.current.run();
  expect(useShareRequest.getState().request).toBeNull();
});

it.each([
  ['Cloud is unreachable', { cloud: false }, 'Reconnect to Mainframe Cloud to share this session.'],
  ['it moved', { moved: {} as MoveLink }, 'This session moved. Share it from where it continues.'],
])('says why a session of a shared project can’t be shared when %s', (_, change, reason) => {
  Object.assign(fake, change);
  const { result } = renderHook(() => useShareAction('chat'));
  expect(result.current.state).toEqual({ kind: 'unavailable', reason });
});
