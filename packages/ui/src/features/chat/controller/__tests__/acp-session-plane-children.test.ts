/** A chat's child sessions (subagents): their work inside its transcript, their gates on its cards, their state their own. */
import { expect, it } from 'vitest';
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import { attachedRig } from './acp-plane-kit';
import { CHAT_ID } from './acp-test-kit';

const CHILD = `${CHAT_ID}/agent/a1`;
const STRANGER = `${CHAT_ID}/agent/zz`;
const text = (value: string) => [{ type: 'text' as const, text: value }];
const inChild = { '_mainframe.dev': { created: true, parentToolCallId: 'tool:a1' } };

const launch: SessionUpdate = {
  sessionUpdate: 'tool_call_update',
  toolCallId: 'tool:a1',
  title: 'Task',
  status: 'in_progress',
  rawInput: { prompt: 'Find it', description: 'Find the flaky test', subagent_type: 'Explore' },
  _meta: { '_mainframe.dev': { created: true, subagent: true, sourceToolCallId: 'a1' } },
};
const announce: SessionUpdate = {
  sessionUpdate: 'subagent_update',
  sessionId: CHILD,
  title: 'Find the flaky test',
  state: { state: 'running' },
};
const said = (messageId: string, value: string): SessionUpdate => ({
  sessionUpdate: 'agent_message',
  messageId,
  content: text(value),
  _meta: inChild,
});

it('shows a child’s work inside the call that launched it, and keeps the child’s state off the chat', async () => {
  const rig = await attachedRig({ ids: [], settled: true });
  rig.client.emitUpdate(CHAT_ID, launch);
  rig.client.emitUpdate(CHAT_ID, announce);
  rig.client.emitUpdate(CHILD, { sessionUpdate: 'state_update', state: 'running' });
  rig.client.emitUpdate(CHILD, {
    sessionUpdate: 'session_message',
    messageId: 'prompt:a1',
    senderSessionId: CHAT_ID,
    recipientSessionId: CHILD,
    content: text('Find it'),
  });
  rig.client.emitUpdate(CHILD, said('message:c1', 'Found it'));
  rig.client.emitUpdate(STRANGER, said('message:z1', 'Not mine'));

  expect(rig.part('tool:a1')).toMatchObject({
    toolName: 'Task',
    messages: [
      { role: 'user', content: [{ text: 'Find it' }] },
      { role: 'assistant', content: [{ text: 'Found it' }] },
    ],
  });
  expect(rig.published().slice(-1)[0]).toEqual(['tool:a1']);
  expect(rig.events.filter((event) => event.type.startsWith('run.'))).toEqual([]);
  expect(rig.client.resumeCalls).toEqual([]);
});

const OPTIONS = [{ optionId: 'allow-once', name: 'Allow', kind: 'allow_once' as const }];
const control = (requestId: string) => ({
  requestId,
  toolName: 'Bash',
  toolUseId: 'tool-c',
  input: {},
  suggestions: [],
});
const gate = (sessionId: string, requestId: string) => ({
  sessionId,
  title: 'Run a command',
  options: OPTIONS,
  _meta: { '_mainframe.dev': { controlRequest: control(requestId) } },
});
const question = (sessionId: string) => ({
  mode: 'form' as const,
  sessionId,
  message: 'Which one?',
  requestedSchema: { type: 'object' as const, properties: { pick: { type: 'string' } } },
  _meta: {
    '_mainframe.dev': { controlRequest: control('q1'), questionFields: [{ field: 'pick', other: 'pick_other' }] },
  },
});

it('asks a child’s gates on its chat, answers under the request they came on, and drops one withdrawn', async () => {
  const { client, plane, events } = await attachedRig();
  client.emitPermissionRequest('rpc-0', gate(STRANGER, 'req-0'));
  client.emitUpdate(CHAT_ID, announce);
  client.emitPermissionRequest('rpc-1', gate(CHILD, 'req-1'));
  client.emitPermissionRequest('rpc-2', gate(CHILD, 'req-2'));
  client.emitElicitationRequest('rpc-3', question(CHILD));
  client.emitRequestCancelled(CHILD, 'rpc-2');
  plane.replyToPermission({ requestId: 'req-1', toolUseId: 'tool-c', behavior: 'allow' });

  expect(events.map((event) => [event.type, 'requestId' in event && event.requestId])).toEqual([
    ['permission.requested', 'req-1'],
    ['permission.requested', 'req-2'],
    ['permission.requested', 'q1'],
    ['permission.resolved', 'req-2'],
    ['permission.resolved', 'req-1'],
  ]);
  expect(client.respondCalls.map(({ id }) => id)).toEqual(['rpc-1']);
});
