import { expect, it, vi } from 'vitest';

vi.mock('@/lib/toast', () => ({ mfToast: { info: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

import type { ChatStateEvent } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';
import { AcpSessionPlane } from '../acp-session-plane';
import { CHAT_ID, makeFakeAcpClient, SESSION_CWD, type FakeAcpClient } from './acp-test-kit';

async function attachedPlane(client: FakeAcpClient, events: ChatStateEvent[]): Promise<AcpSessionPlane> {
  const plane = new AcpSessionPlane({
    getChatId: () => CHAT_ID,
    resolveSessionCwd: async () => SESSION_CWD,
    dispatch: (event) => events.push(event),
    isDisposed: () => false,
  });
  await plane.attach(client);
  return plane;
}

const notice = (severity: string, title: string, description?: string) =>
  ({ sessionUpdate: 'notice', severity, title, ...(description ? { description } : {}) }) as SessionUpdate;

it('shows a notice for this chat once, however many views watch it, and touches no chat state', async () => {
  const client = makeFakeAcpClient();
  const events: ChatStateEvent[] = [];
  const planes = [await attachedPlane(client, events), await attachedPlane(client, events)];
  events.length = 0;

  client.emitUpdate('other-chat', notice('error', 'Elsewhere'));
  client.emitUpdate(CHAT_ID, notice('warning', 'Two config files', 'Using ~/.claude.json'));
  client.emitUpdate(CHAT_ID, notice('error', 'Hook failed'));
  client.emitUpdate(CHAT_ID, notice('critical', 'A severity this client does not know'));

  expect(mfToast.warning).toHaveBeenCalledExactlyOnceWith('Two config files', { description: 'Using ~/.claude.json' });
  expect(mfToast.error).toHaveBeenCalledExactlyOnceWith('Hook failed', undefined);
  expect(mfToast.info).toHaveBeenCalledExactlyOnceWith('A severity this client does not know', undefined);
  expect(events).toEqual([]);
  for (const plane of planes) plane.dispose();
});
