/**
 * Which turns are open. A turn folds by itself once its model stopped (the agents
 * and commands it started may still run) and nothing holds it open: a selection or focus inside it,
 * a row the viewer opened, or (on the plain list) a reader who is reading above
 * the tail: a turn that folds under them takes away what they read and moves
 * them (#521), so it folds when they come back to the tail. The turn the chat
 * ends on also stays open when its last failure was never made good
 * (`useFailedEnd`). The viewer's own choice wins over all of that.
 */
import { useTraceTurnState } from './use-trace-turn-state';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import { useUiPrefs } from '@/store/ui-prefs';
import { useAwayFromTail } from '../../runtime/use-away-from-tail';
import { useTranscriptScroll } from '../../thread/transcript-scroll-context';
import type { Turn, TurnModel } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { disclosureStore } from './disclosure-store';
import { turnState, turnUnclear, type LiveChildren } from './live-children';
import { turnDisclosureStore } from './turn-disclosure-store';
import { lastFailure } from './use-failed-open';

/** Turns the viewer is inside of: a row they opened, a selection, or focus. */
function heldTurns(root: HTMLDivElement | null, turns: ReadonlyMap<string, Turn>): ReadonlySet<string> {
  const held = new Set([...turns].filter(([, turn]) => disclosureStore.isOpen(turn.workKeys)).map(([key]) => key));
  if (!root) return held;
  const selection = root.ownerDocument.getSelection();
  const ranges =
    selection && !selection.isCollapsed
      ? Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index))
      : [];
  const active = root.ownerDocument.activeElement;
  const focusedInside = root.contains(active);
  const selectedInside = ranges.filter((range) => range.intersectsNode(root));
  if (!focusedInside && selectedInside.length === 0) return held;
  for (const element of root.querySelectorAll<HTMLElement>('[data-work-turn]'))
    if ((focusedInside && element.contains(active)) || selectedInside.some((range) => range.intersectsNode(element)))
      held.add(element.dataset.workTurn!);
  return held;
}

/** Re-renders on what `heldTurns` reads. */
function useHoldRevision(root: RefObject<HTMLDivElement | null>, turns: ReadonlyMap<string, Turn>): string {
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);
  const expanded = useSyncExternalStore(
    disclosureStore.subscribe,
    () => JSON.stringify([...turns].filter(([, turn]) => disclosureStore.isOpen(turn.workKeys)).map(([key]) => key)),
    () => '[]',
  );
  useEffect(() => {
    const doc = root.current?.ownerDocument;
    if (!doc) return;
    const events = ['selectionchange', 'focusin', 'focusout'];
    events.forEach((event) => doc.addEventListener(event, refresh));
    return () => events.forEach((event) => doc.removeEventListener(event, refresh));
  }, [root]);
  return `${revision}:${expanded}`;
}

const noSubscription = () => () => undefined;

/** The plain list's reader is above the tail. Always false on the virtualized list, which has no such owner. */
function useReaderAway(): boolean {
  const pinned = useTranscriptScroll()?.pinned;
  return useSyncExternalStore(pinned?.subscribe ?? noSubscription, () => (pinned ? !pinned.get() : false));
}

/**
 * The turn the chat ends on, when its last failure was never made good. Plain list only. A window around a jump
 * target ends on some older turn, which is not the chat's last.
 */
function useFailedEnd({ turns }: TurnModel, live: LiveChildren): string | undefined {
  const owned = useTranscriptScroll()?.owned === true;
  const away = useAwayFromTail();
  if (!owned || away) return undefined;
  const last = [...turns.values()].pop();
  return last && lastFailure(last, live) !== undefined ? last.key : undefined;
}

/** A turn folds once its model stopped, whatever it started still runs; not while it waits on the viewer. */
function canFold(turn: Turn, live: LiveChildren, running: boolean): boolean {
  if (running) return false;
  const state = turnState(turn);
  return state !== 'needs-you' && (state !== 'neutral' || !turnUnclear(turn, live));
}

/** A turn that arrives already over (on open, in an older page, in a jump window) folds before it is first drawn. */
function foldsAtOnce(key: string, turn: Turn, live: LiveChildren, keepOpen: boolean, running: boolean): boolean {
  return (
    !keepOpen &&
    turnDisclosureStore.get(key) === undefined &&
    canFold(turn, live, running) &&
    !disclosureStore.isOpen(turn.workKeys)
  );
}

/**
 * Turns this hook has not seen before that fold at once. Folded in the render that first draws them, not by the
 * layout effect after it: an older page of ten finished turns otherwise commits every step of every turn and then
 * folds it again, in one long frame (#517).
 */
function freshFolds(
  { turns, runningKey }: TurnModel,
  known: ReadonlyMap<string, boolean>,
  folded: ReadonlySet<string>,
  live: LiveChildren,
  keepOpen: boolean,
  failedEnd: string | undefined,
): ReadonlySet<string> {
  const fresh = new Set<string>();
  for (const [key, turn] of turns)
    if (
      key !== failedEnd &&
      !known.has(key) &&
      !folded.has(key) &&
      foldsAtOnce(key, turn, live, keepOpen, key === runningKey)
    )
      fresh.add(key);
  return fresh;
}

function useTurnDisclosure(folded: ReadonlySet<string>, fresh: ReadonlySet<string>) {
  const anchors = useRef(new Map<string, (automatic?: boolean) => void>());
  const register = useCallback((key: string, before: (automatic?: boolean) => void) => {
    anchors.current.set(key, before);
    return () => {
      anchors.current.delete(key);
    };
  }, []);

  const open = (key: string) => {
    const choice = turnDisclosureStore.get(key);
    return choice ? choice === 'open' : !folded.has(key) && !fresh.has(key);
  };
  const set = (key: string, choice: 'open' | 'closed') => {
    anchors.current.get(key)?.();
    turnDisclosureStore.set(key, choice);
  };
  return {
    anchors,
    open,
    toggle: (key: string) => set(key, open(key) ? 'closed' : 'open'),
    reveal: (key: string) => {
      if (!open(key)) set(key, 'open');
    },
    register,
  };
}

export function useTurnState(model: TurnModel, live: LiveChildren, root: RefObject<HTMLDivElement | null>) {
  'use no memo'; // `open` reads the mutable disclosure store and the known turns; `revision` only marks a change
  const revision = useSyncExternalStore(turnDisclosureStore.subscribe, turnDisclosureStore.snapshot, () => 0);
  const keepOpen = useUiPrefs((state) => state.finishedWork === 'open');
  const holds = useHoldRevision(root, model.turns);
  const readerAway = useReaderAway();
  const failedEnd = useFailedEnd(model, live);
  const showRunningSteps = useUiPrefs((state) => state.showRunningSteps);
  const expandRunningSteps = useTranscriptScroll()?.owned === true && showRunningSteps;
  const [{ known, folded }, setCommitted] = useState(() => ({
    known: new Map<string, boolean>(),
    folded: new Set<string>(),
  }));
  // `revision` and `holds` mark changes of the disclosure stores that `freshFolds` reads.
  const fresh = useMemo(
    () => freshFolds(model, known, folded, live, keepOpen, failedEnd),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, known, folded, live, keepOpen, failedEnd, revision, holds],
  );
  const { anchors, ...actions } = useTurnDisclosure(folded, fresh);
  useTraceTurnState(model, actions.open);
  useLayoutEffect(() => {
    const nextKnown = new Map<string, boolean>();
    const held = heldTurns(root.current, model.turns);
    const next = new Set([...folded, ...fresh]);
    for (const [key, turn] of model.turns) {
      const shut = next.has(key);
      const running = key === model.runningKey;
      const stays = readerAway || key === failedEnd;
      const fold = !keepOpen && canFold(turn, live, running) && (shut || (!held.has(key) && !stays));
      const automatic = turnDisclosureStore.get(key) === undefined;
      const deferred = !keepOpen && automatic && !shut && !fold && stays && known.get(key) === true;
      nextKnown.set(key, expandRunningSteps && (running || deferred));
      if (!automatic || fold === shut) continue;
      anchors.current.get(key)?.(true);
      if (fold) next.add(key);
      else next.delete(key);
    }
    const expansionChanged =
      nextKnown.size !== known.size || [...nextKnown].some(([key, value]) => known.get(key) !== value);
    const foldChanged = next.size !== folded.size || [...next].some((key) => !folded.has(key));
    if (expansionChanged || foldChanged) setCommitted({ known: nextKnown, folded: next });
  }, [
    model,
    live,
    revision,
    holds,
    folded,
    fresh,
    known,
    keepOpen,
    root,
    readerAway,
    failedEnd,
    expandRunningSteps,
    anchors,
  ]);

  return {
    ...actions,
    expandSteps: (key: string) =>
      expandRunningSteps &&
      (key === model.runningKey ||
        (known.get(key) === true && !keepOpen && turnDisclosureStore.get(key) === undefined && actions.open(key))),
  };
}
