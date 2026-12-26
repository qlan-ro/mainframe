'use client';

/** A message that did not go out, above the field of every composer of its thread. */
import { useRef } from 'react';
import { useAui } from '@assistant-ui/react';
import { CircleAlert } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { Button } from '@/components/ui/button';
import { sayRemoved } from '@/features/sessions/new-thread/move-draft';
import { samePlace } from '@/features/sessions/new-thread/draft-place';
import { getDraftConfig, patchDraftConfig } from '@/features/sessions/runtime/draft-config';
import { writeToClipboard } from '@/lib/editor/copy-reference';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { visibleMessageText } from '@qlan-ro/mainframe-client-core/transcript/markers/message-markers';
import { useChatExtras } from '../../runtime/chat-extras';
import { useActiveThreadId } from '../../runtime/use-active-thread-id';
import { loadFiles } from '../queue/take-back';
import { draftOfSent, type LoadedFile } from '../queue/sent-text';
import { serializeComposition } from '../segments/serialize-composition';
import { unsentTitle } from './report-unsent';
import { restoreDraft, type RestorableDraft } from './restore-draft';
import { dropUnsent, getUnsent, useUnsentMessages, type UnsentMessage } from './unsent-store';

function textOf({ draft, message }: UnsentMessage): string {
  const sent = visibleMessageText(message?.text ?? '');
  if (!draft) return sent;
  const { text, composition } = draft;
  const typed = serializeComposition(composition?.committed ?? [], {
    quote: composition?.liveQuote?.text ?? null,
    text,
  });
  // Comments alone have no typed text.
  return typed || sent;
}

/** What Edit puts back when only what went out is left, or its files are only with the daemon. */
async function draftOfMessage(entry: UnsentMessage, port: number | undefined): Promise<RestorableDraft> {
  const sent = await draftSent(entry, port);
  const { draft } = entry;
  return draft ? { ...draft, items: [...sent.items, ...draft.items], attachments: sent.attachments } : sent;
}

async function draftSent({ message }: UnsentMessage, port: number | undefined): Promise<RestorableDraft> {
  if (!message) return draftOfSent('', []);
  const { text, chatId, attachmentIds, attachments = [] } = message;
  if (attachments.length === 0 && attachmentIds?.length && port !== undefined) {
    return draftOfSent(text, await loadFiles({ port, chatId }, attachmentIds));
  }
  const files = attachments.map(({ name, mediaType, data }): LoadedFile => {
    const bytes = Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0));
    return { file: new File([bytes], name, { type: mediaType }), data };
  });
  return draftOfSent(text, files);
}

const lostNote = (names: readonly string[]) =>
  `${names.join(', ')} ${names.length === 1 ? 'was' : 'were'} not uploaded before Mainframe closed. Edit the message to add ${names.length === 1 ? 'it' : 'them'} again.`;

function Notice({
  entry,
  onRestore,
  onRetry,
  unarchive,
  onDiscard,
}: {
  entry: UnsentMessage;
  onRestore: () => void;
  onRetry?: () => void;
  unarchive: boolean;
  onDiscard: () => void;
}) {
  const failure = entry.failure!;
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
        <span className="font-medium">{unsentTitle(failure)}</span>
        <span data-testid="composer-unsent-reason" className="text-xs wrap-anywhere text-muted-foreground">
          {entry.lostFiles ? lostNote(entry.lostFiles) : failure.reason}
        </span>
      </span>
      <span className="ml-auto flex flex-wrap items-center gap-1">
        {onRetry && (
          <Button type="button" variant="ghost" size="xs" data-testid="composer-unsent-retry" onClick={onRetry}>
            {unarchive ? 'Unarchive and send' : 'Send now'}
          </Button>
        )}
        <Button type="button" variant="ghost" size="xs" data-testid="composer-unsent-restore" onClick={onRestore}>
          Edit
        </Button>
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

export function UnsentNotices() {
  const aui = useAui();
  const threadId = useActiveThreadId();
  const extras = useChatExtras();
  // The session's id once the draft became one, which the composer's item id may not be yet.
  const ownerId = extras?.state.chatId ?? threadId;
  const entries = useUnsentMessages(
    useShallow((s) =>
      s.entries.filter((e) => e.failure && e.threadId === ownerId && e.daemonId === getActiveDaemon().id),
    ),
  );
  const ref = useRef<HTMLDivElement>(null);
  if (threadId == null || entries.length === 0) return null;

  const settle = (entry: UnsentMessage): boolean => {
    // A press on a notice a Retry has just taken over, or another composer has settled.
    if (!getUnsent(entry.id)?.failure) return false;
    if (extras) extras.dropFailedMessage(entry.id);
    else dropUnsent(entry.id);
    ref.current
      ?.closest('[data-testid="chat-composer"]')
      ?.querySelector<HTMLTextAreaElement>('[data-testid="chat-composer-input"]')
      ?.focus();
    return true;
  };

  const restore = async (entry: UnsentMessage) => {
    if (entry.draft && !entry.draft.uploaded) return putBack(entry, entry.draft);
    try {
      putBack(entry, await draftOfMessage(entry, extras?.port));
    } catch (error) {
      console.warn('[composer] could not load the files of an unsent message', error);
      mfToast.error('Could not edit the message', { description: 'Its files could not be loaded.' });
    }
  };

  const putBack = (entry: UnsentMessage, written: RestorableDraft) => {
    if (!settle(entry)) return;
    const here = getDraftConfig(threadId);
    const { setup } = entry;
    if (setup?.task && here && !here.task && samePlace(setup, here)) {
      patchDraftConfig(threadId, { taskKey: setup.taskKey, task: setup.task });
      restoreDraft(threadId, aui.composer, written);
      return;
    }
    const draft = setup?.task
      ? { ...written, text: [written.text, setup.task.prompt].filter(Boolean).join('\n\n') }
      : written;
    if (!setup || !here || samePlace(setup, here)) {
      restoreDraft(threadId, aui.composer, draft);
      return;
    }
    // The draft runs elsewhere now: what belongs to the old place stays there, as when it moved.
    restoreDraft(threadId, aui.composer, { ...draft, items: [], references: {} });
    sayRemoved(threadId, { items: draft.items, references: draft.references }, setup);
  };

  return (
    <div ref={ref} className="mb-2 flex flex-col gap-1.5">
      {entries.map((entry) => {
        const remedy = entry.failure?.remedy;
        const retry =
          extras && entry.message && !entry.lostFiles
            ? () => {
                extras.retryMessage(entry.id, remedy).catch(() => mfToast.error('Could not send the message'));
              }
            : undefined;
        return (
          <Notice
            unarchive={remedy === 'unarchive_native_session'}
            onRetry={retry}
            key={entry.id}
            entry={entry}
            onRestore={() => void restore(entry)}
            onDiscard={() => {
              if (!settle(entry)) return;
              const here = getDraftConfig(threadId);
              if (entry.setup?.taskKey && here && !here.task && here.taskKey === entry.setup.taskKey)
                patchDraftConfig(threadId, { taskKey: undefined });
            }}
          />
        );
      })}
    </div>
  );
}
