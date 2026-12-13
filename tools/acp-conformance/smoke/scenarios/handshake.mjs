import { check, expectEqual, expectError, expectPrerequisite, expectResult } from '../expect.mjs';

const SETTLE_MS = 300;

async function preInitRejected(ctx) {
  const peer = await ctx.open('pre-init');
  expectError(await peer.call('session/list', {}), -32600, 'A request before initialize is rejected with -32600');
  peer.notify('session/cancel', { sessionId: 'sess_fixture_unknown' });
  const stray = await peer.settle(SETTLE_MS);
  check(stray.length === 0, 'Agents ignore notifications and send nothing before initialization completes', () =>
    peer.tail(),
  );
  expectResult(await peer.call('initialize', ctx.initParams()), 'initialize still succeeds after a rejected request');
}

async function handshake(ctx) {
  const peer = await ctx.open('plain');
  const start = peer.mark;
  const handle = peer.request('initialize', ctx.initParams());
  const response = await handle.response();
  const answeredAt = peer.responseIndex(handle.id);
  const before = peer.incoming(start).filter(({ message, index }) => index < answeredAt && 'method' in message);
  check(before.length === 0, 'Agents send no requests or notifications before the initialize response', () =>
    peer.tail(),
  );
  const init = expectResult(response, 'initialize v2 with no extension data succeeds');
  expectEqual(init.protocolVersion, 2, 'The agent selects protocol version 2 when the client asks for 2');
  check(init.capabilities?.session && typeof init.capabilities.session === 'object', 'The agent advertises session');
  check(typeof init.info?.name === 'string' && typeof init.info?.version === 'string', 'The agent sends info');
  const rootExtras = ctx.protocol.undeclaredFields('AgentCapabilities', init.capabilities);
  const sessionExtras = ctx.protocol.undeclaredFields('SessionCapabilities', init.capabilities.session);
  check(
    rootExtras.length + sessionExtras.length === 0,
    'Custom capabilities live under _meta, never as root fields',
    () => `undeclared: ${[...rootExtras, ...sessionExtras.map((k) => `session.${k}`)].join(', ')}`,
  );
}

async function initWith(ctx, protocolVersion, label) {
  const peer = await ctx.open(label);
  return peer.call('initialize', { ...ctx.initParams(), protocolVersion });
}

async function versionNegotiation(ctx) {
  const newer = expectResult(await initWith(ctx, 99, 'v99'), 'A newer requested version negotiates down');
  expectEqual(newer.protocolVersion, 2, 'The agent selects its highest version at or below the request');
  const older = await initWith(ctx, 1, 'v1');
  if ('result' in older) {
    check(older.result.protocolVersion <= 1, 'A successful response never selects a version above the request');
  } else {
    const error = expectError(older, -32022, 'No supported version at or below the request gives -32022');
    expectEqual(error.data?.requested, 1, '-32022 data.requested echoes the requested version');
    check(Array.isArray(error.data?.supported) && error.data.supported.includes(2), '-32022 data.supported lists 2');
    check(
      error.data.supported.every((v) => v > 1),
      '-32022 is only sent when no listed version is at or below it',
    );
  }
  expectError(await initWith(ctx, '2', 'v-string'), -32602, 'A non-integer protocolVersion is -32602');
  expectError(await initWith(ctx, 65536, 'v-range'), -32602, 'A protocolVersion above 65535 is -32602');
  const peer = await ctx.open('v-missing');
  const params = ctx.initParams();
  delete params.protocolVersion;
  expectError(await peer.call('initialize', params), -32602, 'A missing protocolVersion is -32602');
}

async function repeatRules(ctx) {
  const peer = await ctx.open('repeat');
  expectResult(await peer.call('initialize', ctx.initParams()), 'initialize succeeds');
  expectResult(await peer.call('initialize', ctx.initParams()), 'initialize may repeat before any other request');
  expectPrerequisite(await peer.call('session/list', {}), 'session/list', 'session/list works after initialization');
  expectError(
    await peer.call('initialize', ctx.initParams()),
    -32600,
    'initialize repeated after another request is rejected with -32600',
  );
}

async function unknownMethods(ctx) {
  const { peer } = await ctx.connect('unknown');
  expectError(await peer.call('_com.example/fixture_unknown', {}), -32601, 'An unknown custom request is -32601');
  expectError(await peer.call('session/fixture_unknown', {}), -32601, 'An unknown standard-looking request is -32601');
  const start = peer.mark;
  peer.notify('_com.example/fixture_notice', {});
  peer.notify('session/fixture_unknown', {});
  const replies = (await peer.settle(SETTLE_MS)).filter((m) => !('method' in m));
  check(replies.length === 0, 'Unknown notifications are ignored, never answered', () => peer.tail());
  expectPrerequisite(await peer.call('session/list', {}), 'session/list', 'The connection keeps working afterwards');
  check(peer.mark > start, 'frames were exchanged');
}

async function framing(ctx) {
  const { peer } = await ctx.connect('framing');
  peer.sendRaw(JSON.stringify([{ jsonrpc: '2.0', id: 900, method: 'session/list', params: {} }]));
  const batch = await peer.waitFor((m) => !('method' in m) && m.id === null, { label: 'batch rejection' });
  expectEqual(batch.error?.code, -32600, 'A JSON array (batch) gets one -32600 response with id null');
  peer.sendRaw('{"jsonrpc":"2.0","id":901,"method":');
  const parse = await peer.waitFor((m) => !('method' in m) && m.id === null && m.error?.code !== -32600, {
    label: 'parse error',
  });
  expectEqual(parse.error?.code, -32700, 'Invalid JSON gets -32700 with id null');
  const answeredBatch = peer.incoming().some(({ message }) => message.id === 900);
  check(!answeredBatch, 'The request inside a rejected batch is not executed');
}

export default [
  { id: 'init.pre-init-rejected', spec: 'initialization#before-initialization-completes', run: preInitRejected },
  { id: 'init.handshake', spec: 'initialization', run: handshake },
  { id: 'init.version-negotiation', spec: 'initialization#version-negotiation', run: versionNegotiation },
  { id: 'init.repeat-rules', spec: 'initialization#repeating-initialization', run: repeatRules },
  { id: 'rpc.unknown-methods', spec: 'error#unknown-methods', run: unknownMethods },
  { id: 'rpc.framing', spec: 'transports#no-batches', run: framing },
];
