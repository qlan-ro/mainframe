// The transport boundary Mainframe documents: loopback callers need no token,
// a caller seen as remote needs a paired device token, and the adapter profile
// is checked only after authentication. The remote caller is simulated with
// X-Forwarded-For from a documentation-only address (RFC 5737).

import { randomUUID } from 'node:crypto';
import { check, expectEqual, expectPrerequisite, expectResult } from '../expect.mjs';
import { AcpPeer } from '../peer.mjs';
import { probeUpgrade } from '../transport.mjs';

const REMOTE = { 'X-Forwarded-For': '192.0.2.44' };

function withToken(url, token) {
  const next = new URL(url);
  next.searchParams.set('token', token);
  return next.toString();
}

/** Pairs a fictional device through the documented pairing endpoints. */
async function pairDevice(httpBase) {
  const code = await postJson(`${httpBase}/api/auth/pair`, {});
  check(typeof code.pairingCode === 'string', 'The daemon issues a pairing code');
  const confirmed = await postJson(`${httpBase}/api/auth/confirm`, {
    pairingCode: code.pairingCode,
    clientDeviceId: randomUUID(),
    deviceName: 'ACP conformance fixture device',
  });
  check(typeof confirmed.token === 'string' && confirmed.token.length > 0, 'Pairing returns a device token');
  return confirmed.token;
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  check(response.ok, `POST ${new URL(url).pathname} succeeds`, () => `status ${response.status}`);
  const payload = await response.json();
  return payload.data ?? payload;
}

async function pairingBoundary(ctx) {
  const { pairing, url } = ctx.target;
  check(pairing?.httpBase, 'The run provides the daemon pairing endpoint (target.pairing.httpBase)');
  expectEqual(await probeUpgrade(url, { headers: REMOTE }), 401, 'A remote upgrade without a token is refused');
  const bogus = withToken(url, 'acp-conformance-not-a-token');
  expectEqual(await probeUpgrade(bogus, { headers: REMOTE }), 401, 'A remote upgrade with a bad token is refused');
  const token = await pairDevice(pairing.httpBase);
  const paired = withToken(url, token);
  expectEqual(await probeUpgrade(paired, { headers: REMOTE }), 101, 'A paired remote upgrade is accepted');
  const unknownProfile = withToken(url.replace(/\/acp\/[^/?]+/, '/acp/acp-conformance-unknown'), token);
  expectEqual(await probeUpgrade(unknownProfile, { headers: REMOTE }), 404, 'An unknown profile is 404 after auth');
  const transport = await ctx.connectTransport(paired, { headers: REMOTE });
  const peer = new AcpPeer(transport, ctx.protocol, { label: 'paired-remote', defaultTimeoutMs: ctx.timeoutMs });
  ctx.peers.push(peer);
  expectResult(await peer.call('initialize', ctx.initParams()), 'A paired remote client completes initialize');
  expectPrerequisite(await peer.call('session/list', {}), 'session/list', 'A paired remote client can list sessions');
}

export default [
  { id: 'transport.pairing-boundary', spec: 'mainframe:docs/guides/acp-facade.md#connect', run: pairingBoundary },
];
