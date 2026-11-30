/**
 * Sub-agent facts (`messageMeta.subagentFacts`) that reach a call already in
 * the transcript are held back from its card. The daemon stamps them live
 * when an agent settles (#467), and a card that showed them would turn into
 * the saved view: its streamed steps would be swapped for a history fetch,
 * and its title and receipt would change under the reader. A call the
 * transcript first meets in a replay or a history page carries its facts in
 * that first frame, so a reopened chat still shows them. Held facts last as
 * long as the item does, until a reload replays the chat from scratch.
 */
import type { AccumulatedToolCallItem } from './accumulated-item';

const MAINFRAME_NS = '_mainframe.dev';

function factsOf(meta: Record<string, unknown> | undefined): unknown {
  const ns = meta?.[MAINFRAME_NS] as { messageMeta?: { subagentFacts?: unknown } } | undefined;
  return ns?.messageMeta?.subagentFacts;
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** What `next`, the patched `prior`, holds back: the facts `prior` showed, once a patch changed them. */
export function heldSubagentFacts(
  prior: AccumulatedToolCallItem | undefined,
  next: Record<string, unknown> | undefined,
): AccumulatedToolCallItem['heldSubagentFacts'] {
  if (!prior || prior.heldSubagentFacts) return prior?.heldSubagentFacts;
  const shown = factsOf(prior.meta);
  return same(shown, factsOf(next)) ? undefined : { value: shown };
}

/** The facts a call's card shows: those it held back, else its own. */
export function shownSubagentFacts(
  item: AccumulatedToolCallItem,
  facts: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  return item.heldSubagentFacts ? (item.heldSubagentFacts.value as Record<string, unknown> | undefined) : facts;
}
