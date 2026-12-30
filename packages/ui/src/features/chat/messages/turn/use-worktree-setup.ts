import { useEffect, useState } from 'react';
import type { WorktreeSetup } from '@qlan-ro/mainframe-types';
import { reseedOnReconnect } from '@/app/reseed-on-reconnect';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { readWorktreeSetup } from '@/lib/api/worktree-setup';
import { daemonWs } from '@/lib/daemon/ws-client';
import { useChatExtrasSelector } from '../../runtime/chat-extras';

export interface WaitingSetup {
  chatId: string;
  port: number;
  setup: WorktreeSetup;
}

/** The commands this chat's first message waits for. */
export function useWorktreeSetup(): WaitingSetup | null {
  const port = useKnownDaemonPort();
  const chatId = useChatExtrasSelector((extras) => extras?.state.chatId);
  const [waiting, setWaiting] = useState<WaitingSetup | null>(null);
  useEffect(() => {
    if (!chatId || port === null) return;
    let heard = 0;
    let gone = false;
    const show = (setup: WorktreeSetup | null) => setWaiting(setup && { chatId, port, setup });
    const read = () => {
      const before = heard;
      readWorktreeSetup(port, chatId).then(
        // What the socket said meanwhile is newer.
        (setup) => !gone && heard === before && show(setup),
        (error: unknown) => console.warn('[chat] worktree setup not read', error),
      );
    };
    const stop = daemonWs.onEvent((event) => {
      if (event.type !== 'worktree.setup' || event.chatId !== chatId) return;
      heard++;
      show(event.setup);
    });
    const stopReads = reseedOnReconnect(daemonWs, read);
    read();
    return () => {
      gone = true;
      stop();
      stopReads();
    };
  }, [chatId, port]);
  return waiting?.chatId === chatId ? waiting : null;
}
