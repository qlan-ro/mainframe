import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { retryStatusLabel } from '../../thread/retry-status';
import { HIDDEN, turnPhase, type TurnPhase } from '../../thread/turn-phase';
import { useStableLabel } from '../../thread/use-stable-label';
import { useThreadMessagesSelector } from '../../view-model/message-data';
import { useTranscriptScope } from './transcript-scope';
import { useTurnSelector } from './turn-context';

const SEP = '\u0000';
const encode = (phase: TurnPhase): string =>
  phase.kind === 'label' ? [phase.kind, phase.identity, phase.text].join(SEP) : phase.kind;
function decode(value: string): TurnPhase {
  const [kind, identity = '', text = ''] = value.split(SEP);
  if (kind === 'label') return { kind, identity, text };
  return kind === 'needs-you' ? { kind } : HIDDEN;
}

/**
 * What the running turn does now, for its progress indicator (`TurnProgress`) and the legacy list's status row: the
 * one place a phase label is read (`turn-phase.ts`). A phase holds for a second, so the gaps between calls do not
 * flicker; a reconnect's new count shows at once.
 *
 * `live` false (no turn runs): hidden, and nothing here re-renders its reader.
 */
export function useTurnProgress(live: boolean): TurnPhase {
  const { pendingToolIds } = useTranscriptScope();
  const stopping = useChatExtrasSelector((extras) => live && extras?.state.runState.type === 'cancelling');
  const compacting = useChatExtrasSelector((extras) => live && extras?.state.compacting === true);
  const asked = useChatExtrasSelector((extras) => live && Object.keys(extras?.permissions ?? {}).length > 0);
  // A request of an agent the turn started holds the turn too (`build-turns` places it).
  const held = useTurnSelector(
    ({ model }) => live && model.runningKey !== undefined && model.turns.get(model.runningKey)?.needsYou === true,
    false,
  );
  const awaitingInput = asked || held;
  const reconnecting = useChatExtrasSelector((extras) =>
    live && extras?.state.retry ? retryStatusLabel(extras.state.retry) : null,
  );
  // Selected as a string, so an unchanged phase re-renders nothing on a streamed chunk.
  const phase = useThreadMessagesSelector((messages) =>
    live
      ? encode(turnPhase({ stopping, compacting, awaitingInput, reconnecting }, messages, pendingToolIds))
      : 'hidden',
  );
  const decoded = decode(phase);
  const identity = decoded.kind === 'label' ? decoded.identity : decoded.kind;
  return decode(useStableLabel({ identity, text: phase }));
}
