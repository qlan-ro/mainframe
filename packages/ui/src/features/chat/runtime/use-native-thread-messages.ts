import { useMemo } from 'react';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { useUnsentMessages } from '../composer/unsent/unsent-store';
import { TranscriptProjector } from '../controller/transcript-projector';

/**
 * The native message list for an `ExternalThread({ messages })` mount — one identity-preserving projector per caller.
 * `shown`: a caller that scrolls through the chat passes the window a jump opened, others follow the live tail.
 */
export function useNativeThreadMessages(state: ChatThreadState, shown = state.messages): TranscriptMessage[] {
  const projector = useMemo(() => new TranscriptProjector(), []);
  const unsent = useUnsentMessages((s) => s.entries);
  return useMemo(() => projector.projectMessages(state, shown, unsent), [projector, state, shown, unsent]);
}
