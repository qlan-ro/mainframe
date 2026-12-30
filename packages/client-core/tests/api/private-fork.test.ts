import { expect, it } from 'vitest';
import { createHttpClient } from '../../src/api/http';
import { createPrivateForkApi } from '../../src/api/private-fork';
import type { ClientFetch } from '../../src/api/http-port';

it('posts the snapshot to the viewer’s own worker and returns the private chat', async () => {
  const requests: Parameters<ClientFetch>[] = [];
  const http = createHttpClient({ getBaseUrl: () => 'https://mine.test', getToken: () => null }, async (...args) => {
    requests.push(args);
    return Response.json({ success: true, data: { id: 'fork', title: 'Launch plan' } });
  });
  const input = {
    requestId: 'attempt-1',
    title: 'Launch plan',
    rows: [
      { role: 'user' as const, text: 'Plan it', complete: true },
      { role: 'assistant' as const, text: 'Planned', complete: true },
    ],
  };
  const chat = await createPrivateForkApi(http).fork(42505, 'project a', input);
  expect(chat).toEqual({ id: 'fork', title: 'Launch plan' });
  expect(requests).toEqual([
    [
      'https://mine.test/api/projects/project%20a/private-forks',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) },
    ],
  ]);
});

it('releases the forks of a project this person lost', async () => {
  const requests: Parameters<ClientFetch>[] = [];
  const http = createHttpClient({ getBaseUrl: () => 'https://mine.test', getToken: () => null }, async (...args) => {
    requests.push(args);
    return Response.json({ success: true, data: { releasedChatIds: ['fork'] } });
  });
  expect(await createPrivateForkApi(http).release(42505, 'project a')).toEqual({ releasedChatIds: ['fork'] });
  expect(requests).toEqual([['https://mine.test/api/projects/project%20a/private-forks/release', { method: 'POST' }]]);
});
