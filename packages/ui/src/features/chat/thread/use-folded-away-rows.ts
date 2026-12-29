import { useThreadMessagesSelector } from '../view-model/message-data';
import { useMemo } from 'react';
import { useTurnSelector, type TurnContextValue } from '../messages/turn/turn-context';
import { useAnswersOnly } from '../messages/bot/bot-look';
import { useAnsweredRequests } from '../messages/bot/answered-requests';
import { isResult, startsSession } from '../messages/bot/bot-turns';
import { foldsAway, leftOut } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/folded-away';

/** Ids of the messages whose folded turn draws nothing for them, joined by `\0` (a string, so the selector compares by value). */
function foldedAwayIds({ model, open }: TurnContextValue): string {
  let ids = '';
  for (const slice of model.slices.values())
    if (foldsAway(slice) && !open(slice.turnKey)) ids += `${slice.messageId}\0`;
  return ids;
}

/** A bot's chat shows only answers, so a turn's steps are left out whether it is folded or not. */
function withoutSteps({ model }: TurnContextValue): string {
  const { byMessage, texts } = useAnsweredRequests.getState();
  let ids = '';
  for (const slice of model.slices.values()) {
    if (slice.turnKey === model.runningKey || !foldsAway(slice) || byMessage[slice.messageId]) continue;
    if (!slice.work.some((unit) => texts.has(unit.key) || isResult(unit) || startsSession(unit)))
      ids += `${slice.messageId}\0`;
  }
  return ids;
}

const toSet = (ids: string): ReadonlySet<string> => new Set(ids ? ids.split('\0').slice(0, -1) : []);

/**
 * The messages the plain list leaves out: a folded turn draws nothing for them (`view-model/turn/folded-away.ts`).
 * Opening the turn brings them back as rows; a jump to one opens its turn first (`TurnTranscript` `useJumps`).
 */
export function useFoldedAwayRows(): ReadonlySet<string> {
  const candidates = useTurnSelector(useAnswersOnly() ? withoutSteps : foldedAwayIds, '');
  const candidateSet = useMemo(() => toSet(candidates), [candidates]);
  const ids = useThreadMessagesSelector((messages) => leftOut(messages, candidateSet));
  return useMemo(() => toSet(ids), [ids]);
}
