/** A chat's background tasks: what its own state holds, and the daemon's list, which the test file mocks. */
import { vi } from 'vitest';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { listBackgroundTasks } from '@/lib/api/background-tasks';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { buildChatExtras } from '../../../runtime/chat-extras';

/** The chat's extras while its state holds one running task of `kind`, or none. */
export function extrasWith(kind?: 'agent' | 'bash') {
  const state = createChatThreadState('chat-fixture');
  const backgroundTasks = kind ? { bg: { id: 'bg', kind, description: 'x', startedAt: 1 } } : {};
  return buildChatExtras({} as AcpChatController, 31415, { ...state, backgroundTasks } as typeof state);
}

/** The daemon lists one task, by default the running sub-agent of the call `agent`. */
export function listTask(task: object) {
  const listed = { id: 'bg', kind: 'agent', toolUseId: 'agent', status: 'running', startedAt: 1, ...task };
  vi.mocked(listBackgroundTasks).mockResolvedValue([listed] as never);
}
