/** A pairing code asked for without proof makes a device that can't use voice. */
import { afterEach, expect, it } from 'vitest';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { generatePairingCode } from '../remote-access';
import { LOCAL_DAEMON, reply, withLocalDaemon } from './route-harness';

withLocalDaemon();
afterEach(resetHostForTesting);

const REMOTE: DaemonTarget = {
  id: 'r',
  kind: 'remote',
  label: 'Studio',
  baseUrl: 'https://studio.test',
  token: 'mine',
};

it.each([
  { name: 'this computer', worker: LOCAL_DAEMON, app: 'voice-token', shown: { Authorization: 'Bearer voice-token' } },
  { name: 'a paired computer', worker: REMOTE, app: 'voice-token', shown: { Authorization: 'Bearer mine' } },
  { name: 'this computer without the app', worker: LOCAL_DAEMON, app: null, shown: {} },
])('asks $name for a code with the proof it knows', async ({ worker, app, shown }) => {
  setHostForTesting(new FakeHostBridge({ app: { getLocalVoiceToken: app } }));
  const fetch = reply({ success: true, data: { pairingCode: 'ABC123' } });
  expect(await generatePairingCode(worker)).toEqual({ pairingCode: 'ABC123' });
  const headers = { 'Content-Type': 'application/json', ...shown };
  expect(fetch).toHaveBeenCalledExactlyOnceWith(`${worker.baseUrl}/api/auth/pair`, {
    method: 'POST',
    headers,
    body: '{}',
  });
});
