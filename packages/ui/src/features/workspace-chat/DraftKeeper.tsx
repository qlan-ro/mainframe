/**
 * DraftKeeper — carries a chat's unsent message in and out of a workspace tab.
 *
 * A tab's composer is its own (an `ExternalThread` built for the tab), and it
 * goes when the tab closes, the workspace hides or the session changes. So on
 * the way out the text and files go to `draft-stash` under the chat's id, and
 * whichever composer shows that chat next takes them: this tab again, or the
 * chat column (`use-chat-thread-runtime`). In the other direction, opening a tab
 * for a chat that was typed into in the chat column takes that draft, however
 * late its owner hands it over.
 *
 * The last composer state is mirrored in a ref: by the time an unmount cleanup
 * runs, the thread client behind `aui` may already be gone.
 *
 * Quoted segments need nothing: their store is keyed by the same id and
 * survives on its own.
 */
import { useEffect, useRef } from 'react';
import { useAui, useAuiState } from '@assistant-ui/react';
import { useOpenComposer, type Written } from '@/features/chat/outbox/open-composers';
import { handoffDraft, isEmptyDraft, takeStash, waitForStash } from '@/features/chat/runtime/draft-stash';
import { putDraft, stashOf } from '@/features/chat/runtime/take-drafts';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';

export function DraftKeeper({ chatId }: { chatId: string }): null {
  const aui = useAui();
  const text = useAuiState((s) => s.composer.text);
  const attachments = useAuiState((s) => s.composer.attachments);
  const latest = useRef<Written>({ text: '', attachments: [] });
  useEffect(() => {
    latest.current = { text, attachments };
  }, [text, attachments]);
  useOpenComposer(
    chatId,
    () => latest.current,
    () => aui.thread.composer().setText(''),
    () => aui.thread.composer().reset(),
  );

  useEffect(() => {
    const apply = (): void => {
      const draft = takeStash(chatId);
      if (draft != null) putDraft(chatId, aui.thread.composer(), draft);
    };
    let stop: () => void;
    const listen = (): void => {
      stop = waitForStash(chatId, () => {
        apply();
        listen();
      });
    };
    apply();
    listen();
    return () => stop();
    // `aui` is a fresh client per render of its provider; a draft is taken per chat.
  }, [chatId]);

  useEffect(() => {
    const workerId = getActiveDaemon().id;
    return () => {
      const draft = stashOf(latest.current);
      // A worker switch has taken it already, and the stash is the next worker's.
      if (!isEmptyDraft(draft) && getActiveDaemon().id === workerId) handoffDraft(chatId, draft);
    };
  }, [chatId]);
  return null;
}
