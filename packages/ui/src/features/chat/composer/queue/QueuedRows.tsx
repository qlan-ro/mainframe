'use client';

import { FadeLabel } from '@/components/ui/fade-label';
import { Spinner } from '@/components/ui/spinner';
import type { ReactNode } from 'react';
import { CircleAlert, XIcon } from 'lucide-react';
import { PencilIcon } from '@/components/ui/glyphs';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { firstClickOnly } from '@/lib/first-click';
import { cn } from '@/lib/utils';
import { confirmQueuedMessage } from '@/lib/api/chats';
import { useChatExtras } from '../../runtime/chat-extras';
import { queueAction, report } from './queue-action';
import { drop, REMOVABLE } from '../../outbox/outbox';
import { KeepBox } from '../../outbox/KeepBox';
import { useBringBack, useShownRecords } from '../../outbox/use-bring-back';
import { SetAsideRow } from '../unsent/SetAside';
import { UNSAVED, UnsentNotices } from '../unsent/UnsentNotices';
import { queuePause } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-stop';
import { visibleMessageText } from '@qlan-ro/mainframe-client-core/transcript/markers/message-markers';
import { ComposerHint } from '../composer-card-context';
import { focusVisibleComposer } from '../focus-composer';

interface QueueRow {
  messageId: string;
  content: string;
  attachments: number;
  failure?: string;
  /** A neutral second line that explains the row's action. */
  detail?: string;
  action?: { label: string; testId: string; onClick: () => void; icon?: ReactNode };
  onMarkSent?: () => void;
  note?: string;
  leaving?: boolean;
  sending?: boolean;
  onEdit?: () => void;
  onRemove?: () => void;
}

const DELIVERY_FAILURE: Record<string, string> = {
  'context-lost': 'Not sent: the worker restarted and lost its private instructions. Edit it to send it again.',
  rejected: 'The message was not sent. The queue is paused.',
  unconfirmed: 'Not confirmed by the agent. It may have been received.',
};

const DELIVERY_NOTE: Partial<Record<string, string>> = {
  'context-lost': 'Not sent',
  unconfirmed: 'Uncertain',
};

/** Why Send now on a row held by background work is not an ordinary send. */
const SEND_NOW_DETAIL = 'Send now may add it to the work still running.';

function IconAction({
  label,
  testId,
  onClick,
  children,
}: {
  label: string;
  testId: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <ComposerHint label={label}>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        data-testid={testId}
        aria-label={`${label} queued message`}
        onClick={onClick}
        className="size-6 rounded-sm text-muted-foreground hover:bg-sidebar-accent"
      >
        {children}
      </Button>
    </ComposerHint>
  );
}

function rowActions(row: QueueRow) {
  return (
    <>
      {row.onMarkSent && (
        <Button type="button" variant="ghost" size="xs" onClick={row.onMarkSent} className="shrink-0">
          Mark as sent
        </Button>
      )}
      {row.action && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          data-testid={row.action.testId}
          onClick={row.action.onClick}
          className="shrink-0 font-semibold text-accent-ink hover:text-accent-ink"
        >
          {row.action.icon}
          {row.action.label}
        </Button>
      )}
      {(row.onEdit || row.onRemove) && (
        // Out of the layout, not `hidden`, so Tab still reaches them.
        <span className="absolute right-0.5 flex shrink-0 items-center gap-2 opacity-0 group-focus-within/row:static group-focus-within/row:opacity-100 group-hover/row:static group-hover/row:opacity-100">
          {row.onEdit && (
            <IconAction label="Edit" testId="chat-queued-edit" onClick={row.onEdit}>
              <PencilIcon className="size-4" />
            </IconAction>
          )}
          {row.onRemove && (
            <IconAction label="Remove" testId="chat-queued-cancel" onClick={row.onRemove}>
              <XIcon className="size-4" />
            </IconAction>
          )}
        </span>
      )}
    </>
  );
}

function Row({ row, number, alone }: { row: QueueRow; number: number; alone: boolean }) {
  const text = visibleMessageText(row.content);
  const files = row.attachments > 0 ? `${row.attachments} file${row.attachments === 1 ? '' : 's'}` : '';
  return (
    <div
      role="listitem"
      data-testid="chat-queued-message"
      data-queued-id={row.messageId}
      data-failed={row.failure ? true : undefined}
      data-sending={row.sending || undefined}
      className={cn(
        'group/row relative flex min-h-8 min-w-0 items-center gap-2 rounded-md py-0.5 pr-2.5 pl-2.5 hover:pr-0.5 focus-within:pr-0.5 text-body motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1',
        row.failure
          ? 'bg-fail/6 ring-1 ring-fail/28 ring-inset'
          : 'bg-queue-well hover:bg-sidebar-accent focus-within:bg-sidebar-accent',
      )}
    >
      {row.sending && <Spinner aria-hidden role="presentation" className="size-3.5 shrink-0 text-live" />}
      {row.failure && <CircleAlert className="size-4 shrink-0 text-fail" aria-hidden />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 gap-2">
          {(!row.failure || row.note) && (
            <span
              role={row.sending ? 'status' : undefined}
              className="shrink-0 self-center text-caption/[1.45] font-semibold text-muted-foreground"
            >
              {row.note ?? (alone ? 'Queued' : number)}
            </span>
          )}
          <FadeLabel data-testid="chat-queued-bubble">{text}</FadeLabel>
        </span>
        {row.failure && <span className="text-meta/[1.3] text-fail">{row.failure}</span>}
        {row.detail && <span className="text-meta/[1.3] text-muted-foreground">{row.detail}</span>}
      </span>
      {files && <span className="shrink-0 text-xs text-muted-foreground">{files}</span>}
      {rowActions(row)}
    </div>
  );
}

type TakeBack = ReturnType<typeof useBringBack>;

function useQueuedRows(takeBack: TakeBack): QueueRow[] {
  const extras = useChatExtras();
  const queued = Object.values(extras?.queued ?? {})
    .filter((ref): ref is QueuedMessageRef => ref != null && ref.steered !== true)
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const blockedHead = Boolean(queued[0]?.delivery);
  const pauses = queued.map((row) => queuePause(row, extras?.state.chatConfig?.stoppedBy));
  const resumeIndex = pauses.findIndex((pause) => pause != null);
  return queued.map((row, index) => {
    const { messageId, content, attachmentIds, delivery, heldByWork, chatId } = row;
    const canResume = !blockedHead && !delivery && index === resumeIndex;
    const sendNow = canResume && heldByWork === true;
    return {
      messageId,
      content,
      attachments: attachmentIds?.length ?? 0,
      detail: sendNow ? SEND_NOW_DETAIL : undefined,
      note: delivery
        ? DELIVERY_NOTE[delivery]
        : blockedHead
          ? 'Waiting on the message above'
          : pauses[index] && `Paused · ${pauses[index]}`,
      failure: delivery ? DELIVERY_FAILURE[delivery] : undefined,
      onMarkSent:
        delivery === 'unconfirmed' && extras
          ? () => void confirmQueuedMessage(extras.port, chatId, messageId).catch(report('mark as sent'))
          : undefined,
      action: extras && queueAction(row, extras, canResume),
      onEdit: () => takeBack.editQueued(row),
      onRemove: () => void extras?.cancelQueued(messageId).catch(report('remove')),
    };
  });
}

/** Came back refused, may have arrived, or is being sent again: what is due in the message box is no row. */
function useHeldRows(takeBack: TakeBack): QueueRow[] {
  const extras = useChatExtras();
  const daemonHas = new Set(Object.values(extras?.queued ?? {}).map(({ messageId }) => messageId));
  const rows = useShownRecords().filter(
    ({ id, queued, messageId, state }) =>
      queued &&
      ['sending', 'failed', 'uncertain'].includes(state) &&
      !takeBack.opening.includes(id) &&
      !daemonHas.has(messageId ?? ''),
  );
  const busy = rows.some(({ state }) => state === 'sending');
  return rows.map(({ id, state, message, reason, unsaved, lost }) => {
    const files = message?.attachmentIds ?? message?.attachments ?? [];
    const base = { messageId: id, content: message?.text ?? '', attachments: files.length };
    // On its way: nothing to press until it is in or comes back.
    if (state === 'sending') return { ...base, note: 'Sending…', leaving: true, sending: true };
    const send = () => {
      void extras?.sendHeld(id).catch(report('send'));
      focusVisibleComposer();
    };
    const label = state === 'uncertain' ? 'Send again (may duplicate)' : 'Send now';
    return {
      ...base,
      failure: state === 'uncertain' ? UNCONFIRMED : `Not sent: ${reason}`,
      detail: lost?.length ? lost.join(', ') : unsaved && UNSAVED,
      action: busy || lost?.length ? undefined : { label, testId: 'chat-queued-send-now', onClick: send },
      onEdit: () => takeBack.edit(id, 'below'),
      onRemove: () => drop(id, REMOVABLE),
    };
  });
}

const UNCONFIRMED = 'It may already have reached the agent. Check the chat before sending it again.';

export function QueuedRows() {
  const takeBack = useBringBack();
  const held = useHeldRows(takeBack);
  const queued = useQueuedRows(takeBack);
  const rows = [...held.filter((row) => !row.leaving), ...queued, ...held.filter((row) => row.leaving)];
  const { stopped } = takeBack;
  return (
    <>
      <KeepBox />
      <UnsentNotices onEdit={(id) => takeBack.edit(id, 'above')} />
      <SetAsideRow />
      {stopped > 0 && (
        <p
          role="status"
          data-testid="composer-stopped"
          className="mb-2 flex items-center gap-2 rounded-md bg-fail/6 px-2.5 py-1.5 text-body text-fail ring-1 ring-fail/28 ring-inset"
        >
          <CircleAlert className="size-4 shrink-0" aria-hidden />
          {stopped === 1 ? 'Not sent: the session stopped.' : `${stopped} messages not sent: the session stopped.`}
        </p>
      )}
      {rows.length > 0 && (
        <div
          role="list"
          aria-label="Queued messages"
          data-testid="chat-composer-queue"
          {...firstClickOnly}
          className="mb-2 flex max-h-40 flex-col gap-1.5 overflow-y-auto"
        >
          {rows.map((row, index) => (
            <Row number={index + 1} alone={rows.length === 1} key={row.messageId} row={row} />
          ))}
        </div>
      )}
    </>
  );
}
