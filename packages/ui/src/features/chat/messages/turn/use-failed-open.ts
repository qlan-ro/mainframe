import { createContext, useContext, useLayoutEffect, useSyncExternalStore } from 'react';
import type { Turn, TurnModel, TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { disclosureStore } from './disclosure-store';
import { workState, type LiveChildren } from './live-children';
import { useTranscriptScope } from './transcript-scope';
import { useTurnSelector } from './turn-context';

export const NestedFailedOpen = createContext<{ model: TurnModel; children: LiveChildren } | null>(null);

/**
 * The turn's last step that failed when nothing after it made it good: the step that opens on its error.
 * Any later success makes a step good, except failed tests: those have to pass.
 */
export function lastFailure(turn: Turn, children: LiveChildren): string | undefined {
  const state = workState(turn, children);
  if (children.unplacedAgents || state === 'going' || state === 'needs-you') return undefined;
  if (
    turn.children.some(({ toolCallId }) => {
      const outcome = children.outcomes.get(toolCallId);
      return outcome === 'checking' || outcome === 'running';
    })
  )
    return undefined;
  let recovered = false;
  for (const { id, succeeded, failed, stands } of turn.settledSteps) {
    if (stands) return id;
    if (recovered) continue;
    const outcome = children.outcomes.get(id);
    if (outcome === 'failed' || children.failed.has(id) || failed) return id;
    if (outcome === 'completed' || (outcome === undefined && succeeded)) recovered = true;
  }
  return undefined;
}

/** The turn (or the agent's steps) whose last failure `holds`, when nothing later made it good. */
function useFailureTurn(
  turnKey: string | undefined,
  messageId: string,
  holds: (toolCallId: string) => boolean,
): Turn | undefined {
  const nested = useContext(NestedFailedOpen);
  const outer = useTurnSelector((value) => {
    const turn = !nested && turnKey ? value.model.turns.get(turnKey) : undefined;
    const last = turn && lastFailure(turn, value.children);
    return turn && last !== undefined && holds(last) ? turn : undefined;
  }, undefined);
  const innerKey = nested?.model.slices.get(messageId)?.turnKey;
  const inner = innerKey ? nested?.model.turns.get(innerKey) : undefined;
  const last = nested && inner ? lastFailure(inner, nested.children) : undefined;
  return nested && inner && last !== undefined && holds(last) ? inner : outer;
}

export function useFailedOpen(
  turnKey: string | undefined,
  toolCallId: string,
  rowKey: string,
  messageId: string,
): boolean {
  const { rootThreadId, chatId } = useTranscriptScope();
  const candidate = useFailureTurn(turnKey, messageId, (last) => last === toolCallId);
  const opened = useSyncExternalStore(disclosureStore.subscribe, () =>
    candidate ? disclosureStore.automaticDefault(rowKey, candidate.workKeys) : disclosureStore.autoOpened(rowKey),
  );
  useLayoutEffect(() => {
    if (candidate) disclosureStore.rememberAutomatic(rowKey, candidate.workKeys, { rootThreadId, chatId });
  }, [candidate, rowKey, rootThreadId, chatId]);
  return opened;
}

/**
 * A run's own automatic open: it holds the failure its turn (or an agent's steps) ended on, or a row that opened
 * by itself before the run took it in. The failed row inside opens too (`useFailedOpen`), so its output is seen.
 */
export function useRunFailedOpen(turnKey: string | undefined, units: readonly TurnUnit[], rowKey: string): boolean {
  const { rootThreadId, chatId } = useTranscriptScope();
  const ids = units.flatMap(({ part }) => (part.type === 'tool-call' ? [part.toolCallId] : []));
  const candidate = useFailureTurn(turnKey, units[0]?.messageId ?? '', (last) => ids.includes(last));
  const opened = useSyncExternalStore(
    disclosureStore.subscribe,
    () =>
      (candidate ? disclosureStore.automaticDefault(rowKey, candidate.workKeys) : disclosureStore.autoOpened(rowKey)) ||
      units.some((unit) => disclosureStore.autoOpened(unit.key)),
  );
  useLayoutEffect(() => {
    if (candidate) disclosureStore.rememberAutomatic(rowKey, candidate.workKeys, { rootThreadId, chatId });
  }, [candidate, rowKey, rootThreadId, chatId]);
  return opened;
}
