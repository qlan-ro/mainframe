/** The smallest `AcpSessionAttachmentHost`, for tests that only read what the attachment dispatches. */
import { vi } from 'vitest';
import type { ChatStateEvent } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { ReplayStage } from '@qlan-ro/mainframe-client-core/controller/acp-replay-stage';
import type { AcpSessionAttachmentHost } from '../acp-session-attachment';
import { CHAT_ID, SESSION_CWD } from './acp-test-kit';

export function makeHost() {
  const dispatch = vi.fn<(event: ChatStateEvent) => void>();
  const host: AcpSessionAttachmentHost = {
    getChatId: () => CHAT_ID,
    resolveSessionCwd: async () => SESSION_CWD,
    dispatch,
    isDisposed: () => false,
    nextReplayFrom: () => ({ type: 'start' }),
    resetSettledCursor: vi.fn(),
    clearDurableCursor: vi.fn(),
    advanceCursorFromNotification: vi.fn(),
    resetAccumulator: vi.fn(),
    hasAccumulatedItems: () => false,
    onSessionUpdate: vi.fn(),
    onTurnRow: vi.fn(),
    onPermissionRequest: vi.fn(),
    onElicitationRequest: vi.fn(),
    onRequestCancelled: vi.fn(),
    beginReplay: ({ full }) => new ReplayStage(full, null),
    completeReplay: vi.fn(),
    discardReplay: vi.fn(),
  };
  return { host, dispatch };
}
