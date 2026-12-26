'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { CircleAlert, Loader2, XIcon } from 'lucide-react';
import { PencilIcon } from '@/components/ui/glyphs';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useShallow } from 'zustand/react/shallow';
import { useUnsentMessages } from '../unsent/unsent-store';
import { confirmQueuedMessage } from '@/lib/api/chats';
import { useChatExtras } from '../../runtime/chat-extras';
import { queueAction, report } from './queue-action';
import { useHeldRowsOf, useTakeBack, useTranscriptIds } from './use-take-back';
import { visibleMessageText } from '@qlan-ro/mainframe-client-core/transcript/markers/message-markers';
import { ComposerHint } from '../composer-card-context';
import { focusVisibleComposer } from '../focus-composer';
import { CLAIM_MS, settled, useHeldQueue, type HeldMessage } from './held-queue-store';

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
        className="opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 size-6 rounded-sm text-muted-foreground hover:bg-sidebar-accent"
      >
        {children}
      </Button>
    </ComposerHint>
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
        'group/row flex min-h-8 min-w-0 items-center gap-2 rounded-md py-0.5 pr-0.5 pl-2.5 text-body motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1',
        row.failure ? 'bg-fail/6 ring-1 ring-fail/28 ring-inset' : 'bg-queue-well',
      )}
    >
      {row.sending && (
        <Loader2 className="size-3.5 shrink-0 animate-spin text-live motion-reduce:animate-none" aria-hidden />
      )}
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
          <span className="min-w-0 truncate" title={text} data-testid="chat-queued-bubble">
            {text}
          </span>
        </span>
        {row.failure && <span className="text-meta/[1.3] text-fail">{row.failure}</span>}
        {row.detail && <span className="text-meta/[1.3] text-muted-foreground">{row.detail}</span>}
      </span>
      {files && <span className="shrink-0 text-xs text-muted-foreground">{files}</span>}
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
    </div>
  );
}

type TakeBack = ReturnType<typeof useTakeBack>;

function useQueuedRows(takeBack: TakeBack): QueueRow[] {
  const extras = useChatExtras();
  const queued = Object.values(extras?.queued ?? {})
    .filter((ref): ref is QueuedMessageRef => ref != null && ref.steered !== true)
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const blockedHead = Boolean(queued[0]?.delivery);
  const resumeIndex = queued.findIndex((row) => row.pauseReason != null);
  return queued.map((row, index) => {
    const { messageId, content, attachmentIds, delivery, pauseReason, heldByWork, chatId } = row;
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
          : pauseReason && `Paused · ${pauseReason}`,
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

/** Refused, possibly arrived, or being sent: what waits for the field or is in it is no row. */
function useHeldRows(takeBack: TakeBack): QueueRow[] {
  const extras = useChatExtras();
  const chatId = extras?.state.chatId ?? '';
  const held = useHeldRowsOf(chatId);
  const sentIds = useTranscriptIds(held.length > 0);
  // One that reached the conversation after all is not held any more: forget it.
  useEffect(() => {
    const sent = new Set(sentIds.split('\n'));
    const { byChat, remove } = useHeldQueue.getState();
    for (const { messageId } of byChat[chatId] ?? []) if (sent.has(messageId)) remove(chatId, messageId);
  }, [sentIds, chatId]);
  const now = useClaimClock(held);
  const known = new Set([...sentIds.split('\n'), ...Object.values(extras?.queued ?? {}).map((ref) => ref.messageId)]);
  const rows = held.map((row) => settled(row, now)).filter((row) => !known.has(row.messageId));
  const busy = rows.some((row) => row.claim);
  return rows
    .filter((row) => !row.back && (row.claim || row.unconfirmed || row.refused !== undefined))
    .map((row) => {
      const base = { messageId: row.messageId, content: row.content, attachments: row.attachmentIds?.length ?? 0 };
      // On its way, or about to be: nothing to press until it is sent or comes back.
      if (row.claim) {
        const { started } = row.claim;
        return { ...base, note: started ? 'Sending…' : undefined, leaving: true, sending: started };
      }
      return {
        ...base,
        failure: row.unconfirmed ? UNCONFIRMED : `Not sent: ${row.refused}`,
        action: busy
          ? undefined
          : {
              label: row.unconfirmed ? 'Send again (may duplicate)' : 'Send now',
              testId: 'chat-queued-send-now',
              onClick: () => {
                void extras?.sendHeld(row.messageId).catch(report('send'));
                focusVisibleComposer();
              },
            },
        onEdit: () => takeBack.editHeld(row),
        onRemove: () => useHeldQueue.getState().remove(chatId, row.messageId),
      };
    });
}

const UNCONFIRMED = 'It may already have reached the agent. Check the conversation before sending it again.';

/** A failed send the daemon has after all is no longer offered, so it cannot go out twice. */
function useArrivedSends(): void {
  const extras = useChatExtras();
  const chatId = extras?.state.chatId;
  const failed = useUnsentMessages(
    useShallow((s) => s.entries.filter((entry) => entry.failure && entry.threadId === chatId).map(({ id }) => id)),
  );
  const transcript = useTranscriptIds(failed.length > 0);
  const queued = Object.values(extras?.queued ?? {}).map((ref) => ref.messageId);
  const known = failed.length > 0 ? [...transcript.split('\n'), ...queued].join('\n') : '';
  const reconcile = extras?.reconcileKnown;
  const waiting = failed.join('\n');
  useEffect(() => {
    if (waiting && known.trim()) void reconcile?.(new Set(known.split('\n')));
  }, [waiting, known, reconcile]);
}

/** The time, read again whenever a claim runs out. */
function useClaimClock(held: readonly HeldMessage[]): number {
  const [now, setNow] = useState(() => Date.now());
  const newest = Math.max(0, ...held.map((row) => row.claim?.at ?? 0));
  useEffect(() => {
    if (newest === 0) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, newest + CLAIM_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [newest]);
  return now;
}

export function QueuedRows() {
  useArrivedSends();
  const takeBack = useTakeBack();
  const held = useHeldRows(takeBack);
  const queued = useQueuedRows(takeBack);
  const rows = [...held.filter((row) => !row.leaving), ...queued, ...held.filter((row) => row.leaving)];
  const { stopped } = takeBack;
  return (
    <>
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
