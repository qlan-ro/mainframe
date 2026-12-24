import { expect, it } from 'vitest';
import { createCloudHandoffsApi } from '../src/api/cloud-handoffs';
import type { CloudRequest } from '../src/api/cloud';
import type { Grant } from '../src/api/cloud-relay';
import { createHandoffArrivalsApi, createHandoffSourceApi } from '../src/api/person-handoffs';

const peer = { userId: 'u', membershipId: 'm', publicKey: 'k' };
const grant: Grant = {
  ticket: 't',
  connectionId: 'c',
  binding: {
    kind: 'handoff',
    projectId: 'north',
    resourceId: 'o/1',
    sourceId: 's',
    revision: 'now',
    owner: peer,
    viewer: peer,
  },
};
const offer = {
  id: 'o/1',
  projectId: 'north',
  ownerId: 'a',
  recipientId: 'b',
  sourceId: 's',
  title: 'Private title',
  status: 'accepted' as const,
  createdAt: 'then',
  expiresAt: 'later',
  decidedAt: 'now',
};

function recorder() {
  const calls: unknown[][] = [];
  const http = {
    apiBase: () => 'http://worker',
    request: async (...call: unknown[]) => {
      calls.push(call);
      return null as never;
    },
  };
  return { calls, http };
}

it('gives each worker only its own half of an offer', async () => {
  const { calls, http } = recorder();
  const source = createHandoffSourceApi(http, 0);
  const arrivals = createHandoffArrivalsApi(http, 0);
  await source.prepare('chat/1', offer.id);
  await source.serve('chat/1', offer, grant);
  await arrivals.receive(offer, grant);
  await arrivals.takeOver('local/1', offer.id, 'claude');
  await arrivals.discard(offer.id);
  const { id, projectId, sourceId, ownerId, recipientId, decidedAt } = offer;
  expect(calls).toEqual([
    ['POST', 'http://worker/api/chats/chat%2F1/move/offer/prepare', { offerId: id, check: undefined }],
    ['POST', 'http://worker/api/chats/chat%2F1/move/offer/serve', { offerId: id, decidedAt, grant }],
    [
      'POST',
      'http://worker/api/projects/handoffs/receive',
      { offer: { id, projectId, sourceId, ownerId, recipientId, decidedAt }, grant },
    ],
    ['POST', 'http://worker/api/projects/local%2F1/continuations/take-over', { offerId: id, adapterId: 'claude' }],
    ['POST', 'http://worker/api/projects/handoffs/o%2F1/discard'],
  ]);
});

it('asks Cloud for streams with nothing but a device key and whether the chat is ready', async () => {
  const calls: CloudRequest[] = [];
  const cloud = createCloudHandoffsApi(async (request) => {
    calls.push(request);
    return { status: 200, body: { data: [] } };
  }, 'north');
  await cloud.source('a', 'key', 'review');
  await cloud.relay('a', 'key');
  await cloud.sourceStatus('a');
  expect(calls).toEqual([
    { method: 'POST', path: '/v1/projects/north/handoffs/a/source', body: { publicKey: 'key', state: 'review' } },
    { method: 'POST', path: '/v1/projects/north/handoffs/a/relay', body: { publicKey: 'key' } },
    { method: 'GET', path: '/v1/projects/north/handoffs/a/source' },
  ]);
});
