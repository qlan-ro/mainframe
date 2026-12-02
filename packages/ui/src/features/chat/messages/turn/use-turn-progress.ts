import { useEffect, useState } from 'react';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { retryStatusLabel } from '../../thread/retry-status';
import { HIDDEN, QUIET, QUIET_MS, THINKING, turnPhase, type TurnPhase } from '../../thread/turn-phase';
import { useStableLabel } from '../../thread/use-stable-label';
import type { TranscriptMessage } from '../../view-model/transcript-message';
import { useThreadMessagesSelector } from '../../view-model/message-data';
import { NO_CHILDREN, runningRows, type LiveChildren } from './live-children';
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

type QuietBoundary = { delay: number; key: string | null };

export function useTurnProgress(live: boolean, boundary?: QuietBoundary): TurnPhase {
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
    const phase = turnPhase(inputs, messages, pendingToolIds);
    return encodePhase(boundary && phase === THINKING ? QUIET : phase);
  });
  return useHeldPhase(phase, boundary);
}

function useQuietElapsed(quiet: boolean, delay: number, key: string | null): boolean {
  const [elapsed, setElapsed] = useState<{ delay: number; key: string | null }>();
  useEffect(() => {
    if (!quiet) return;
    const timer = setTimeout(() => setElapsed({ delay, key }), delay);
    return () => {
      clearTimeout(timer);
      setElapsed(undefined);
    };
  }, [quiet, delay, key]);
  return quiet && elapsed?.key === key && elapsed.delay === delay;
}

/**
 * A phase (`encodePhase`) as the indicator shows it: a quiet gap is hidden until its timer expires and reads Thinking
 * after it; a label holds for a second against the next, and hiding or showing again happens at once.
 */
export function useHeldPhase(phase: string, boundary?: QuietBoundary): TurnPhase {
  const quiet = phase === QUIET.kind;
  const elapsed = useQuietElapsed(quiet, boundary?.delay ?? QUIET_MS, boundary?.key ?? null);
  const shown = quiet ? (elapsed ? encodePhase(THINKING) : HIDDEN.kind) : phase;
  const decoded = decode(shown);
  const identity = decoded.kind === 'label' ? decoded.identity : decoded.kind;
  return decode(useStableLabel({ identity, text: shown, instant: HIDDEN.kind }));
}
