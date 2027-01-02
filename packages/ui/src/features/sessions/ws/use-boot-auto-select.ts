/**
 * Boot auto-select: open a session once the list first loads, so the app doesn't
 * land on the empty new-thread picker. Prefers the last session open before the
 * app closed (persisted by daemon chat id), falling back to the most-recent one
 * when it's gone or archived. One-shot — consumed on the first non-empty list —
 * and only while on the boot draft (no active daemon chat), so it
 * never overrides a thread the user opened or a new chat they started sending.
 *
 * A create in flight for the draft means the user already chose it by sending.
 * On a fresh install the first non-empty list is the reload triggered by that
 * chat's own `chat.created`, which lands before the create workflow settles;
 * switching then reads as abandoning the draft and destroys the new chat.
 *
 * The same goes for a draft the person writes in. One that was only put back,
 * from an earlier run or a visit to another worker, does not hold the app: its
 * row in the sidebar leads to it.
 *
 * Arriving on a worker for one session, a new one or a guest means the same: what
 * was open there last is not what the person picked.
 *
 * Boot also attaches the remembered chat before this runs (`boot-chat-prewarm`).
 * Whatever this decides, the prewarm is told so it can keep or drop its guess,
 * and so is the boot hold (`boot-restore`), which keeps the shell's session
 * surfaces unpainted until the chosen chat's history is in.
 */
import { useCallback, useEffect, useRef } from 'react';
import type { useAui } from '@assistant-ui/react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useLastSessionStore } from '../../../store/last-session';
import { settleBootPrewarm } from '../runtime/boot-chat-prewarm';
import { decideBootRestore } from '../runtime/boot-restore';
import { useSessionListLoadState } from '../runtime/list-load-state';
import { isCreateInFlight } from '../runtime/new-thread-coordinator';
import { listedNow } from '../../projects/consults/consult-chats';
import { draftHasContent } from '../new-thread/draft-has-content';
import { isReopenedDraft } from '../new-thread/draft-carry';
import { isDraftArriving } from '../new-thread/arriving-draft';
import { hasColumnGuest } from '../new-thread/column-guest';
import { markReopening, useOpening } from '../navigation-turn';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { pickInitialSession } from '../view-model/initial-session';

type Threads = ReturnType<typeof useAui>['threads'];

function listedChatIds(items: readonly SessionItem[]): Set<string> {
  const ids = new Set<string>();
  for (const item of items) if (item.status !== 'archived' && item.remoteId != null) ids.add(item.remoteId);
  return ids;
}

const WRITES = ['input', 'paste', 'drop', 'change'] as const;

/** Whether the person put something in the draft. Text the app puts back sends none of these events. */
function useIsWriting(threads: Threads): (draft: string) => boolean {
  const wrote = useRef(false);
  useEffect(() => {
    const note = () => void (wrote.current = true);
    WRITES.forEach((name) => document.addEventListener(name, note, true));
    return () => WRITES.forEach((name) => document.removeEventListener(name, note, true));
  }, []);
  return useCallback((draft) => wrote.current && draftHasContent(threads, draft), [threads]);
}

const cameForSomething = () =>
  useOpening.getState().session?.workerId === getActiveDaemon().id || isDraftArriving() || hasColumnGuest();

export function useBootAutoSelect(
  items: readonly SessionItem[],
  mainThreadId: string | null,
  threads: Threads,
  newThreadSwitchPending: boolean,
  listLoading: boolean,
): void {
  const didAutoSelectRef = useRef(false);
  const isWriting = useIsWriting(threads);
  useEffect(() => {
    if (didAutoSelectRef.current || items.length === 0) return;
    didAutoSelectRef.current = true;

    const opened = (id: string | null) => items.find((item) => item.id === id)?.remoteId ?? null;
    const onBootDraft = opened(mainThreadId) == null;
    // The one-shot is consumed above regardless — a New switch pending (todo
    // #375) means the user already chose it, same as isCreateInFlight.
    if (
      !onBootDraft ||
      newThreadSwitchPending ||
      isReopenedDraft(mainThreadId) ||
      cameForSomething() ||
      (mainThreadId != null && (isCreateInFlight(mainThreadId) || isWriting(mainThreadId)))
    ) {
      settleBootPrewarm(opened(mainThreadId), listedChatIds(items));
      decideBootRestore(opened(mainThreadId));
      return;
    }

    const listed = new Set(listedNow(items));
    // A bot’s answer can still reopen if it was the last session on screen.
    const target = pickInitialSession(items, useLastSessionStore.getState().lastSessionId, (item) => listed.has(item));
    settleBootPrewarm(opened(target), listedChatIds(items));
    decideBootRestore(opened(target));
    if (target != null && target !== mainThreadId) {
      markReopening(target);
      threads.switchToThread(target);
    }
  }, [items, mainThreadId, threads, newThreadSwitchPending, isWriting]);

  // No chats to open (first run, or the remembered one was the last and is gone), or the
  // list failed: the guess has nothing to hand over to. `loaded` latches inside the adapter,
  // a moment before the runtime publishes the items, so it takes the runtime's own
  // `isLoading` going false to say the list really is empty.
  const listLoaded = useSessionListLoadState((s) => s.loaded);
  const listFailed = useSessionListLoadState((s) => s.failed);
  useEffect(() => {
    if (listLoading || items.length > 0) return;
    if (!listLoaded && !listFailed) return;
    settleBootPrewarm(null, new Set());
    decideBootRestore(null);
  }, [listLoading, listLoaded, listFailed, items.length]);
}
