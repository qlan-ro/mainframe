'use client';

/** A message that did not go out, above the field of every composer of its thread. */
import { CircleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { writeToClipboard } from '@/lib/editor/copy-reference';
import { mfToast } from '@/lib/toast';
import { visibleMessageText } from '@qlan-ro/mainframe-client-core/transcript/markers/message-markers';
import { drop, REMOVABLE, useRecordsOf } from '../../outbox/outbox';
import type { OutboxRecord } from '../../outbox/record';
import { unsentTitle } from '../../outbox/report-unsent';
import { useShownRecords } from '../../outbox/use-bring-back';
import { useChatExtras } from '../../runtime/chat-extras';
import { focusVisibleComposer } from '../focus-composer';
import { serializeComposition } from '../segments/serialize-composition';

function textOf({ draft, message }: OutboxRecord): string {
  const sent = visibleMessageText(message?.text ?? '');
  if (!draft) return sent;
  const { text, composition } = draft;
  const typed = serializeComposition(composition?.committed ?? [], {
    quote: composition?.liveQuote?.text ?? null,
    text,
  });
  // Comments alone have no typed text.
  return typed || sent || draft.items.map(({ note }) => note).join('\n\n');
}

const lostNote = (names: readonly string[]) =>
  `${names.join(', ')} ${names.length === 1 ? 'was' : 'were'} not uploaded before Mainframe closed. Edit the message to add ${names.length === 1 ? 'it' : 'them'} again.`;

export const UNSAVED = 'This message could not be saved. It is lost when Mainframe closes.';

function Notice({
  entry,
  onRestore,
  onRetry,
  unarchive,
  onDiscard,
}: {
  entry: OutboxRecord;
  onRestore?: () => void;
  onRetry?: () => void;
  unarchive?: boolean;
  onDiscard: () => void;
}) {
  const text = textOf(entry);
  const copy = async () => {
    if (await writeToClipboard(text)) mfToast.success('Copied');
    else mfToast.error('Could not copy the text');
  };
  return (
    <div
      role="alert"
      data-testid="composer-unsent"
      className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-fail/6 py-1.5 pr-1.5 pl-2.5 text-sm ring-1 ring-fail/28 ring-inset"
    >
      <CircleAlert className="size-4 shrink-0 text-fail" aria-hidden />
      <span className="flex min-w-40 flex-1 flex-col">
        {text && (
          <span className="truncate" title={text}>
            {text}
          </span>
        )}
        <span className="font-medium">{unsentTitle(entry)}</span>
        <span data-testid="composer-unsent-reason" className="text-xs wrap-anywhere text-muted-foreground">
          {entry.lost?.length ? lostNote(entry.lost) : entry.reason}
        </span>
        {entry.unsaved && (
          <span data-testid="composer-unsent-unsaved" className="text-xs wrap-anywhere text-muted-foreground">
            {UNSAVED}
          </span>
        )}
      </span>
      <span className="ml-auto flex flex-wrap items-center gap-1">
        {onRetry && (
          <Button type="button" variant="ghost" size="xs" data-testid="composer-unsent-retry" onClick={onRetry}>
            {unarchive ? 'Unarchive and send' : 'Send now'}
          </Button>
        )}
        {onRestore && (
          <Button type="button" variant="ghost" size="xs" data-testid="composer-unsent-restore" onClick={onRestore}>
            Edit
          </Button>
        )}
        {text !== '' && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-testid="composer-unsent-copy"
            onClick={() => void copy()}
          >
            Copy text
          </Button>
        )}
        <Button type="button" variant="ghost" size="xs" data-testid="composer-unsent-discard" onClick={onDiscard}>
          Remove
        </Button>
      </span>
    </div>
  );
}

const LEFT: readonly OutboxRecord['state'][] = ['failed', 'uncertain', 'returned', 'placed'];

/** What was never sent to a chat that takes no messages any more: there is no box to put it in, so only to copy. */
export function LeftMessages({ chatId }: { chatId: string }) {
  const entries = useRecordsOf(chatId).filter(({ state }) => LEFT.includes(state));
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5 pt-2">
      {entries.map((entry) => (
        <Notice key={entry.id} entry={entry} onDiscard={() => drop(entry.id, LEFT)} />
      ))}
    </div>
  );
}

export function UnsentNotices({ onEdit }: { onEdit: (id: string) => void }) {
  const extras = useChatExtras();
  const entries = useShownRecords().filter(
    ({ state, queued }) => !queued && (state === 'failed' || state === 'uncertain'),
  );
  if (entries.length === 0) return null;
  return (
    <div className="mb-2 flex flex-col gap-1.5">
      {entries.map((entry) => {
        const { id, remedy, message, lost } = entry;
        const retry = () => {
          extras?.retryMessage(id, remedy).catch(() => mfToast.error('Could not send the message'));
        };
        return (
          <Notice
            unarchive={remedy === 'unarchive_native_session'}
            onRetry={extras && message && !lost?.length ? retry : undefined}
            key={id}
            entry={entry}
            onRestore={() => onEdit(id)}
            onDiscard={() => {
              drop(id, REMOVABLE);
              focusVisibleComposer();
            }}
          />
        );
      })}
    </div>
  );
}
