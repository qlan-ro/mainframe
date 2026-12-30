import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ getProjects: vi.fn(), getChats: vi.fn() }));
vi.mock('../../../lib/api', () => api);
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn(), deleteItemAsync: vi.fn() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));

import { useChatsStore } from '../../../store/chats';
import { useToastStore } from '../../../store/toast';
import { useSessionRefresh, useWholeList } from '../useSessionList';

beforeEach(() => {
  api.getProjects.mockReset().mockResolvedValue([]);
  api.getChats.mockReset().mockResolvedValue([]);
  useToastStore.getState().hide();
  useChatsStore.setState({ limit: 100, chats: [] });
});

it('says when older sessions could not be loaded, and offers them again', async () => {
  api.getChats.mockRejectedValueOnce(new Error('offline'));
  const { result } = renderHook(useSessionRefresh);
  await act(() => result.current.loadOlder());
  expect(useToastStore.getState().message).toBe('Couldn’t refresh sessions');
  expect(useChatsStore.getState().limit).toBe(100);
  await act(() => result.current.loadOlder());
  expect(useChatsStore.getState().limit).toBe(200);
});

it('is loading until a search has the whole list, and says when it could not be read', async () => {
  let fail = (_error: Error) => {};
  api.getChats.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));
  const { result } = renderHook(() => useWholeList(true, ''));
  expect(result.current).toBe(true);
  await act(async () => fail(new Error('offline')));
  expect(result.current).toBe(false);
  expect(useToastStore.getState().message).toBe('Couldn’t search older sessions');
});
