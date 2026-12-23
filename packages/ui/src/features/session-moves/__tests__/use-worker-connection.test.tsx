import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { DestinationClient, MoveDestination } from '../destinations';
import { useWorkerConnection } from '../use-worker-connection';

const answers = new Map<string, (client: DestinationClient) => void>();
vi.mock('../destinations', () => ({
  connectDestination: (dest: MoveDestination) => new Promise((resolve) => answers.set(dest.id, resolve)),
}));
const clientOf = (id: string) => ({ id, close: vi.fn() }) as unknown as DestinationClient;

it('keeps the worker picked last when an earlier one answers late', async () => {
  const { result } = renderHook(() => useWorkerConnection(vi.fn()));
  const [slow, fast] = [clientOf('slow'), clientOf('fast')];
  act(() => void result.current.connect({ id: 'slow', label: 'Slow' }));
  act(() => void result.current.connect({ id: 'fast', label: 'Fast' }));
  await act(async () => answers.get('fast')!(fast));
  await act(async () => answers.get('slow')!(slow));
  expect(result.current.client).toBe(fast);
  expect(slow.close).toHaveBeenCalled();
});
