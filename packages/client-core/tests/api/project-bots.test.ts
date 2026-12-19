import { expect, it } from 'vitest';
import { createHttpClient } from '../../src/api/http';
import { createProjectBotsApi } from '../../src/api/project-bots';
import type { ClientFetch } from '../../src/api/http-port';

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
