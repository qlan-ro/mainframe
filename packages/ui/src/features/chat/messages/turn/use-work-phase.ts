import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { retryStatusLabel } from '../../thread/retry-status';
import { turnPhase } from '../../thread/turn-phase';
import { useStableLabel } from '../../thread/use-stable-label';
import { useThreadMessagesSelector } from '../../view-model/message-data';
import { useTranscriptScope } from './transcript-scope';

/**
 * What a turn at work is doing now, as its work row's title: Working while a call runs, Thinking while the model is
 * waited on, Writing while its text streams, and Stopping, Compacting or the reconnect count when those apply. A
 * phase holds for a second, so the gaps between calls do not flicker.
 *
 * `live` false (every turn that is over): "Working", and nothing here re-renders its row.
 */
export function useWorkPhase(live: boolean): string {
  const { pendingToolIds } = useTranscriptScope();
  const stopping = useChatExtrasSelector((extras) => live && extras?.state.runState.type === 'cancelling');
  const compacting = useChatExtrasSelector((extras) => live && extras?.state.compacting === true);
  const retry = useChatExtrasSelector((extras) =>
    live && extras?.state.retry ? retryStatusLabel(extras.state.retry) : null,
  );
  const phase = useThreadMessagesSelector((messages) =>
    live
      ? turnPhase(
          { stopping, compacting, awaitingInput: false, reconnecting: retry !== null },
          messages,
          pendingToolIds,
        )
      : 'Working',
  );
  return useStableLabel({ identity: phase, text: phase === 'Reconnecting' ? (retry ?? phase) : phase });
}
