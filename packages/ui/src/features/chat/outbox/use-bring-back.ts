/** Brings messages back to the message box on screen. */
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { useAui, useAuiState } from '@assistant-ui/react';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';
import { useChatExtras } from '../runtime/chat-extras';
import { hasStash } from '../runtime/draft-stash';
import { useActiveThreadId } from '../runtime/use-active-thread-id';
import { focusVisibleComposer } from '../composer/focus-composer';
import { useHasDraft } from '../composer/segments/use-submit-composition';
import { collect, editRecord, takeBack, type BoxHost } from './bring-back';
import { inOrder } from './collection';
import { writtenNow } from './open-composers';
import { clearPlaced, OutboxSaveError, useRecordsOf } from './outbox';
import type { OutboxRecord } from './record';
import { flushBox } from '@/features/sessions/new-thread/unsent-in-chat';
import { useDraftContent } from '../composer/draft-content/draft-content-store';
import { useComposerSegments } from '../composer/segments/segment-store';
import { useFileReferences } from '../file-reference/file-reference-store';
import { useSessionReferences } from '../composer/sessions/session-reference-store';
import { usePendingNotesStore } from '@/features/editor/inline-comments/pending-notes-store';
import { useIsDraftOpening } from '@/features/sessions/new-thread/draft-opening';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isDraftSessionId } from '@/store/layout-persist';

/** The records of the conversation on screen: under its chat's id once the draft became one. */
export function useShownRecords(): readonly OutboxRecord[] {
  const threadId = useActiveThreadId();
  return useRecordsOf(useChatExtras()?.state.chatId ?? threadId ?? '');
}

function useBox(): () => BoxHost | undefined {
  const { composer } = useAui();
  const threadId = useActiveThreadId();
  const extras = useChatExtras();
  // An offloaded controller briefly reports its draft id while it reattaches to the same conversation.
  const bound = useAuiState((s) => (s.threadListItem?.id === threadId ? s.threadListItem?.remoteId : undefined));
  const chat = bound ?? extras?.state.chatId;
  const target = useRef<object | null>(null);
  useLayoutEffect(() => {
    target.current = {};
    return () => {
      target.current = null;
    };
  }, [threadId, extras?.port, chat]);
  return () => {
    if (!threadId || !extras) return undefined;
    const token = target.current;
    const runtime = composer.__internal_getRuntime?.();
    const current = () => token !== null && token === target.current && runtime === composer.__internal_getRuntime?.();
    return {
      port: extras.port,
      chat,
      threadId,
      composer,
      current,
      takeQueued: extras.takeQueued,
      askBack: extras.askBack,
    };
  };
}

/** Its text went to another message box of the same chat, or is on its way there. */
const movedOn = (threadId: string) =>
  hasStash(threadId) ||
  writtenNow().some((box) => box.threadId === threadId && (box.text !== '' || box.attachments.length > 0));

/** Sent or cleared: from here on the message is wherever its text went. */
function useBoxEmptied(chat: string): void {
  const threadId = useActiveThreadId() ?? '';
  const hasDraft = useHasDraft();
  const before = useRef({ chat, hasDraft });
  useEffect(() => {
    if (before.current.chat === chat && before.current.hasDraft && !hasDraft && !movedOn(threadId)) clearPlaced(chat);
    before.current = { chat, hasDraft };
  }, [hasDraft, chat, threadId]);
}

function useBoxWriter(chat: string, active: boolean) {
  useLayoutEffect(() => {
    if (!active) return;
    const worker = getActiveDaemon().id;
    return () => {
      if (worker === getActiveDaemon().id) flushBox(chat);
    };
  }, [active, chat]);
  const text = useAuiState((s) => (active ? s.composer?.text : null));
  const files = useAuiState((s) => (active ? s.composer?.attachments : null));
  useEffect(() => {
    if (!active) return;
    const worker = getActiveDaemon().id;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (worker === getActiveDaemon().id) flushBox(chat);
      }, 120);
    };
    schedule();
    const off = [
      useDraftContent,
      useComposerSegments,
      useFileReferences,
      useSessionReferences,
      usePendingNotesStore,
    ].map((store) => store.subscribe(schedule));
    return () => {
      clearTimeout(timer);
      off.forEach((stop) => stop());
    };
  }, [active, chat, text, files]);
}

export function useBringBack() {
  const extras = useChatExtras();
  const chat = extras?.state.chatId ?? '';
  const records = useShownRecords();
  const box = useBox();
  useBoxEmptied(chat);
  useBoxWriter(
    chat,
    records.some((r) => r.state === 'placed' && !r.token && !r.typed),
  );
  const due = records.filter(({ state }) => state === 'returned' || state === 'asking');
  // One the daemon still lists shows there until its list is new.
  const listed = new Set(Object.values(extras?.queued ?? {}).map(({ messageId }) => messageId));
  const stale = due.some(({ state, messageId }) => state === 'returned' && messageId && listed.has(messageId));
  // A new session has nothing to load, but where it runs decides what comes back into it.
  const opening = useIsDraftOpening(chat);
  const loaded = isDraftSessionId(chat) ? !opening : extras?.state.loadState.type === 'ready';
  const ready = loaded && !stale;
  const [loading, setLoading] = useState<readonly string[]>([]);
  const bring = useEffectEvent(async () => {
    const here = box();
    if (!here?.current()) return;
    if ((await collect(here, due)) && here.current()) focusVisibleComposer();
  });
  const signature = due.map(({ id, state, by }) => id + state + by).join();
  useEffect(() => {
    if (ready && signature) void inOrder(chat, bring);
  }, [ready, signature, chat]);

  const run = (id: string, what: (here: BoxHost) => Promise<unknown>) => {
    const here = box();
    if (!here || loading.includes(id)) return;
    setLoading((ids) => [...ids, id]);
    void what(here)
      .then(() => {
        if (here.current()) focusVisibleComposer();
      })
      .catch((error: unknown) => {
        console.warn('[outbox] could not bring a message back', error);
        if (error instanceof OutboxSaveError) return mfToast.error(error.message);
        mfToast.error('Could not edit the message', { description: 'Its files could not be loaded.' });
      })
      .finally(() => setLoading((ids) => ids.filter((other) => other !== id)));
  };
  return {
    stopped: records.filter(({ state, stopped }) => state === 'placed' && stopped).length,
    /** Rows whose files are on their way to the box. */
    opening: loading,
    editQueued: (ref: QueuedMessageRef) => run(ref.messageId, (here) => takeBack(here, ref)),
    edit: (id: string, at: 'above' | 'below') => run(id, (here) => editRecord(here, id, at)),
  };
}
