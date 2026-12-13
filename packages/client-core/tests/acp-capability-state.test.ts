import { expect, it } from 'vitest';
import type { InitializeResponse, MainframeCapabilities } from '@qlan-ro/mainframe-types';
import {
  initializeRequest,
  negotiatedHeartbeatMs,
  parseCapabilities,
  parseSessionCapabilities,
  parseSessionMethods,
  readInitialize,
} from '../src/acp-capability-state';

const response = (capabilities: object): InitializeResponse => ({
  protocolVersion: 2,
  info: { name: 'test-daemon', version: '1.0.0' },
  capabilities,
});

it('reads Mainframe capabilities from capabilities._meta, keeping valid keys beside a malformed one', () => {
  const flags = { queuedPrompts: true, heartbeatIntervalMs: 'fast', futureExtension: 3 };
  expect(parseCapabilities(response({ _meta: { '_mainframe.dev': flags } }))).toEqual({
    queuedPrompts: true,
    futureExtension: 3,
  });
});

it('ignores Mainframe data a daemon puts at the response’s top level', () => {
  const legacy = { ...response({}), _meta: { '_mainframe.dev': { queuedPrompts: true } } };
  expect(parseCapabilities(legacy)).toBeNull();
});

it.each<[string, object, object | null]>([
  [
    'the scratch root under the session capabilities',
    { session: { _meta: { '_mainframe.dev': { scratchRoot: '/data/scratch' } } } },
    { scratchRoot: '/data/scratch' },
  ],
  ['nothing when the session capabilities carry no Mainframe data', { session: {} }, null],
  ['nothing for a malformed scratch root', { session: { _meta: { '_mainframe.dev': { scratchRoot: 7 } } } }, null],
])('reads %s', (_name, capabilities, expected) => {
  expect(parseSessionCapabilities(response(capabilities))).toEqual(expected);
});

it.each<[string, object, { title: boolean; delete: boolean }]>([
  ['both standard methods', { session: { title: {}, delete: {} } }, { title: true, delete: true }],
  ['neither without a session object', {}, { title: false, delete: false }],
  [
    'only capability objects, not flags',
    { session: { title: true, delete: { _meta: {} } } },
    { title: false, delete: true },
  ],
])('advertises %s', (_name, capabilities, expected) => {
  expect(parseSessionMethods(response(capabilities))).toEqual(expected);
});

it('refuses an initialize reply on another protocol version', () => {
  expect(() => readInitialize({ ...response({}), protocolVersion: 3 })).toThrow('unsupported protocol version 3');
  expect(readInitialize(response({ session: { title: {} } })).methods).toEqual({ title: true, delete: false });
});

it.each<[string, MainframeCapabilities | null, number | null]>([
  ['an advertised interval', { heartbeatIntervalMs: 4000 }, 4000],
  ['no interval', {}, null],
  ['a zero interval', { heartbeatIntervalMs: 0 }, null],
  ['no capabilities at all', null, null],
])('arms the heartbeat watchdog for %s', (_name, capabilities, expected) => {
  expect(negotiatedHeartbeatMs(capabilities)).toBe(expected);
});

it('opts in through the client capabilities’ _meta, binary history only where it can be inflated', () => {
  const request = (binary: boolean) =>
    initializeRequest({ name: 'x', version: '1' }, { binaryHistoryFrames: binary, forms: false });
  const flags = (binary: boolean) =>
    (request(binary).capabilities as { _meta: Record<string, Record<string, unknown>> })._meta['_mainframe.dev'];
  expect(flags(true)).toMatchObject({
    turnRows: true,
    compressedReplay: true,
    heartbeat: true,
    queuedPrompts: true,
    retryMarkers: true,
    compactionProgress: true,
    resync: true,
    transcriptCleared: true,
    binaryHistoryFrames: true,
  });
  expect(flags(false)).not.toHaveProperty('binaryHistoryFrames');
  expect(request(true)).not.toHaveProperty('_meta');
});

it('advertises standard form elicitation only on a client that renders forms', () => {
  const capabilities = (forms: boolean) =>
    initializeRequest({ name: 'x', version: '1' }, { binaryHistoryFrames: false, forms }).capabilities;
  expect(capabilities(true)).toMatchObject({ elicitation: { form: {} } });
  expect(capabilities(false)).not.toHaveProperty('elicitation');
});
