/**
 * Progressive reveal of streamed text. The daemon delivers text in bursts; showing each burst whole makes the
 * transcript jump, so a live text is revealed at a pace that follows how far behind the display is: slowly
 * when it is nearly caught up, faster as a backlog grows, never below a floor, so a burst finishes in well
 * under a second.
 *
 * Completed text is never animated: a text that is complete when first shown appears whole, and text that
 * arrives complete (replayed history) does not type itself out.
 */

export interface RevealState {
  /** The full text the reveal is heading to. */
  text: string;
  /** How many UTF-16 units of it are shown. */
  shown: number;
}

/** Characters per second the reveal never drops below while text is waiting. */
export const MIN_CHARS_PER_SECOND = 90;
/** How fast a backlog drains: the fraction of it left shrinks by e every 1/this seconds. */
export const CATCH_UP_PER_SECOND = 5;

/** Never stop between the halves of a surrogate pair. */
function whole(text: string, index: number): number {
  const before = text.charCodeAt(index - 1);
  const after = text.charCodeAt(index);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff ? index + 1 : index;
}

export function initialReveal(text: string, running: boolean): RevealState {
  return { text, shown: running ? 0 : text.length };
}

/**
 * The state after new text and status. Text that extends what is heading to the display keeps its place,
 * so a stream that completes mid-reveal finishes revealing instead of jumping. Text that is not an
 * extension replaces it: a live replacement starts over, a completed one shows whole.
 */
export function reconcileReveal(state: RevealState, text: string, running: boolean): RevealState {
  if (text === state.text) return state;
  if (text.startsWith(state.text)) return { text, shown: state.shown };
  return initialReveal(text, running);
}

/** The state `elapsedMs` later. */
export function advanceReveal(state: RevealState, elapsedMs: number): RevealState {
  const backlog = state.text.length - state.shown;
  if (backlog <= 0 || elapsedMs <= 0) return state;
  const seconds = elapsedMs / 1000;
  const proportional = backlog * (1 - Math.exp(-CATCH_UP_PER_SECOND * seconds));
  const step = Math.max(1, Math.floor(Math.max(MIN_CHARS_PER_SECOND * seconds, proportional)));
  const target = whole(state.text, Math.min(state.text.length, state.shown + step));
  return { text: state.text, shown: target };
}

export function shownText(state: RevealState): string {
  return state.shown >= state.text.length ? state.text : state.text.slice(0, state.shown);
}

export function isRevealing(state: RevealState): boolean {
  return state.shown < state.text.length;
}
