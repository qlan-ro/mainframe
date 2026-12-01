import { useEffect, useState } from 'react';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { retryStatusLabel } from '../../thread/retry-status';
import { HIDDEN, QUIET, QUIET_MS, THINKING, turnPhase, type TurnPhase } from '../../thread/turn-phase';
import { useStableLabel } from '../../thread/use-stable-label';
import type { TranscriptMessage } from '../../view-model/transcript-message';
import { useThreadMessagesSelector } from '../../view-model/message-data';
import { NO_CHILDREN, type LiveChildren } from './live-children';
import { useTranscriptScope } from './transcript-scope';
import { useTurnSelector } from './turn-context';

const SEP = '\u0000';
/** A phase as one string, so a selector that returns it re-renders nothing while it is unchanged. */
export const encodePhase = (phase: TurnPhase): string =>
  phase.kind === 'label' ? [phase.kind, phase.identity, phase.text].join(SEP) : phase.kind;
function decode(value: string): TurnPhase {
  const [kind, identity = '', text = ''] = value.split(SEP);
  if (kind === 'label') return { kind, identity, text };
  if (kind === 'quiet') return QUIET;
  return kind === 'needs-you' ? { kind } : HIDDEN;
}

/** Rows that show work going on though their call returned: a background command's clock, a live agent's card. */
function runningRows(children: LiveChildren) {
  return {
    has: (call: string) =>
      children.background.has(call) ||
      children.byCall.get(call) === 'running' ||
      children.byCall.get(call) === 'queued',
  };
}

/**
 * Commands started during this run that still go on and that no loaded message holds: nothing on screen shows them,
 * so the indicator counts them. An agent's card always comes with the message that started it.
 */
function unseenCommands(children: LiveChildren, since: number | undefined, messages: readonly TranscriptMessage[]) {
  if (since === undefined || children.background.size === 0) return 0;
  const started = [...children.background].filter(([, at]) => at >= since).map(([call]) => call);
  if (!started.length) return 0;
  const loaded = new Set<string>();
  for (const message of messages)
    for (const part of message.content) if (part.type === 'tool-call') loaded.add(part.toolCallId);
  return started.filter((call) => !loaded.has(call)).length;
}

/**
 * What the running turn's progress indicator says (`TurnProgress`, and the legacy list's status row): the one place
 * a phase label is read (`turn-phase.ts`). A label holds for a second, so two labels never flicker into each other;
 * hiding and showing again happen at once, and Thinking after a quiet gap waits that gap's second.
 *
 * `live` false (no turn runs): hidden, and nothing here re-renders its reader.
 */
export function useTurnProgress(live: boolean): TurnPhase {
  const { pendingToolIds } = useTranscriptScope();
  const stopping = useChatExtrasSelector((extras) => live && extras?.state.runState.type === 'cancelling');
  const compacting = useChatExtrasSelector((extras) => live && extras?.state.compacting === true);
  const asked = useChatExtrasSelector((extras) => live && Object.keys(extras?.permissions ?? {}).length > 0);
  const since = useChatExtrasSelector((extras) => {
    const run = extras?.state.runState;
    return live && run && run.type !== 'idle' && 'startedAtMs' in run ? run.startedAtMs : undefined;
  });
  // A request of an agent the turn started holds the turn too (`build-turns` places it).
  const held = useTurnSelector(
    ({ model }) => live && model.runningKey !== undefined && model.turns.get(model.runningKey)?.needsYou === true,
    false,
  );
  const children = useTurnSelector((state) => state.children, NO_CHILDREN);
  const awaitingInput = asked || held;
  const reconnecting = useChatExtrasSelector((extras) =>
    live && extras?.state.retry ? retryStatusLabel(extras.state.retry) : null,
  );
  // Selected as a string, so an unchanged phase re-renders nothing on a streamed chunk.
  const phase = useThreadMessagesSelector((messages) => {
    if (!live) return 'hidden';
    const unseen = { agents: 0, commands: unseenCommands(children, since, messages) };
    const inputs = { stopping, compacting, awaitingInput, reconnecting, runningRows: runningRows(children), unseen };
    return encodePhase(turnPhase(inputs, messages, pendingToolIds));
  });
  return useHeldPhase(phase);
}

/** Whether a quiet gap has lasted its second. */
function useQuietElapsed(quiet: boolean): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!quiet) return;
    const timer = setTimeout(() => setElapsed(true), QUIET_MS);
    return () => {
      clearTimeout(timer);
      setElapsed(false);
    };
  }, [quiet]);
  return quiet && elapsed;
}

/**
 * A phase (`encodePhase`) as the indicator shows it: a quiet gap is hidden for its first second and reads Thinking
 * after it; a label holds for a second against the next, and hiding or showing again happens at once.
 */
export function useHeldPhase(phase: string): TurnPhase {
  const quiet = phase === QUIET.kind;
  const elapsed = useQuietElapsed(quiet);
  const shown = quiet ? (elapsed ? encodePhase(THINKING) : HIDDEN.kind) : phase;
  const decoded = decode(shown);
  const identity = decoded.kind === 'label' ? decoded.identity : decoded.kind;
  return decode(useStableLabel({ identity, text: shown, instant: HIDDEN.kind }));
}
