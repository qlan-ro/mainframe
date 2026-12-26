/** Brings queued messages back to this composer's field: the pencil's, a Stop's, and what a closed window left halfway. */
import { useEffect, useEffectEvent, useRef } from 'react';
import { useAui, useAuiState } from '@assistant-ui/react';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';
import { useChatExtras } from '../../runtime/chat-extras';
import { useActiveThreadId } from '../../runtime/use-active-thread-id';
import { focusVisibleComposer } from '../focus-composer';
import { useHasDraft } from '../segments/use-submit-composition';
import { inTranscript } from './held-batch';
import { useHeldQueue, type HeldMessage } from './held-queue-store';
import { ownedBack, wantsField, type Rows } from './held-row';
import { alone, liveWindows } from './live-windows';
import { bringBack, editHeld, takeBack, type TakeBackHost } from './take-back';

const NONE: Rows = [];

export function useHeldRowsOf(chatId: string): Rows {
  return useHeldQueue((s) => s.byChat[chatId] ?? NONE);
}

/** Ids of the messages the conversation shows, as one string so that a streamed chunk changes nothing. */
export function useTranscriptIds(wanted: boolean): string {
  return useAuiState((s) => (wanted ? s.thread.messages.map((message) => message.id).join('\n') : ''));
}

export function useTakeBack() {
  const extras = useChatExtras();
  const { composer } = useAui();
  const threadId = useActiveThreadId();
  const chatId = extras?.state.chatId ?? '';
  const held = useHeldRowsOf(chatId);
  const hasDraft = useHasDraft();
  const loaded = extras?.state.loadState.type === 'ready';
  const pressed = useRef(new Set<string>());
  const sentIds = useTranscriptIds(held.length > 0);
  const host = (): TakeBackHost | undefined =>
    extras && threadId ? { port: extras.port, chatId, threadId, composer, takeQueued: extras.takeQueued } : undefined;

  const collect = useEffectEvent(async () => {
    const here = host();
    if (!here || !extras) return;
    const hidden = new Set([...sentIds.split('\n'), ...inTranscript({ ...extras.state, messages: [] })]);
    const store = useHeldQueue.getState();
    // The daemon's own row is asked for; a plain one it still lists is not ours to bring back.
    const asking = (row: HeldMessage) => row.back?.state === 'asking';
    for (const row of store.byChat[chatId] ?? []) if (asking(row)) hidden.delete(row.messageId);
    const rows = await alone(async () => store.takeForField(chatId, await liveWindows(), hidden));
    if (rows.length === 0) return;
    await bringBack(here, rows);
    focusVisibleComposer();
  });
  // `hidden` may change what is due, so the queue and the conversation count too.
  const due = held.filter((row) => wantsField(row, new Set(held.map(({ back }) => back?.by ?? ''))));
  const orphans = held.some(({ back }) => back?.by !== undefined) && !held.some(ownedBack);
  const queued = Object.values(extras?.state.interactions.queued ?? {}).map((row) => row.messageId);
  const signature = JSON.stringify([
    chatId,
    due.map((row) => [row.messageId, row.back?.state]),
    orphans,
    sentIds,
    queued,
  ]);
  useEffect(() => {
    if (loaded && (due.length > 0 || orphans)) void collect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `signature` stands for what is due
  }, [loaded, signature]);

  // Sent or cleared: from here on the message is wherever its text went.
  const hadDraft = useRef(hasDraft);
  useEffect(() => {
    if (hadDraft.current && !hasDraft) useHeldQueue.getState().forgetField(chatId);
    hadDraft.current = hasDraft;
  }, [hasDraft, chatId]);

  const once = (messageId: string, run: (here: TakeBackHost) => Promise<unknown>) => {
    const here = host();
    if (!here || pressed.current.has(messageId)) return;
    pressed.current.add(messageId);
    void run(here)
      .then(() => focusVisibleComposer())
      .catch((error: unknown) => {
        console.warn('[queue] could not bring a message back', { messageId, error });
        mfToast.error('Could not edit the message', { description: 'Its files could not be loaded.' });
      })
      .finally(() => pressed.current.delete(messageId));
  };
  const config = extras?.state.chatConfig;
  return {
    stopped: held.filter((row) => ownedBack(row) && row.back?.state === 'field' && row.back.stopped).length,
    editQueued: (ref: QueuedMessageRef) =>
      once(ref.messageId, (here) =>
        takeBack(here, ref, { temporary: config?.temporary === true, projectId: config?.projectId }),
      ),
    editHeld: (row: HeldMessage) => once(row.messageId, (here) => editHeld(here, row)),
  };
}
