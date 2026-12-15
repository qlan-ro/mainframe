// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const api = vi.hoisted(() => ({ listTags: vi.fn(), createTag: vi.fn(), updateTag: vi.fn(), deleteTag: vi.fn() }));
vi.mock('@/lib/api/tags', () => api);

import { useTagRegistry, useTagRegistryStore, type TagRegistry } from '../use-tag-registry';

const PORT = 31415;
const ALPHA = { name: 'alpha', color: 'red', createdAt: '2026-01-01T00:00:00.000Z' };
const BETA = { ...ALPHA, name: 'beta', color: 'green' };

beforeEach(() => {
  vi.clearAllMocks();
  useTagRegistryStore.setState({ tagsByPort: {}, loadingByPort: {} });
});

it('is loading with no tags, then has the daemon’s tags, with blue for a name it does not know', async () => {
  api.listTags.mockResolvedValue([ALPHA]);
  const { result } = renderHook(() => useTagRegistry(PORT));
  expect(result.current).toMatchObject({ tags: [], loading: true });
  await act(async () => {});
  expect(result.current).toMatchObject({ tags: [ALPHA], loading: false });
  expect(['alpha', 'missing'].map(result.current.colorOf)).toEqual(['red', 'blue']);
});

// The sidebar's row dots and the tag popover each mount the hook.
it.each<[name: string, write: (registry: TagRegistry) => Promise<void>, call: unknown, after: object[]]>([
  ['create', (r) => r.create('beta', 'green'), ['createTag', PORT, 'beta', 'green'], [ALPHA, BETA]],
  ['rename', (r) => r.update('alpha', { rename: 'beta' }), ['updateTag', PORT, 'alpha', { rename: 'beta' }], [BETA]],
  [
    'recolor',
    (r) => r.update('alpha', { color: 'green' }),
    ['updateTag', PORT, 'alpha', { color: 'green' }],
    [{ ...ALPHA, color: 'green' }],
  ],
  ['delete', (r) => r.remove('alpha'), ['deleteTag', PORT, 'alpha'], []],
  ['refresh', (r) => r.refresh(), undefined, [BETA]],
])('shows a %s made in one place everywhere on the same port', async (_name, write, call, after) => {
  api.listTags.mockResolvedValue([ALPHA]);
  const sidebar = renderHook(() => useTagRegistry(PORT));
  const popover = renderHook(() => useTagRegistry(PORT));
  await act(async () => {});
  api.listTags.mockResolvedValue(after);
  await act(() => write(popover.result.current));
  const { listTags, ...writes } = api;
  const calls = Object.entries(writes).flatMap(([name, { mock }]) => mock.calls.map((args) => [name, ...args]));
  expect(calls).toEqual(call ? [call] : []);
  expect(listTags).toHaveBeenLastCalledWith(PORT);
  expect(sidebar.result.current.tags).toEqual(after);
});

it('asks once for consumers that mount together, and a later refresh wins over the answer still out', async () => {
  let answerMount!: (tags: object[]) => void;
  api.listTags.mockReturnValueOnce(new Promise((resolve) => (answerMount = resolve))).mockResolvedValue([BETA]);
  const sidebar = renderHook(() => useTagRegistry(PORT));
  renderHook(() => useTagRegistry(PORT));
  expect(api.listTags).toHaveBeenCalledOnce();
  await act(() => sidebar.result.current.refresh());
  await act(async () => answerMount([ALPHA]));
  expect(api.listTags).toHaveBeenCalledTimes(2);
  expect(sidebar.result.current.tags).toEqual([BETA]);
});
