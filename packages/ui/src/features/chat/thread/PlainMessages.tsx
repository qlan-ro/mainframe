import { memo, useEffect, useMemo, useState, type ComponentProps } from 'react';
import { ThreadPrimitive } from '@assistant-ui/react';
import { useThreadMessagesSelector } from '../view-model/message-data';
import { isPlaceholder } from '../view-model/placeholder';
import type { TranscriptMessage } from '../view-model/transcript-message';
import { messageMeta } from '../view-model/transcript-message';
import { useTurnSelector } from '../messages/turn/turn-context';
import { TurnProgress } from '../messages/turn/TurnProgress';
import { DisclosureStateProvider } from '@/components/ui/disclosure-state';
import { markFirstTranscriptShown } from '@/lib/after-first-paint';
import { ProgressClockContext } from './progress-clock';
import { TimeMarker } from './TimeMarker';
import { useTranscriptScroll } from './transcript-scroll-context';
import { useFoldedAwayRows } from './use-folded-away-rows';
import { useRowKeys } from './use-row-keys';
import { useTailFirstRows } from './use-tail-first-rows';

type MessageComponents = ComponentProps<typeof ThreadPrimitive.MessageByIndex>['components'];

interface Row {
  id: string;
  index: number;
  user: boolean;
  /** assistant-ui's stand-in for a reply that has not begun: its id changes whenever the message before it does. */
  standIn: boolean;
  /** A prompt queued behind the running turn, not sent yet. */
  queued: boolean;
}

/**
 * The stand-in's key, so its row stays while its id changes (a sent message being confirmed changes it): the row
 * draws that the turn is being worked on, and must not be taken out and built again under the reader.
 */
const STAND_IN_KEY = 'reply-stand-in';
const PROGRESS_KEY = 'turn-progress';
function rowMark(message: TranscriptMessage): string {
  if (isPlaceholder(message)) return 'p';
  if (message.role !== 'user') return 'x';
  return messageMeta(message)?.queued === true ? 'q' : 'u';
}

/** One message. Its index comes from the list, once, not from a search per row. */
const MessageRow = memo(function MessageRow({ index, components }: { index: number; components: MessageComponents }) {
  return (
    <>
      <TimeMarker index={index} />
      <ThreadPrimitive.MessageByIndex index={index} components={components} />
    </>
  );
});

/** Ids and roles, re-read only when the rows themselves change. */
function useRows(): Row[] {
  const serialized = useThreadMessagesSelector((messages) =>
    messages.map((message) => `${rowMark(message)}${message.id}`).join('\0'),
  );
  return useMemo(
    () =>
      serialized
        ? serialized.split('\0').map((row, index) => ({
            id: row.slice(1),
            index,
            user: row[0] === 'u' || row[0] === 'q',
            standIn: row[0] === 'p',
            queued: row[0] === 'q',
          }))
        : [],
    [serialized],
  );
}

/**
 * Where the running turn's progress indicator goes among `rows`: after the newest sent message (`statusAnchorId`'s
 * rule: queued prompts and the stand-in come after it), or after the last row before it that is drawn.
 */
function progressAt(rows: readonly Row[], loaded: readonly Row[]): number {
  let anchor = loaded.length - 1;
  while (anchor >= 0 && (loaded[anchor]!.queued || loaded[anchor]!.standIn)) anchor--;
  let at = rows.length - 1;
  while (at >= 0 && rows[at]!.index > anchor) at--;
  return at;
}

function useProgressClock(rows: readonly Row[], progressIndex: number) {
  const messageId = useTurnSelector(({ model }) => {
    if (model.runningKey === undefined) return undefined;
    for (let index = progressIndex; index >= 0; index--) {
      const slice = model.slices.get(rows[index]!.id);
      if (slice?.turnKey === model.runningKey && slice.footer) return slice.messageId;
    }
  }, undefined);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const clock = useMemo(() => (messageId && target ? { messageId, target } : null), [messageId, target]);
  return { clock, clockRef: messageId ? setTarget : undefined };
}

/**
 * The transcript's messages as plain rows: every loaded row is in the DOM, the scroll owner
 * (`use-scroll-owner.ts`) holds the position and the browser anchors what changes above the reader.
 * The newest rows mount first and the rest follows in slices (`use-tail-first-rows.ts`). A folded
 * turn's messages that draw nothing get no row (`use-folded-away-rows.ts`).
 *
 * The running turn's progress indicator (`TurnProgress`) is one keyed element among the rows, after the newest sent
 * message: a message appended under it goes in before it, so the indicator is never taken out and built again (a row
 * rebuilt under the newest message came back short of the bottom by its height for a frame or two). The composer's
 * strip lists the tasks.
 */
export function PlainMessages({ components }: { components: MessageComponents }) {
  const loaded = useRows();
  // A sent message keeps the row of the pending bubble it replaces.
  const keys = useRowKeys(loaded);
  const foldedAway = useFoldedAwayRows();
  const all = useMemo(
    () => (foldedAway.size ? loaded.filter((row) => !foldedAway.has(row.id)) : loaded),
    [loaded, foldedAway],
  );
  const orderOf = useMemo(() => {
    const order = new Map(loaded.map((row) => [row.id, row.index]));
    return (id: string) => order.get(id);
  }, [loaded]);
  const scroll = useTranscriptScroll();
  const rows = useTailFirstRows(all, scroll, orderOf);
  const userCount = loaded.filter((row) => row.user).length;
  // One flat list of keyed siblings, so the indicator keeps its element while rows are added around it.
  const children = rows.map(({ id, index, standIn }) => (
    <MessageRow key={standIn ? STAND_IN_KEY : (keys.get(id) ?? id)} index={index} components={components} />
  ));
  const progressIndex = progressAt(rows, loaded);
  const { clock, clockRef } = useProgressClock(rows, progressIndex);
  children.splice(progressIndex + 1, 0, <TurnProgress key={PROGRESS_KEY} clockRef={clockRef} />);
  const shown = rows.length > 0;
  useEffect(() => {
    if (shown) markFirstTranscriptShown();
  }, [shown]);
  return (
    <DisclosureStateProvider>
      <div
        data-testid="chat-message-list"
        data-loaded-count={loaded.length}
        data-loaded-user-count={userCount}
        data-virtualized={false}
        data-rows-pending={rows.length < all.length ? '' : undefined}
        // Defensive, unreachable today: a folded turn still draws its prompt and its work row. Should a list ever draw
        // no row for any loaded message, it reads as an empty chat (the boot cover's `listState`), not as rows still
        // to come.
        data-rows-empty={all.length === 0 ? '' : undefined}
      >
        <ProgressClockContext.Provider value={clock}>{children}</ProgressClockContext.Provider>
      </div>
    </DisclosureStateProvider>
  );
}
