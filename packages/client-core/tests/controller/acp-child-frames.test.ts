/** Which frames a chat takes from the sessions it owns: its own as they are, its children's folded into its transcript. */
import { expect, it, vi } from 'vitest';
import type { JsonRpcNotification, SessionUpdate } from '@qlan-ro/mainframe-types';
import { AcpChildSessions } from '../../src/acp-child-sessions';
import { AcpInboundRequests } from '../../src/acp-inbound-requests';
import { AcpNotificationRouter } from '../../src/acp-notification-router';
import { chatOwns, frameForChat } from '../../src/controller/acp-child-frames';
import { runtime } from '../runtime';

const ROOT = 'chat-1';
const CHILD = 'chat-1/agent/a1';
const NESTED = 'chat-1/agent/b2';
const created = { '_mainframe.dev': { created: true, parentToolCallId: 'tool:a1' } };
const text = (value: string) => [{ type: 'text' as const, text: value }];

/** A connection that heard `ROOT` announce `CHILD`, and `CHILD` announce `NESTED`. */
function announced() {
  const children = new AcpChildSessions();
  const inbound = new AcpInboundRequests(runtime, { result: vi.fn(), error: vi.fn() }, false);
  const router = new AcpNotificationRouter(runtime, () => {}, inbound, children);
  const announce = (parent: string, child: string) =>
    router.handleNotification({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId: parent, update: { sessionUpdate: 'subagent_update', sessionId: child } },
    } as JsonRpcNotification);
  announce(ROOT, CHILD);
  announce(CHILD, NESTED);
  return { rootSessionOf: (sessionId: string) => children.rootOf(sessionId) };
}

const message: SessionUpdate = {
  sessionUpdate: 'agent_message',
  messageId: 'message:m1',
  content: text('hi'),
  _meta: created,
};
const running: SessionUpdate = { sessionUpdate: 'state_update', state: 'running' };
const nested: SessionUpdate = { sessionUpdate: 'subagent_update', sessionId: NESTED, state: { state: 'running' } };

it.each<[string, string, SessionUpdate, SessionUpdate]>([
  ['its own frame as it is', ROOT, running, running],
  ['a child item, unchanged', CHILD, message, message],
  ['a nested child item, unchanged', NESTED, message, message],
  ['a nested announcement, for its list of children', CHILD, nested, nested],
  [
    'a message the child received, as the user-role item the snapshots carry',
    CHILD,
    {
      sessionUpdate: 'session_message',
      messageId: 'message:u1',
      recipientSessionId: CHILD,
      content: text('more'),
      _meta: created,
    },
    { sessionUpdate: 'user_message', messageId: 'message:u1', content: text('more'), _meta: created },
  ],
  [
    'a chunk of one',
    CHILD,
    { sessionUpdate: 'session_message_chunk', messageId: 'message:u1', content: { type: 'text', text: '!' } },
    { sessionUpdate: 'user_message_chunk', messageId: 'message:u1', content: { type: 'text', text: '!' } },
  ],
])('takes %s', (_name, sessionId, update, shown) => {
  expect(frameForChat(announced(), ROOT, sessionId, update)).toEqual(shown);
});

it.each<[string, string, SessionUpdate]>([
  ['the child’s own state', CHILD, { sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' }],
  ['the child’s history marker', CHILD, { sessionUpdate: 'replay_complete' }],
  ['the child’s usage', CHILD, { sessionUpdate: 'usage_update', used: 10, size: 100 }],
  [
    'the parent’s launch prompt, which its launching call shows',
    CHILD,
    { sessionUpdate: 'session_message', messageId: 'prompt:a1', senderSessionId: ROOT, content: text('Find it') },
  ],
  ['a frame of another chat', 'chat-2', message],
  ['a child it never heard announced', 'chat-1/agent/zz', message],
])('leaves out %s', (_name, sessionId, update) => {
  expect(frameForChat(announced(), ROOT, sessionId, update)).toBeUndefined();
});

it('owns the requests of its children, and no other session’s', () => {
  const lookup = announced();
  expect([ROOT, CHILD, NESTED, 'chat-2', 'chat-1/agent/zz'].map((id) => chatOwns(lookup, ROOT, id))).toEqual([
    true,
    true,
    true,
    false,
    false,
  ]);
});
