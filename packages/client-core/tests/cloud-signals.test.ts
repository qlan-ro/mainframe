import { expect, it } from 'vitest';
import { CloudError, type CloudRequest } from '../src/api/cloud';
import { createCloudSignalsApi } from '../src/api/cloud-signals';

it('scopes setup and both heartbeats to one share and preserves authorization failures', async () => {
  const calls: CloudRequest[] = [];
  const connectionId = 'c/1';
  const viewerMembershipId = 'm';
  const offer = 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=setup:actpass\r\n';
  const answer = offer.replace('actpass', 'active');
  const pending = [{ connectionId, viewerMembershipId, sdp: offer }];
  const waiting = { viewerMembershipId, answer: null };
  const answered = { viewerMembershipId, answer };
  const replies = [{ connectionId }, pending, waiting, null, answered, null];
  const api = createCloudSignalsApi(
    async (request) => {
      calls.push(request);
      if (!replies.length) return { status: 404, body: { code: 'connection_not_found', error: 'Unavailable' } };
      return { status: 200, body: { data: replies.shift() } };
    },
    'north/wind',
    's/1',
  );
  expect(() => api.check('..')).toThrow('Cloud ID');
  expect(() => api.offer('private message')).toThrow('WebRTC');
  expect(() => api.answer(connectionId, 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 0')).toThrow('WebRTC');
  expect(await api.offer(offer)).toEqual({ connectionId });
  expect(await api.pending()).toEqual(pending);
  expect(await api.check(connectionId)).toEqual(waiting);
  expect(await api.answer(connectionId, answer)).toBeNull();
  expect(await api.check(connectionId)).toEqual(answered);
  expect(await api.close(connectionId)).toBeNull();
  await expect(api.check(connectionId)).rejects.toEqual(new CloudError(404, 'connection_not_found', 'Unavailable'));
  const base = '/v1/projects/north%2Fwind/shares/s%2F1/signals';
  const link = `${base}/c%2F1`;
  expect(calls).toEqual([
    { path: base, method: 'POST', body: { sdp: offer } },
    { path: base, method: 'GET' },
    { path: link, method: 'GET' },
    { path: link, method: 'PUT', body: { sdp: answer } },
    { path: link, method: 'GET' },
    { path: link, method: 'DELETE' },
    { path: link, method: 'GET' },
  ]);
});
