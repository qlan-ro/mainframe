import { memo, useEffect, useMemo, type ComponentProps } from 'react';
import { ThreadPrimitive } from '@assistant-ui/react';
import { useThreadMessagesSelector } from '../view-model/message-data';
import { DisclosureStateProvider } from '@/components/ui/disclosure-state';
import { markFirstTranscriptShown } from '@/lib/after-first-paint';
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
    messages.map((message) => `${message.role === 'user' ? 'u' : 'x'}${message.id}`).join('\0'),
  );
  return useMemo(
    () =>
      serialized ? serialized.split('\0').map((row, index) => ({ id: row.slice(1), index, user: row[0] === 'u' })) : [],
    [serialized],
  );
}

/**
 * The transcript's messages as plain rows: every loaded row is in the DOM, the scroll owner
 * (`use-scroll-owner.ts`) holds the position and the browser anchors what changes above the reader.
 * The newest rows mount first and the rest follows in slices (`use-tail-first-rows.ts`). A folded
 * turn's messages that draw nothing get no row (`use-folded-away-rows.ts`).
 *
 * No turn status row here (the legacy list keeps its own): a row under the newest message is removed and
 * built again on every appended message, and each time the position came back short of the bottom by its
 * height for a frame or two. The turn's own work row says it is working; the composer's strip lists the tasks.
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
        {rows.map(({ id, index }) => (
          <MessageRow key={keys.get(id) ?? id} index={index} components={components} />
        ))}
      </div>
    </DisclosureStateProvider>
  );
}
