/** Where a session's unsent message goes when its composer unmounts or another one shows the chat, and how it comes back. */
import { useEffect, useRef } from 'react';
import type { AssistantRuntime } from '@assistant-ui/react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useOpenComposer } from '../composer/unsent/open-composers';
import { captureIfMarked, handoffDraft, isEmptyDraft, takeStash } from './draft-stash';
import { putDraft, stashOf } from './take-drafts';

interface Where {
  /** The thread item's id, which `OffloadRelease` marks. */
  threadId: string;
  ownsComposer: boolean;
  shownInTab: boolean;
}

export function useComposerDraft(runtime: AssistantRuntime, { threadId, ownsComposer, shownInTab }: Where): void {
  const runtimeRef = useRef(runtime);
  runtimeRef.current = runtime;
  useOpenComposer(
    threadId,
    () => runtimeRef.current.thread?.composer?.getState(),
    () => runtimeRef.current.thread?.composer?.setText(''),
  );

  // Only the composer the user sees takes it (`useChatRuntimeHook`): a chat open
  // in a workspace tab restores there instead (`DraftKeeper`).
  const tookDraftRef = useRef(false);
  useEffect(() => {
    if (!ownsComposer) return;
    const draft = takeStash(threadId);
    if (draft == null) return;
    tookDraftRef.current = true;
    const composer = runtimeRef.current.thread?.composer;
    if (composer != null) putDraft(threadId, composer, draft);
  }, [threadId, ownsComposer]);

  // Handoff: the chat just opened in a workspace tab, which has its own
  // composer. Whatever this one holds (a restored draft, or text typed in the
  // chat column) goes to the stash for the tab, and is cleared here so it cannot
  // come back stale.
  const wasShownInTabRef = useRef(shownInTab);
  useEffect(() => {
    const wasShownInTab = wasShownInTabRef.current;
    wasShownInTabRef.current = shownInTab;
    if (wasShownInTab || !shownInTab) return;
    const composer = runtimeRef.current.thread?.composer;
    if (composer == null) return;
    const draft = stashOf(composer.getState());
    if (!tookDraftRef.current && isEmptyDraft(draft)) return;
    handoffDraft(threadId, draft);
    tookDraftRef.current = false;
    composer.setText('');
    void composer.clearAttachments();
  }, [threadId, shownInTab]);

  // Capture the composer draft on unmount, but only when OffloadRelease marked
  // this thread first (markForStash) — an unmount from delete/archive never
  // remounts, so stashing there would leak forever with nothing to restore.
  // After a worker switch the draft is taken already, and the stash is the next worker's.
  useEffect(() => {
    const workerId = getActiveDaemon().id;
    return () => {
      const composer = runtimeRef.current.thread?.composer;
      if (composer == null || getActiveDaemon().id !== workerId) return;
      captureIfMarked(threadId, stashOf(composer.getState()));
    };
  }, [threadId]);
}
