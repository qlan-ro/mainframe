import { useEffect, useLayoutEffect } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { flushBox } from '@/features/sessions/new-thread/unsent-in-chat';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { onPageGoing } from '@/lib/page-going';
import { useChatExtras } from '../runtime/chat-extras';
import { subscribeDrafts } from '../runtime/take-drafts';

const SETTLE_MS = 120;

/** Saves what is written, quoted and noted for the chat on screen, a moment after each change. Apart, so typing renders only this. */
export function KeepBox(): null {
  const chat = useChatExtras()?.state.chatId ?? '';
  const text = useAuiState((s) => s.composer?.text);
  const files = useAuiState((s) => s.composer?.attachments);
  useLayoutEffect(() => {
    const worker = getActiveDaemon().id;
    return () => {
      if (chat && worker === getActiveDaemon().id) flushBox(chat);
    };
  }, [chat]);
  useEffect(() => {
    if (!chat) return;
    const worker = getActiveDaemon().id;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      if (worker === getActiveDaemon().id) flushBox(chat);
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        save();
      }, SETTLE_MS);
    };
    schedule();
    const off = subscribeDrafts(schedule);
    // The timer stays, to try again if the storage refuses this save.
    const stopSaving = onPageGoing(() => {
      if (timer !== undefined) save();
    });
    return () => {
      clearTimeout(timer);
      off();
      stopSaving();
    };
  }, [chat, text, files]);
  return null;
}
