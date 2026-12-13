import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { JsonRpcNotification, JsonRpcRequest } from '@qlan-ro/mainframe-types';
import { AcpNotificationRouter, type NotificationMethod } from '../src/acp-notification-router';
import { runtime } from './runtime';
import { base64Batch } from './synthetic-history';

/** `heartbeat` has no registrar: its listener is the constructor callback. */
const SUBSCRIBE: Record<
  Exclude<NotificationMethod, '_mainframe.dev/heartbeat'>,
  (router: AcpNotificationRouter, listener: (...args: unknown[]) => void) => () => void
> = {
  'session/update': (router, listener) => router.onSessionUpdate(listener),
  '_mainframe.dev/queue_state': (router, listener) => router.onQueueState(listener),
  '_mainframe.dev/transcript_cleared': (router, listener) => router.onTranscriptCleared(listener),
  '_mainframe.dev/compaction': (router, listener) => router.onCompaction(listener),
  '_mainframe.dev/retry_status': (router, listener) => router.onRetryStatus(listener),
  '_mainframe.dev/gate_resolved': (router, listener) => router.onGateResolved(listener),
  '_mainframe.dev/resync': (router, listener) => router.onResync(listener),
  '_mainframe.dev/cursor': (router, listener) => router.onCursor(listener),
  '_mainframe.dev/turn_update': (router, listener) => router.onTurnRow(listener),
};

let warn: MockInstance;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

/** A router with a listener on every method; `deliveries` logs which one was called, with what. */
function rig() {
  const deliveries: unknown[][] = [];
  const logged =
    (method: string) =>
    (...args: unknown[]) =>
      void deliveries.push([method, ...args]);
  const onRequestError = vi.fn();
  const router = new AcpNotificationRouter(runtime, logged('_mainframe.dev/heartbeat'), onRequestError);
  const unsubscribe = Object.entries(SUBSCRIBE).map(([method, on]) => on(router, logged(method)));
  unsubscribe.push(router.onUnknownSessionUpdate(logged('session/update#unknown')));
  const notify = (method: string, params: unknown) =>
    router.handleNotification({ jsonrpc: '2.0', method, params } as JsonRpcNotification);
  return { router, deliveries, onRequestError, unsubscribe, notify };
}

const chunk = (id: string) => ({
  sessionUpdate: 'agent_message_chunk',
  messageId: id,
  content: { type: 'text', text: id },
});
const REF = { messageId: 'm', chatId: 'c', uuid: 'u', content: 'queued', timestamp: '2026-09-15T00:00:00.000Z' };
const ENDED = { phase: 'ended', end: 'finished', needsYou: false };

it.each<[NotificationMethod, params: object, args: unknown[]]>([
  ['session/update', { sessionId: 'c', update: chunk('m1') }, ['c', chunk('m1')]],
  ['_mainframe.dev/heartbeat', { sequence: 7 }, [7]],
  ['_mainframe.dev/queue_state', { sessionId: 'c', refs: [REF] }, ['c', [REF]]],
  ['_mainframe.dev/transcript_cleared', { sessionId: 'c' }, ['c']],
  ['_mainframe.dev/compaction', { sessionId: 'c', phase: 'started' }, ['c', 'started']],
  ['_mainframe.dev/compaction', { sessionId: 'c', phase: 'reset' }, ['c', 'reset']],
  [
    '_mainframe.dev/retry_status',
    { sessionId: 'c', attempt: 2, maxAttempts: 5, reason: 'Reconnecting... 2/5' },
    ['c', { attempt: 2, maxAttempts: 5 }],
  ],
  ['_mainframe.dev/retry_status', { sessionId: 'c', attempt: 0 }, ['c', { attempt: 0 }]],
  ['_mainframe.dev/gate_resolved', { sessionId: 'c', requestId: 'gate-1' }, ['c', 'gate-1']],
  ['_mainframe.dev/resync', { sessionId: 'c' }, ['c']],
  [
    'session/update',
    { sessionId: 'c', update: { sessionUpdate: 'replay_complete' } },
    ['c', { sessionUpdate: 'replay_complete' }],
  ],
  ['_mainframe.dev/cursor', { sessionId: 'c', epoch: 'e', revision: 4 }, ['c', { epoch: 'e', revision: 4 }]],
  [
    '_mainframe.dev/turn_update',
    { sessionId: 'c', turnId: 'turn:c1', state: ENDED },
    ['c', { turnId: 'turn:c1', state: ENDED }],
  ],
])('%s reaches only its own listener: %j', (method, params, args) => {
  const { notify, deliveries } = rig();
  notify(method, params);
  expect(deliveries).toStrictEqual([[method, ...args]]);
});

it('hands a future update type to the unknown listeners with its payload, and drops a malformed known one', () => {
  const { notify, deliveries } = rig();
  const future = { sessionUpdate: 'future_thing', detail: { nested: [1] } };
  notify('session/update', { sessionId: 'c', update: future });
  notify('session/update', { sessionId: 'c', update: { sessionUpdate: 'agent_message_chunk' } });
  expect(deliveries).toStrictEqual([['session/update#unknown', 'c', future]]);
  expect(warn).toHaveBeenCalledOnce();
});

it('drops an unknown method silently, and a malformed one naming the failing path but not the payload', () => {
  const { notify, deliveries } = rig();
  notify('_mainframe.dev/unknown', {});
  expect(warn).not.toHaveBeenCalled();
  notify('_mainframe.dev/compaction', { sessionId: 'c', phase: 'not-a-phase' });
  expect(warn).toHaveBeenCalledWith('[acp-client] dropped malformed compaction at phase');
  expect(deliveries).toEqual([]);
});

it('dispatches a permission request, answers a malformed one with an error and ignores other requests', () => {
  const { router, onRequestError } = rig();
  const listener = vi.fn();
  router.onPermissionRequest(listener);
  const request = (id: string, method: string, params: unknown) =>
    router.handleRequest({ jsonrpc: '2.0', id, method, params } as JsonRpcRequest);

  request('other', 'session/cancel', {});
  request('bad', 'session/request_permission', 'not-an-object');
  expect(listener).not.toHaveBeenCalled();
  expect(onRequestError).toHaveBeenCalledExactlyOnceWith('bad', -32602, expect.any(String));

  const options = [{ optionId: 'allow-once', name: 'Allow', kind: 'allow_once' }];
  request('good', 'session/request_permission', { sessionId: 'c', title: 'Run a command', options });
  expect(listener).toHaveBeenCalledExactlyOnceWith('good', expect.objectContaining({ sessionId: 'c' }));
  expect(onRequestError).toHaveBeenCalledTimes(1);
});

describe('replay_batch', () => {
  const METHOD = '_mainframe.dev/replay_batch';

  it('fans its known updates out in order, skipping a malformed one, until the listener leaves', () => {
    const { notify, deliveries, unsubscribe } = rig();
    const malformed = { sessionUpdate: 'agent_message_chunk' };
    const batch = base64Batch([chunk('m1'), malformed, { sessionUpdate: 'future_thing' }, chunk('m2')], 'c');
    notify(METHOD, batch);
    const expected = [
      ['session/update', 'c', chunk('m1')],
      ['session/update', 'c', chunk('m2')],
    ];
    expect(deliveries).toEqual(expected);
    expect(warn).toHaveBeenCalledTimes(2);
    unsubscribe.forEach((leave) => leave());
    notify(METHOD, batch);
    expect(deliveries).toEqual(expected);
  });

  const good = base64Batch([chunk('m1')], 'c');
  it.each([
    ['an unknown encoding', { ...good, encoding: 'gzip' }],
    ['data that is not zlib', { ...good, data: 'not base64 zlib' }],
    ['a truncated stream', { ...good, data: good.data.slice(0, 4) }],
    ['malformed params', { nope: true }],
  ])('delivers nothing from %s', (_name, params) => {
    const { notify, deliveries } = rig();
    notify(METHOD, params);
    expect(deliveries).toEqual([]);
    expect(warn).toHaveBeenCalled();
  });
});

describe('turn_rows', () => {
  const METHOD = '_mainframe.dev/turn_rows';
  const SECRET = 'tool-output-secret';
  const RUNNING = { phase: 'running', needsYou: false };
  const first = { turnId: 'turn:a', origin: 'prompt', state: RUNNING, itemsBefore: 3 };
  const next = { turnId: 'turn:a', origin: 'prompt', state: RUNNING, continued: true };
  const item = (id: string) => ({
    sessionUpdate: 'agent_message',
    messageId: id,
    content: [{ type: 'text', text: SECRET }],
    _meta: { '_mainframe.dev': { itemCreated: true } },
  });
  const rows = [
    { ...first, items: [item('a1'), item('a2')] },
    { ...next, items: [item('a3')] },
  ];

  it.each([
    ['plain rows', { replace: true, rows }],
    ['compressed rows', { replace: false, batches: [base64Batch(rows, 'c')] }],
  ])('hands over each row’s info, then its items in order, from %s', (_name, encoding) => {
    const { notify, deliveries } = rig();
    notify(METHOD, { sessionId: 'c', ...encoding });
    expect(deliveries).toEqual([
      ['_mainframe.dev/turn_update', 'c', first],
      ['session/update', 'c', item('a1')],
      ['session/update', 'c', item('a2')],
      ['_mainframe.dev/turn_update', 'c', next],
      ['session/update', 'c', item('a3')],
    ]);
  });

  it('marks a replacing message as a snapshot start before its first row, and a continuation as none', () => {
    const { router, notify, deliveries } = rig();
    router.onSnapshotStart((sessionId) => void deliveries.push(['snapshot start', sessionId]));
    notify(METHOD, { sessionId: 'c', replace: true, rows: rows.slice(0, 1) });
    notify(METHOD, { sessionId: 'c', replace: false, rows: rows.slice(1) });
    expect(deliveries.map(([kind]) => kind)).toEqual([
      'snapshot start',
      '_mainframe.dev/turn_update',
      'session/update',
      'session/update',
      '_mainframe.dev/turn_update',
      'session/update',
    ]);
  });

  const batch = (entries: unknown[], overrides = {}) => ({
    sessionId: 'c',
    batches: [{ ...base64Batch(entries, 'c'), ...overrides }],
  });
  it.each<[string, object, session: string | undefined, logged: string]>([
    ['a batch for another session', { sessionId: 'c', batches: [base64Batch(rows, 'other')] }, 'c', ''],
    ['an undecodable batch', batch(rows, { data: btoa('not zlib') }), 'c', 'undecodable'],
    ['a malformed row', batch([{ ...rows[0], state: { phase: SECRET } }]), 'c', 'turn row 0 at state.phase'],
    ['an extra malformed row', batch([...rows, { turnId: SECRET }], { count: 2 }), 'c', '3 entries, expected 2'],
    ['a malformed message', { sessionId: 'c', rows: [{ ...rows[0], origin: SECRET }] }, 'c', 'rows.0.origin'],
    ['a message naming no session', { rows }, undefined, 'sessionId'],
  ])('%s rejects the snapshot whole and logs none of its content', (_name, message, session, logged) => {
    const { router, notify, deliveries } = rig();
    const rejected = vi.fn();
    router.onSnapshotRejected(rejected);
    notify(METHOD, { replace: false, ...message });
    expect(rejected).toHaveBeenCalledExactlyOnceWith(session);
    expect(deliveries).toEqual([]);
    const log = JSON.stringify(warn.mock.calls);
    expect(log).toContain(logged);
    expect(log).not.toContain(SECRET);
  });
});
