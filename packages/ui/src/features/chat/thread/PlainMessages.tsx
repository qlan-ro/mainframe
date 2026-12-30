import { MessageScroller } from '@shadcn/react/message-scroller';
import { memo, useEffect, useMemo, type ComponentProps } from 'react';
import { ThreadPrimitive } from '@assistant-ui/react';
import { useThreadMessagesSelector } from '../view-model/message-data';
import { isPlaceholder } from '@qlan-ro/mainframe-client-core/transcript/view-model/placeholder';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { TurnProgress } from '../messages/turn/TurnProgress';
import { DisclosureStateProvider } from '@/components/ui/disclosure-state';
import { markFirstTranscriptShown } from '@/lib/after-first-paint';
import { useBootRestoring } from '@/features/sessions/runtime/boot-restore';
import { ShadcnTranscriptContent } from './ShadcnTranscriptContent';
import { TerminalDivider } from './TerminalDivider';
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
  assistant: boolean;
  /** assistant-ui's stand-in for a reply that has not begun: its id changes whenever the message before it does. */
  standIn: boolean;
}

/**
 * The stand-in's key, so its row stays while its id changes (a sent message being confirmed changes it): the row
 * draws that the turn is being worked on, and must not be taken out and built again under the reader.
 */
const STAND_IN_KEY = 'reply-stand-in';
const PROGRESS_KEY = 'turn-progress';
function rowMark(message: TranscriptMessage): string {
  if (isPlaceholder(message)) return 'p';
  if (message.role === 'assistant') return 'a';
  return message.role === 'user' ? 'u' : 'x';
}

/** One message. Its index comes from the list, once, not from a search per row. */
const MessageRow = memo(function MessageRow({ index, components }: { index: number; components: MessageComponents }) {
  return (
    <>
      <TimeMarker index={index} />
      <ThreadPrimitive.MessageByIndex index={index} components={components} />
      <TerminalDivider index={index} />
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
            user: row[0] === 'u',
            standIn: row[0] === 'p',
            assistant: row[0] === 'p' || row[0] === 'a',
          }))
        : [],
    [serialized],
  );
}

function messageItems(rows: Row[], keys: ReadonlyMap<string, string>, shadcn: boolean, components: MessageComponents) {
  const children = rows.map(({ id, index, standIn, user }) => {
    const key = keys.get(id) ?? id;
    const messageKey = user ? key : id;
    const message = <MessageRow key={standIn ? STAND_IN_KEY : messageKey} index={index} components={components} />;
    return shadcn ? (
      // A prompt anchor inserts a spacer and pulls even a detached reader to the prompt.
      <MessageScroller.Item key={key} messageId={id}>
        {message}
      </MessageScroller.Item>
    ) : (
      message
    );
  });
  if (shadcn) {
    if (rows.length)
      children.push(
        <MessageScroller.Item key={PROGRESS_KEY}>
          <TurnProgress />
        </MessageScroller.Item>,
      );
  } else {
    let tail = rows.length;
    while (tail > 0 && rows[tail - 1]!.standIn) tail--;
    children.splice(tail, 0, <TurnProgress key={PROGRESS_KEY} />);
  }
  return children;
}

/**
 * The transcript's messages as plain rows: every loaded row is in the DOM, the scroll owner
 * (`use-scroll-owner.ts`) holds the position and the browser anchors what changes above the reader.
 * The newest rows mount first and the rest follows in slices (`use-tail-first-rows.ts`). A folded
 * turn's messages that draw nothing get no row (`use-folded-away-rows.ts`).
 *
 * The running turn's progress indicator (`TurnProgress`) is one keyed element among the rows, after the newest displayed
 * message: a message appended under it goes in before it, so the indicator is never taken out and built again (a row
 * rebuilt under the newest message came back short of the bottom by its height for a frame or two). The composer's
 * strip lists the tasks.
 */
export function PlainMessages({
  components,
  hiddenPrefix = 0,
}: {
  components: MessageComponents;
  hiddenPrefix?: number;
}) {
  const loaded = useRows();
  const scroll = useTranscriptScroll();
  const shadcn = scroll?.shadcn === true;
  const keys = useRowKeys(loaded, shadcn);
  const foldedAway = useFoldedAwayRows();
  const all = useMemo(() => {
    const visible = hiddenPrefix ? loaded.slice(hiddenPrefix) : loaded;
    return foldedAway.size ? visible.filter((row) => !foldedAway.has(row.id)) : visible;
  }, [loaded, foldedAway, hiddenPrefix]);
  const orderOf = useMemo(() => {
    const order = new Map(loaded.map((row) => [row.id, row.index]));
    return (id: string) => order.get(id);
  }, [loaded]);
  const rows = useTailFirstRows(all, scroll, orderOf);
  const userCount = loaded.filter((row) => row.user).length;
  const Content = shadcn ? ShadcnTranscriptContent : 'div';
  const shown = rows.length > 0;
  const restoring = useBootRestoring();
  useEffect(() => {
    if (shown && !restoring) markFirstTranscriptShown();
  }, [shown, restoring]);
  return (
    <DisclosureStateProvider>
      <Content
        data-testid="chat-message-list"
        className={shadcn ? 'pb-(--mf-edge-fade-size)' : undefined}
        data-loaded-count={loaded.length}
        data-loaded-user-count={userCount}
        data-virtualized={false}
        data-rows-pending={rows.length < all.length ? '' : undefined}
        // Defensive, unreachable today: a folded turn still draws its prompt and its work row. Should a list ever draw
        // no row for any loaded message, it reads as an empty chat (the boot cover's `listState`), not as rows still
        // to come.
        data-rows-empty={all.length === 0 ? '' : undefined}
      >
        {messageItems(rows, keys, shadcn, components)}
      </Content>
    </DisclosureStateProvider>
  );
}
