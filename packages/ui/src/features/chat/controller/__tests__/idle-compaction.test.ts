import { expect, it } from 'vitest';
import type { ChatStateEvent } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import { assistantForkPoint } from '../../messages/assistant-fork-point';
import { AcpSessionPlane } from '../acp-session-plane';
import { CHAT_ID, makeFakeAcpClient, SESSION_CWD, userMessageUpdate } from './acp-test-kit';

const compaction = {
  origin: 'idle',
  requestId: 'idle-compact:chat:run',
  sessionGeneration: 'session-1',
  commandUuid: 'internal-command',
  vendorId: 'vendor-1',
  beforeTokens: 197000,
  afterTokens: 19000,
};
const systemRow = (messageId: string, meta: object) =>
  ({
    sessionUpdate: 'agent_message',
    messageId,
    content: [],
    _meta: { '_mainframe.dev': { kind: 'system', isCompacted: true, ...meta } },
  }) as SessionUpdate;

it('shows an idle compaction as a system row, apart from an ordinary one and from the user’s own /compact', async () => {
  const events: ChatStateEvent[] = [];
  const client = makeFakeAcpClient();
  const plane = new AcpSessionPlane({
    getChatId: () => CHAT_ID,
    resolveSessionCwd: async () => SESSION_CWD,
    dispatch: (event) => events.push(event),
    isDisposed: () => false,
  });
  await plane.attach(client);
  const answer = [{ type: 'text' as const, text: 'Done' }];
  client.emitUpdate(CHAT_ID, { sessionUpdate: 'agent_message', messageId: 'answer', content: answer });
  events.length = 0;
  client.emitUpdate(CHAT_ID, systemRow('ordinary', {}));
  client.emitUpdate(CHAT_ID, systemRow('idle', { compaction, actionable: false, timestamp: '2026-11-10T00:00:00Z' }));
  client.emitUpdate(CHAT_ID, userMessageUpdate('manual', '/compact'));

  const messages = events.flatMap((event) => (event.type === 'transcript.updated' ? [event.messages] : []));
  expect(messages).toHaveLength(events.length);
  const shown = messages[messages.length - 1]!;
  expect(shown.map(({ id, role }) => [id, role])).toEqual([
    ['answer', 'assistant'],
    ['ordinary', 'system'],
    ['idle', 'system'],
    ['manual', 'user'],
  ]);
  expect(shown[0]).not.toHaveProperty('metadata.custom.mainframe.compaction');
  expect(shown[1]!.metadata?.custom?.mainframe).toEqual({ isCompacted: true });
  expect(shown[2]).toMatchObject({
    createdAt: new Date('2026-11-10T00:00:00Z'),
    metadata: { custom: { mainframe: { compaction, actionable: false } } },
  });
  expect(
    assistantForkPoint(
      shown.map(({ id, role }) => ({ id: id!, role })),
      'idle',
    ),
  ).toBeNull();
  expect(plane.takeUnreconciledUserMessages()).toEqual([{ content: [{ type: 'text', text: '/compact' }] }]);
  plane.dispose();
});
