/** The sessions of every worker with a message that was written and not sent. */
import { useEffect } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { create } from 'zustand';
import { useOutbox } from '@/features/chat/outbox/outbox';
import type { OutboxState } from '@/features/chat/outbox/record';
import { isEmptyDraft, onStash, parkedDrafts } from '@/features/chat/runtime/draft-stash';
import { subscribeDrafts } from '@/features/chat/runtime/take-drafts';
import { useMountedConversations } from '@/features/workspace-chat/mounted-conversations';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useColumnGuest } from '../new-thread/column-guest';
import { boxOf, writtenChats } from '../new-thread/unsent-in-chat';

const SETTLE_MS = 100;
const NOT_OUT: ReadonlySet<OutboxState> = new Set(['failed', 'uncertain', 'returned', 'asking', 'placed']);
const keyOf = (worker: string, chat: string) => `${worker}\n${chat}`;
const useUnsentChats = create<{ chats: ReadonlySet<string> }>(() => ({ chats: new Set() }));

function unsentNow(): Set<string> {
  const here = getActiveDaemon().id;
  const parked = parkedDrafts().filter(([worker, , draft]) => worker !== here && !isEmptyDraft(draft));
  return new Set([
    ...writtenChats().flatMap((chat) => (isEmptyDraft(boxOf(chat)) ? [] : [keyOf(here, chat)])),
    ...parked.map(([worker, chat]) => keyOf(worker, chat)),
    ...useOutbox.getState().records.flatMap((r) => (NOT_OUT.has(r.state) ? [keyOf(r.worker, r.chat)] : [])),
  ]);
}

function refresh(): void {
  const { chats } = useUnsentChats.getState();
  const next = unsentNow();
  if (next.size !== chats.size || [...next].some((key) => !chats.has(key))) useUnsentChats.setState({ chats: next });
}

/** Nothing announces typing. A session on screen shows its text itself, so leaving it is soon enough. */
export function WatchUnsentChats(): null {
  const main = useAuiState((s) => s.threads.mainThreadId);
  const inTabs = useMountedConversations((s) => s.viewed);
  const covered = useColumnGuest() !== undefined;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, SETTLE_MS);
    };
    soon();
    const stops = [subscribeDrafts(soon), useOutbox.subscribe(soon), onStash(soon)];
    return () => {
      clearTimeout(timer);
      stops.forEach((stop) => stop());
    };
  }, [main, inTabs, covered]);
  return null;
}

export const useIsUnsent = (chat: string, worker = getActiveDaemon().id): boolean =>
  useUnsentChats(({ chats }) => chats.has(keyOf(worker, chat)));
