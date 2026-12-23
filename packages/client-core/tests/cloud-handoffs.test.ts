import { expect, it } from 'vitest';
import { createCloudHandoffsApi } from '../src/api/cloud-handoffs';
import type { CloudRequest } from '../src/api/cloud';

it('sends only hand-off metadata to the project and scopes each decision to its offer', async () => {
  const calls: CloudRequest[] = [];
  const offers = createCloudHandoffsApi(async (request) => {
    calls.push(request);
    return { status: 200, body: { data: {} } };
  }, 'north');
  const body = { sourceId: 'ref', requestId: 'request', title: 'Review', recipientId: 'recipient' };
  const chat = { ...body, messages: ['private'], ownerId: 'spoof', chatId: 'local' };
  await offers.create(chat);
  await offers.list();
  await offers.accept('a');
  await offers.decline('b');
  await offers.withdraw('c');
  await offers.supersede('c');
  await offers.complete('d', 'worker-key');
  await offers.outcome('e');
  expect(calls).toEqual([
    { method: 'POST', path: '/v1/projects/north/handoffs', body },
    { method: 'GET', path: '/v1/projects/north/handoffs' },
    { method: 'POST', path: '/v1/projects/north/handoffs/a/accept' },
    { method: 'POST', path: '/v1/projects/north/handoffs/b/decline' },
    { method: 'POST', path: '/v1/projects/north/handoffs/c/withdraw' },
    { method: 'POST', path: '/v1/projects/north/handoffs/c/supersede' },
    { method: 'POST', path: '/v1/projects/north/handoffs/d/complete', body: { publicKey: 'worker-key' } },
    { method: 'GET', path: '/v1/projects/north/handoffs/e' },
  ]);
});
