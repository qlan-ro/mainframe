import { useMemo } from 'react';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { TranscriptProjector } from '../controller/transcript-projector';

/** The native message list for an `ExternalThread({ messages })` mount — one identity-preserving projector per caller. */
export function useNativeThreadMessages(state: ChatThreadState): TranscriptMessage[] {
  const projector = useMemo(() => new TranscriptProjector(), []);
  return useMemo(() => projector.projectMessages(state), [projector, state]);
}
