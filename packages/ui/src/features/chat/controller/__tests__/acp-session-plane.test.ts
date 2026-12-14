/** What a facade frame becomes for this chat, and what goes back: gate answers, prompts, capabilities. */
import { expect, it, vi } from 'vitest';
import {
  AttachmentsNotHonored,
  NotSentError,
  PromptConnectionLost,
  type PromptExtensions,
} from '@qlan-ro/mainframe-client-core';
import type { ControlResponse, MainframeCapabilities, PromptSendMeta } from '@qlan-ro/mainframe-types';
import { attachedRig, chunk, planeRig } from './acp-plane-kit';
import { CHAT_ID, MAINFRAME_PROMPTS, flushMicrotasks, makeFakeAcpClient, type FakeAcpClient } from './acp-test-kit';

const OPTIONS = [{ optionId: 'allow-once', name: 'Allow', kind: 'allow_once' as const }];
const control = (requestId: string) => ({
  requestId,
  toolName: 'Bash',
  toolUseId: 'tu-1',
  input: { command: 'ls' },
  suggestions: [],
});
const gate = (sessionId: string, requestId?: string) => ({
  sessionId,
  title: 'Run a command',
  options: OPTIONS,
  ...(requestId && { _meta: { '_mainframe.dev': { controlRequest: control(requestId) } } }),
});
const DISMISSED = { outcome: { outcome: 'cancelled' } };
const usage = { sessionUpdate: 'usage_update' as const, used: 50_000, size: 200_000 };
const queued = { messageId: 'm1', chatId: CHAT_ID, uuid: 'u1', content: 'queued', timestamp: 't' };
const proposal = { type: 'markdown' as const, planId: 'plan-proposal-r1', content: '- a' };

it.each<[string, (client: FakeAcpClient, id: string) => void, object[]]>([
  [
    'content, which ends a reconnect status',
    (client, id) => client.emitUpdate(id, chunk('m1')),
    [{ type: 'retry.cleared' }, { type: 'transcript.updated', messages: [{ role: 'assistant', id: 'm1' }] }],
  ],
  [
    'an overlay removal, which does not',
    (client, id) => client.emitUpdate(id, { sessionUpdate: 'agent_message', messageId: 'm1', content: [] }),
    [{ type: 'transcript.updated' }],
  ],
  [
    'a running turn, with its start',
    (client, id) =>
      client.emitUpdate(id, {
        sessionUpdate: 'state_update',
        state: 'running',
        _meta: { '_mainframe.dev': { startedAtMs: 1_790_000_000_000 } },
      }),
    [{ type: 'run.started', startedAtMs: 1_790_000_000_000 }],
  ],
  [
    'an idle turn: the stop itself waits for the content to settle',
    (client, id) => client.emitUpdate(id, { sessionUpdate: 'state_update', state: 'idle' }),
    [{ type: 'retry.cleared' }],
  ],
  ['the queue', (client, id) => client.emitQueueState(id, [queued]), [{ type: 'queued.snapshot', refs: [queued] }]],
  ['an emptied queue', (client, id) => client.emitQueueState(id, []), [{ type: 'queued.snapshot', refs: [] }]],
  ['a compaction', (client, id) => client.emitCompaction(id, 'started'), [{ type: 'compact.started' }]],
  ['a status reset', (client, id) => client.emitCompaction(id, 'reset'), [{ type: 'compact.reset' }]],
  ['its boundary', (client, id) => client.emitCompaction(id, 'done'), [{ type: 'compact.done' }]],
  ['a cleared transcript', (client, id) => client.emitTranscriptCleared(id), [{ type: 'transcript.cleared' }]],
  [
    'a provider retry',
    (client, id) => client.emitRetryStatus(id, { attempt: 2, maxAttempts: 5 }),
    [{ type: 'retry.status', attempt: 2, maxAttempts: 5 }],
  ],
  [
    'a provider retry with no known maximum',
    (client, id) => client.emitRetryStatus(id, { attempt: 3 }),
    [{ type: 'retry.status', attempt: 3, maxAttempts: undefined }],
  ],
  [
    'context usage, at the CLI’s own percentage',
    (client, id) => client.emitUpdate(id, { ...usage, _meta: { '_mainframe.dev': { percentage: 1.5 } } }),
    [{ type: 'context.usage', percentage: 1.5, totalTokens: 50_000, maxTokens: 200_000 }],
  ],
  [
    'context usage without one',
    (client, id) => client.emitUpdate(id, usage),
    [{ type: 'context.usage', percentage: 25, totalTokens: 50_000, maxTokens: 200_000 }],
  ],
  [
    'usage sent in parts, once both halves are known',
    (client, id) => {
      client.emitUpdate(id, { sessionUpdate: 'usage_update', used: 50_000 });
      client.emitUpdate(id, { sessionUpdate: 'usage_update', size: 200_000 });
    },
    [{ type: 'context.usage', percentage: 25, totalTokens: 50_000, maxTokens: 200_000 }],
  ],
  [
    'each plan change, as the whole set the session now holds',
    (client, id) => {
      client.emitUpdate(id, { sessionUpdate: 'plan_update', plan: proposal });
      client.emitUpdate(id, { sessionUpdate: 'plan_removed', planId: proposal.planId });
    },
    [
      { type: 'plans.updated', plans: [proposal] },
      { type: 'plans.updated', plans: [] },
    ],
  ],
  [
    'a gate, with the carried request and the wire’s options',
    (client, id) => client.emitPermissionRequest('rpc-1', gate(id, 'req-1')),
    [
      {
        type: 'permission.requested',
        requestId: 'req-1',
        request: control('req-1'),
        options: OPTIONS,
        synthesizedRequest: false,
      },
    ],
  ],
  [
    'a gate that carries no request, rendered from its options alone',
    (client, id) => client.emitPermissionRequest('gate-bare', gate(id)),
    [
      {
        type: 'permission.requested',
        requestId: 'bare',
        request: { requestId: 'bare', toolName: '(unknown tool)', toolUseId: 'bare', input: {}, suggestions: [] },
        options: OPTIONS,
        synthesizedRequest: true,
      },
    ],
  ],
  [
    'a gate withdrawn, by the id it came under',
    (client, id) => {
      client.emitPermissionRequest('rpc-5', gate(id, 'req-5'));
      client.emitRequestCancelled(id, 'rpc-5');
    },
    [
      { type: 'permission.requested', requestId: 'req-5' },
      { type: 'permission.resolved', requestId: 'req-5' },
    ],
  ],
])('dispatches %s, for this chat only', async (_name, emit, expected) => {
  const { client, events } = await attachedRig({ ids: [], capabilities: null });

  emit(client, 'other-chat');
  client.emitResync('other-chat');
  expect(events).toEqual([]);
  expect(client.resumeCalls).toEqual([]);

  emit(client, CHAT_ID);
  expect(events).toHaveLength(expected.length);
  expect(events).toMatchObject(expected);
});

const selected = (optionId: string) => (controlResponse: ControlResponse) => ({
  outcome: { outcome: 'selected', optionId },
  _meta: { '_mainframe.dev': { controlResponse } },
});
it.each<
  [string, string, string | undefined, ControlResponse['behavior'], string | undefined, (r: ControlResponse) => object]
>([
  ['under the rpc id the gate came on', 'rpc-42', 'req', 'allow', undefined, selected('allow-once')],
  ['with the option clicked, not one guessed', 'rpc-7', 'req', 'allow', 'allow-always', selected('allow-always')],
  ['to a gate without a request', 'gate-req', undefined, 'allow', 'allow-once', selected('allow-once')],
  ['a deny the gate offers no option for as dismissed', 'rpc-9', 'req', 'deny', undefined, () => DISMISSED],
])('answers %s', async (_name, arrivesOn, carried, behavior, clicked, expected) => {
  const { client, plane, events } = await attachedRig();
  client.emitPermissionRequest(arrivesOn, gate(CHAT_ID, carried));
  const response: ControlResponse = { requestId: 'req', toolUseId: 'tu-1', behavior };

  plane.replyToPermission(response, clicked);

  expect(client.respondCalls).toEqual([{ id: arrivesOn, response: expected(response) }]);
  expect(events).toContainEqual({ type: 'permission.resolved', requestId: 'req' });
});

it('answers a gate with no clicked option by the offered choice of its effect', async () => {
  const { client, plane } = await attachedRig();
  const choices = [
    { optionId: 'choice-0', name: 'Yes, implement this plan', kind: 'allow_once' as const },
    { optionId: 'choice-1', name: 'No, keep planning', kind: 'reject_once' as const },
  ];
  client.emitPermissionRequest('rpc-1', { ...gate(CHAT_ID, 'go'), options: choices });
  client.emitPermissionRequest('rpc-2', { ...gate(CHAT_ID, 'stay'), options: choices });

  plane.replyToPermission({ requestId: 'go', toolUseId: 'tu-1', behavior: 'allow' });
  plane.replyToPermission({ requestId: 'stay', toolUseId: 'tu-1', behavior: 'deny', message: 'Smaller steps' });

  expect(client.respondCalls.map(({ id, response }) => [id, response.outcome])).toEqual([
    ['rpc-1', { outcome: 'selected', optionId: 'choice-0' }],
    ['rpc-2', { outcome: 'selected', optionId: 'choice-1' }],
  ]);
});

it('sends no answer for a gate that was withdrawn, or never shown', async () => {
  const { client, plane } = await attachedRig();
  const response: ControlResponse = { requestId: 'req', toolUseId: 'tu-1', behavior: 'allow' };
  vi.spyOn(console, 'warn').mockImplementation(() => {});

  plane.replyToPermission(response, 'allow-once');
  client.emitPermissionRequest('rpc-1', gate(CHAT_ID, 'req'));
  client.emitRequestCancelled(CHAT_ID, 'rpc-1');
  plane.replyToPermission(response, 'allow-once');

  expect(client.respondCalls).toEqual([]);
});

const PLAIN: PromptExtensions = { delivery: [], attachmentIds: false, command: false };
const EVERYTHING: PromptSendMeta = {
  attachmentIds: ['a1'],
  command: { name: 'review', source: 'mainframe' },
  delivery: 'steer',
};
it.each<[string, PromptExtensions, PromptSendMeta, object]>([
  [
    'all of it, a Steer as steer_only, to a Mainframe daemon',
    MAINFRAME_PROMPTS,
    EVERYTHING,
    { ...EVERYTHING, delivery: 'steer_only' },
  ],
  [
    'a Steer as steer where steer_only is not offered',
    { ...PLAIN, delivery: ['hold', 'steer'] },
    { delivery: 'steer' },
    { delivery: 'steer' },
  ],
  ['text alone to a plain peer', PLAIN, { command: EVERYTHING.command, delivery: 'steer' }, {}],
])('writes a prompt under its key with %s', async (_name, extensions, meta, sent) => {
  const { client, plane } = planeRig();
  client.prompts.extensions = extensions;
  await plane.bindClient(client);

  const submission = await plane.sendPrompt('text', meta, 'key-1');

  expect(submission).toMatchObject({ key: 'key-1', progress: 'waiting' });
  expect(client.promptCalls.map(({ request }) => request)).toEqual([
    {
      sessionId: CHAT_ID,
      prompt: [{ type: 'text', text: 'text' }],
      idempotencyKey: 'key-1',
      ...(Object.keys(sent).length > 0 && { _meta: { '_mainframe.dev': sent } }),
    },
  ]);
});

it('writes nothing, and says so, with no client or attachments a peer cannot take', async () => {
  const { client, plane } = planeRig();
  await expect(plane.sendPrompt('text', {}, 'key-1')).rejects.toThrow(NotSentError);

  client.prompts.extensions = PLAIN;
  await plane.bindClient(client);
  await expect(plane.sendPrompt('text', { attachmentIds: ['a1'] }, 'key-2')).rejects.toThrow(AttachmentsNotHonored);
  expect(client.promptCalls).toEqual([]);
});

/** A client whose capabilities can change under it. */
function observable(flags: MainframeCapabilities | null) {
  let current = flags;
  const listeners = new Set<(value: MainframeCapabilities | null) => void>();
  const everAdded: Array<(value: MainframeCapabilities | null) => void> = [];
  const client = Object.defineProperty(makeFakeAcpClient(), 'mainframeCapabilities', { get: () => current });
  client.onCapabilitiesChanged = (listener) => {
    listeners.add(listener);
    everAdded.push(listener);
    return () => listeners.delete(listener);
  };
  const replace = (value: MainframeCapabilities | null, notify = true) => {
    current = value;
    if (notify) listeners.forEach((listener) => listener(value));
  };
  return { client, listeners, everAdded, replace };
}
const AUTHORITATIVE = { authoritativeItemStreaming: true };
const support = (authoritativeItemStreaming: boolean) => ({ type: 'capabilities.updated', authoritativeItemStreaming });

it('follows the client’s streaming capability through dormancy, once per change, until disposed', async () => {
  const { client, listeners, replace } = observable(AUTHORITATIVE);
  const { plane, events } = planeRig();
  await plane.attach(client);
  replace(AUTHORITATIVE);
  expect(events.filter(({ type }) => type === 'capabilities.updated')).toEqual([support(true)]);

  plane.detach();
  replace({ authoritativeItemStreaming: false });
  expect(events.slice(-1)).toEqual([support(false)]);
  expect(client.resumeCalls).toHaveLength(1);

  // Changed with nobody told: binding the same client again reads it.
  replace(AUTHORITATIVE, false);
  await plane.reactivate(client);
  expect(events).toContainEqual(support(true));
  expect(events.filter(({ type }) => type === 'capabilities.updated')).toHaveLength(3);
  expect(listeners.size).toBe(1);
  plane.dispose();
  expect(listeners.size).toBe(0);
});

it('starts over on another client, and hears nothing more from one replaced or disposed', () => {
  const first = observable(AUTHORITATIVE);
  const last = observable(null);
  const { plane, events } = planeRig();
  plane.bindClient(first.client);
  // An older port: a snapshot only, and the flag absent.
  plane.bindClient(makeFakeAcpClient({ capabilities: { itemCreationMarkers: true } }));
  expect(events).toEqual([support(true), support(false)]);
  expect(first.listeners.size).toBe(0);

  plane.bindClient(last.client);
  first.everAdded[0]!(AUTHORITATIVE);
  plane.dispose();
  last.replace(AUTHORITATIVE, false);
  last.everAdded[0]!(AUTHORITATIVE);
  expect(events).toHaveLength(2);
});

it('sends a prompt its connection dropped again, under its key, once the session is back', async () => {
  const rig = await attachedRig();
  await rig.plane.sendPrompt('hello', {}, 'key-1');
  rig.client.promptCalls[0]!.refuse(new PromptConnectionLost());
  await flushMicrotasks();

  rig.client.nextResumeMeta = { fullReplay: true };
  rig.client.emitReconnect();
  await flushMicrotasks();
  expect(rig.client.promptCalls).toHaveLength(1);
  rig.complete();
  await flushMicrotasks();

  const [lost, resent] = rig.client.promptCalls.map(({ request }) => request);
  expect(resent).toEqual(lost);
  expect(lost).toMatchObject({ idempotencyKey: 'key-1' });
});
