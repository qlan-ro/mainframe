'use client';

/** A message that did not go out, above the field of every composer of its thread. */
import { sendErrorMessage } from '@/features/chat/controller/describe-send-error';
import { FadeLabel } from '@/components/ui/fade-label';
import { CircleAlert, Pencil, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { writeToClipboard } from '@/lib/editor/copy-reference';
import { isDraftSessionId } from '@/store/layout-persist';
import { onFirstClick } from '@/lib/first-click';
import { mfToast } from '@/lib/toast';
import { visibleMessageText } from '@qlan-ro/mainframe-client-core/transcript/markers/message-markers';
import { change, drop, REMOVABLE, useRecordsOf } from '../../outbox/outbox';
import type { OutboxRecord } from '../../outbox/record';
import { MISSING_AFTER_MOVE } from '../../outbox/report-unsent';
import { useShownRecords } from '../../outbox/use-bring-back';
import { isOwn } from '../draft-content/draft-content-store';
import { useChatExtras } from '../../runtime/chat-extras';
import { focusVisibleComposer } from '../focus-composer';
import { writtenText } from '../draft-content/compose-message';

export function textOf({ draft, message }: OutboxRecord): string {
  const sent = visibleMessageText(message?.text ?? '');
  if (!draft) return sent;
  const typed = writtenText(draft.text, draft.items.filter(isOwn));
  // Comments alone have no typed text.
  return typed || sent || draft.items.map(({ note }) => note).join('\n\n');
}

const lostNote = (names: readonly string[], box?: boolean) =>
  box
    ? `Add the missing files again or remove their names. ${names.join(', ')}`
    : `${names.join(', ')} ${names.length === 1 ? 'was' : 'were'} not uploaded before Mainframe closed. Edit the message to add ${names.length === 1 ? 'it' : 'them'} again.`;

export const UNSAVED = 'This message could not be saved. It is lost when Mainframe closes.';

interface NoticeProps {
  entry: OutboxRecord;
  namesOnly?: boolean;
  onRestore?: () => void;
  onRetry?: () => void;
  unarchive?: boolean;
  onDiscard: () => void;
}

function actions({ namesOnly, onRestore, onRetry, unarchive, onDiscard }: NoticeProps, text: string) {
  const copy = async () => {
    if (await writeToClipboard(text)) mfToast.success('Copied');
    else mfToast.error('Couldn’t copy the text');
  };
  const remove = namesOnly ? 'Remove names' : 'Remove';
  return (
    <span className="ml-auto flex flex-wrap items-center gap-1">
      {onRetry && (
        <Button type="button" variant="link" size="xs" data-testid="composer-unsent-retry" onClick={onRetry}>
          {unarchive ? 'Unarchive and send' : 'Send now'}
        </Button>
      )}
      {onRestore && (
        <Hint label="Edit">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Edit"
            data-testid="composer-unsent-restore"
            onClick={onRestore}
          >
            <Pencil />
          </Button>
        </Hint>
      )}
      {!onRestore && text !== '' && (
        <Button type="button" variant="ghost" size="xs" data-testid="composer-unsent-copy" onClick={() => void copy()}>
          Copy text
        </Button>
      )}
      <Hint label={remove}>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={remove}
          data-testid="composer-unsent-discard"
          onClick={onFirstClick(onDiscard)}
        >
          <X />
        </Button>
      </Hint>
    </span>
  );
}

function explanation({ lost, reason }: OutboxRecord, namesOnly?: boolean) {
  if (!lost?.length) return reason;
  if (!namesOnly && reason === MISSING_AFTER_MOVE) return [reason, ...lost].join(' ');
  return lostNote(lost, namesOnly);
}

const standing = ({ state }: OutboxRecord, namesOnly?: boolean) =>
  namesOnly ? 'Missing files' : state === 'uncertain' ? 'May not have been sent' : 'Not sent';

/** A reason follows "Not sent:", so its first word is no longer the start of a sentence. */
const continued = (reason: string) =>
  reason.replace(/^(The|This|Its|Your|Could|Couldn’t)\b/, (word) => word.toLowerCase());

function Notice(props: NoticeProps) {
  const { entry, namesOnly } = props;
  const text = namesOnly ? '' : textOf(entry);
  const why = explanation(entry, namesOnly);
  return (
    <div
      role="alert"
      data-testid="composer-unsent"
      className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-fail/6 py-1.5 pr-1.5 pl-2.5 text-sm ring-1 ring-fail/28 ring-inset"
    >
      <CircleAlert className="size-4 shrink-0 text-fail" aria-hidden />
      <span className="flex min-w-40 flex-1 flex-col">
        {text && <FadeLabel>{text}</FadeLabel>}
        <span className="text-xs wrap-anywhere text-fail">
          {standing(entry, namesOnly)}
          {why && ': '}
          <span data-testid="composer-unsent-reason">{why && continued(why)}</span>
        </span>
        {entry.unsaved && (
          <span data-testid="composer-unsent-unsaved" className="text-xs wrap-anywhere text-muted-foreground">
            {UNSAVED}
          </span>
        )}
      </span>
      {actions(props, text)}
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
  const entries = useShownRecords().filter(({ state, queued, lost, aside }) =>
    state === 'placed' ? !!lost?.length && !aside : !queued && (state === 'failed' || state === 'uncertain'),
  );
  if (entries.length === 0) return null;
  return (
    <div className="mb-2 flex flex-col gap-1.5">
      {entries.map((entry) => {
        const { id, remedy, message, lost } = entry;
        if (entry.state === 'placed')
          return (
            <Notice
              namesOnly
              key={id}
              entry={entry}
              onDiscard={() => change(id, ['placed'], () => ({ lost: undefined, changed: true }))}
            />
          );
        const retry = () => {
          extras
            ?.retryMessage(id, remedy)
            .catch((error: unknown) =>
              mfToast.error('Couldn’t send the message', { description: sendErrorMessage(error) }),
            );
        };
        return (
          <Notice
            unarchive={remedy === 'unarchive_native_session'}
            onRetry={extras && message && !lost?.length && !isDraftSessionId(entry.chat) ? retry : undefined}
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
