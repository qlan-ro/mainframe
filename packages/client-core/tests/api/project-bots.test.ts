import { expect, it } from 'vitest';
import { createHttpClient } from '../../src/api/http';
import { createProjectBotsApi } from '../../src/api/project-bots';
import type { ClientFetch } from '../../src/api/http-port';

it('addresses each bot change to its own route', async () => {
  const requests: string[] = [];
  const http = createHttpClient(
    { getBaseUrl: () => 'https://worker.test', getToken: () => null },
    async (url, init) => {
      requests.push(
        `${init?.method} ${url.replace('https://worker.test/api/projects/p%2F1/bots', '')} ${init?.body ?? ''}`,
      );
      return Response.json({ success: true, data: {} });
    },
  );
  const api = createProjectBotsApi(http);
  const previous = { name: 'Finch', instructions: 'Review.', skills: [], memory: '' };
  await api.edit(1, 'p/1', 'b#1', { previous, next: { ...previous, memory: 'Navy' } });
  await api.remove(1, 'p/1', 'b#1');
  await api.setDelegation(1, 'p/1', { previous: 'ask', next: 'manual' });
  await api.replaceCoordinator(1, 'p/1', { previousId: 'a', name: 'Scout', cloudRevision: 2 });
  await api.decideHandoff(1, 'p/1', 'h1', 'approve', { homeChatId: 'home', messageId: 'm4' });
  const edited =
    '{"previous":{"name":"Finch","instructions":"Review.","skills":[],"memory":""},"next":{"name":"Finch","instructions":"Review.","skills":[],"memory":"Navy"}}';
  expect(requests).toEqual([
    `PUT /b%231 ${edited}`,
    'DELETE /b%231 ',
    'PUT /delegation {"previous":"ask","next":"manual"}',
    'POST /coordinator {"previousId":"a","name":"Scout","cloudRevision":2}',
    'POST /handoffs/h1/approve {"homeChatId":"home","messageId":"m4"}',
  ]);
});

it('addresses only the selected worker and sends no other conversation data on consult', async () => {
  const requests: Parameters<ClientFetch>[] = [];
  const http = createHttpClient({ getBaseUrl: () => 'https://worker.test', getToken: () => null }, async (...args) => {
    requests.push(args);
    return Response.json({ success: true, data: { chatId: 'child' } });
  });
  const api = createProjectBotsApi(http);
  const draft = { id: 'brief', revision: 2, projectId: 'project a', origin: 'worker' };
  const response = await api.consult(42505, 'project a', 'bot#2', {
    requestId: 'same-attempt',
    homeChatId: 'home',
    question: 'Check the date',
    draft,
  });
  expect(response.chatId).toBe('child');
  expect(requests).toEqual([
    [
      'https://worker.test/api/projects/project%20a/bots/bot%232/consult',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId: 'same-attempt', homeChatId: 'home', question: 'Check the date', draft }),
      },
    ],
  ]);
});
