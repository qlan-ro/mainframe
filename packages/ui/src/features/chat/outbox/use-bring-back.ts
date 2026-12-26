/** Brings messages back to the message box on screen. */
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { useAui } from '@assistant-ui/react';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';
import { useChatExtras } from '../runtime/chat-extras';
import { useActiveThreadId } from '../runtime/use-active-thread-id';
import { focusVisibleComposer } from '../composer/focus-composer';
import { useHasDraft } from '../composer/segments/use-submit-composition';
import { collect, editRecord, takeBack, type BoxHost } from './bring-back';
import { inOrder } from './collection';
import { clearPlaced, useRecordsOf } from './outbox';
import type { OutboxRecord } from './record';
import { thisWindow } from './windows';

/** The records of the conversation on screen: under its chat's id once the draft became one. */
export function useShownRecords(): readonly OutboxRecord[] {
  const threadId = useActiveThreadId();
  return useRecordsOf(useChatExtras()?.state.chatId ?? threadId ?? '');
}

function useBox(): () => BoxHost | undefined {
  const { composer } = useAui();
  const threadId = useActiveThreadId();
  const extras = useChatExtras();
  const target = useRef<object | null>(null);
  useLayoutEffect(() => {
    target.current = {};
    return () => {
      target.current = null;
    };
  }, [threadId, extras?.port, extras?.state.chatId]);
  return () => {
    if (!threadId || !extras) return undefined;
    const token = target.current;
    const runtime = composer.__internal_getRuntime?.();
    const current = () => token !== null && token === target.current && runtime === composer.__internal_getRuntime?.();
    return { port: extras.port, threadId, composer, current, takeQueued: extras.takeQueued, askBack: extras.askBack };
  };
}

/** Sent or cleared: from here on the message is wherever its text went. */
function useBoxEmptied(chat: string): void {
  const hasDraft = useHasDraft();
  const before = useRef({ chat, hasDraft });
  useEffect(() => {
    if (before.current.chat === chat && before.current.hasDraft && !hasDraft) clearPlaced(chat);
    before.current = { chat, hasDraft };
  }, [hasDraft, chat]);
}

export function useBringBack() {
  const extras = useChatExtras();
  const chat = extras?.state.chatId ?? '';
  const records = useShownRecords();
  const box = useBox();
  useBoxEmptied(chat);
  const due = records.filter(({ state }) => state === 'returned' || state === 'asking');
  // One the daemon still lists shows there until its list is new.
  const listed = new Set(Object.values(extras?.queued ?? {}).map(({ messageId }) => messageId));
  const stale = due.some(({ state, messageId }) => state === 'returned' && messageId && listed.has(messageId));
  const ready = extras?.state.loadState.type === 'ready' && !stale;
  const [opening, setOpening] = useState<readonly string[]>([]);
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
    if (!here || opening.includes(id)) return;
    setOpening((ids) => [...ids, id]);
    void what(here)
      .then(() => {
        if (here.current()) focusVisibleComposer();
      })
      .catch((error: unknown) => {
        console.warn('[outbox] could not bring a message back', error);
        mfToast.error('Could not edit the message', { description: 'Its files could not be loaded.' });
      })
      .finally(() => setOpening((ids) => ids.filter((other) => other !== id)));
  };
  return {
    stopped: records.filter(({ state, stopped, by }) => state === 'placed' && stopped && by === thisWindow()).length,
    /** Rows whose files are on their way to the box. */
    opening,
    editQueued: (ref: QueuedMessageRef) => run(ref.messageId, (here) => takeBack(here, ref)),
    edit: (id: string, at: 'above' | 'below') => run(id, (here) => editRecord(here, id, at)),
  };
}
