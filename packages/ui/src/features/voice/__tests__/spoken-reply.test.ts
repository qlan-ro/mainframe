/** Voice over the chat's real controller. Frames carry the names the daemon gives them. The end of a turn settles late. */
import { beforeEach, expect, it, vi } from 'vitest';
import { REVISION_REPLAY_CURSOR, type SessionUpdate } from '@qlan-ro/mainframe-types';
import { AGENT_ERROR, createChatVoiceTarget } from '@qlan-ro/mainframe-client-core/voice/chat-target';
import { ReplyReader } from '@qlan-ro/mainframe-client-core/voice/speakable';
import { CHAT_ID, flushMicrotasks, makeChat, makeController } from '@/features/chat/controller/__tests__/acp-test-kit';
import { STAGED } from '@/features/chat/controller/__tests__/acp-plane-kit';
import { getChat } from '@/lib/api/chats';
import { chatVoiceSource } from '../chat-source';

vi.mock('@/lib/api/chats', () => ({
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));

beforeEach(() => void vi.mocked(getChat).mockResolvedValue(makeChat()));

/** `item_id` in mainframe-acp: the item is named after its container, which its metadata repeats. */
const wireId = (containerId: string) => `message:0:top:${containerId}`;
const said = (sessionUpdate: 'user_message' | 'agent_message', containerId: string, text: string, meta: object = {}) =>
  ({
    sessionUpdate,
    messageId: wireId(containerId),
    content: [{ type: 'text', text }],
    _meta: { '_mainframe.dev': { created: true, containerId, ...meta } },
  }) as SessionUpdate;
const agent = (containerId: string, text: string, meta?: object) => said('agent_message', containerId, text, meta);
const more = (containerId: string, text: string): SessionUpdate => ({
  sessionUpdate: 'agent_message_chunk',
  messageId: wireId(containerId),
  content: { type: 'text', text },
});
const turn = (state: 'running' | 'idle') => ({ sessionUpdate: 'state_update', state }) as SessionUpdate;

const REVISED = { ...STAGED, revisionCursors: true };
const cursor = { epoch: 'e1', revision: 1 };

/** Voice in a chat that is not on screen. */
async function listen() {
  const { ctrl, acpClient } = makeController(CHAT_ID, { active: false, capabilities: REVISED, holdReplay: true });
  acpClient.nextResumeMeta = { cursor };
  const reader = new ReplyReader();
  const read: string[] = [];
  const emit = (...updates: SessionUpdate[]) => updates.forEach((update) => acpClient.emitUpdate(CHAT_ID, update));
  const target = createChatVoiceTarget(chatVoiceSource(ctrl, async () => {}));
  target.follow((event) => {
    if (event.type === 'reply') read.push(...reader.take(event.reply));
  });
  await flushMicrotasks();
  acpClient.emitReplayComplete(CHAT_ID);
  await flushMicrotasks();
  return {
    acpClient,
    ctrl,
    read,
    emit,
    /** The daemon answers a send with the id of the message it inserted. */
    async say(text: string, containerId = 'u1', order: 'message first' | 'answer first' = 'message first') {
      const calls = acpClient.promptCalls.length;
      const sent = target.send(text, `key-${containerId}`);
      await vi.waitFor(() => expect(acpClient.promptCalls[calls]?.text).toBe(text));
      const message = () => emit(said('user_message', containerId, text), turn('running'));
      if (order === 'message first') message();
      acpClient.promptCalls[calls]!.insert(wireId(containerId));
      await flushMicrotasks();
      if (order === 'answer first') message();
      expect(await sent).toEqual({ kind: 'sent' });
    },
    /** The history a resume brings, then its reply. */
    async replay(...updates: SessionUpdate[]) {
      await flushMicrotasks();
      emit(...updates);
      acpClient.emitReplayComplete(CHAT_ID);
      await flushMicrotasks();
    },
  };
}

it.each(['message first', 'answer first'] as const)('reads the reply to a spoken message, %s', async (order) => {
  const { read, emit, say } = await listen();
  emit(said('user_message', 'u0', 'typed'), agent('a0', 'Old answer.'), turn('idle'));
  await say('How did the build go?', 'u1', order);
  emit(agent('a1', 'The build '), more('a1', 'passed.\n\nTwo notes'));
  expect(read).toEqual(['The build passed.']);
  emit(agent('a1', 'The build passed.\n\nTwo notes need a title.'), turn('idle'));
  await vi.waitFor(() => expect(read).toEqual(['The build passed.', 'Two notes need a title.']));
  emit(said('user_message', 'u2', 'typed'), agent('a2', 'Typed answer.'), turn('idle'));
  expect(read).toHaveLength(2);
});

it('tells the agent that a message was spoken, and only then', async () => {
  const { acpClient, ctrl, say } = await listen();
  acpClient.prompts.extensions = { ...acpClient.prompts.extensions, turnContext: true };
  await say('Make it Monday');
  void ctrl.sendKeyed('Typed', 'typed-1');
  await flushMicrotasks();
  const sent = acpClient.promptCalls.map(({ request }) => [request.prompt, request._meta?.['_mainframe.dev']]);
  expect(sent).toEqual([
    [[{ type: 'text', text: 'Make it Monday' }], { turnContext: { spoken: true } }],
    [[{ type: 'text', text: 'Typed' }], undefined],
  ]);
});

it('never reads a subagent, a system line or the text of an error', async () => {
  const { read, emit, say } = await listen();
  await say('Go on');
  emit(
    {
      sessionUpdate: 'tool_call_update',
      toolCallId: 't1',
      title: 'Agent',
      status: 'in_progress',
      _meta: { '_mainframe.dev': { created: true, containerId: 'a1' } },
    } as SessionUpdate,
    said('user_message', 'p1', 'Subagent prompt', { parentToolCallId: 't1' }),
    agent('p2', 'Subagent report.', { parentToolCallId: 't1' }),
    agent('s1', 'Conversation compacted', { kind: 'system' }),
    agent('x1', '401 token=abc', { kind: 'error', errorText: '401 token=abc' }),
    agent('a2', 'Done.'),
    turn('idle'),
  );
  await vi.waitFor(() => expect(read).toEqual([AGENT_ERROR, 'Done.']));
});

it('reads what the agent said while the connection was down, once', async () => {
  const { acpClient, read, emit, say, replay } = await listen();
  await say('Go on');
  emit(agent('a1', 'First step done.'), agent('a2', 'Second'));
  acpClient.emitReconnect();
  await flushMicrotasks();
  expect(acpClient.resumeCalls[1]?.cursor).toEqual({ type: REVISION_REPLAY_CURSOR, ...cursor });
  await replay(agent('a2', 'Second step done.'), agent('a3', 'All done.'), turn('idle'));
  await vi.waitFor(() => expect(read).toEqual(['First step done.', 'Second step done.', 'All done.']));
});

it('goes on reading after a resync brings the whole chat again', async () => {
  const { acpClient, read, emit, say, replay } = await listen();
  await say('Go on');
  emit(agent('a1', 'One.'), agent('a2', 'Two'));
  acpClient.nextResumeMeta = { fullReplay: true, cursor: { epoch: 'e2', revision: 4 } };
  acpClient.emitResync(CHAT_ID);
  const history = [said('user_message', 'u1', 'Go on'), agent('a1', 'One.'), agent('a2', 'Two, complete.')];
  await replay(...history, turn('running'));
  emit(agent('a3', 'Three.'), turn('idle'));
  await vi.waitFor(() => expect(read).toEqual(['One.', 'Two, complete.', 'Three.']));
});
