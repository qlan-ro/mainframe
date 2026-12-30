import { expect, it, vi } from 'vitest';
import { createSessionMovesApi } from '../src/api/session-moves';

it('reads and decides the moves an agent suggested', async () => {
  const request = vi.fn().mockResolvedValue(undefined);
  const api = createSessionMovesApi({ apiBase: (port) => `http://worker:${port}`, request }, 31500);

  await api.requests('chat 1');
  await api.declineRequest('chat 1', 'r/1');
  await api.acceptRequest('chat 1', 'r/1', 'move-1');

  const root = 'http://worker:31500/api/chats/chat%201/move/requests';
  expect(request.mock.calls).toEqual([
    ['GET', root],
    ['POST', `${root}/r%2F1/decline`],
    ['POST', `${root}/r%2F1/accept`, { moveId: 'move-1' }],
  ]);
});
