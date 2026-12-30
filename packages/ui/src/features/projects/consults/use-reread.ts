import { useEffect, useState } from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { reseedOnReconnect } from '@/app/reseed-on-reconnect';
import { daemonWs } from '@/lib/daemon/ws-client';

/** Counts the times to read a list again that another device may change: a chat that matters did, or a reconnect. */
export function useReread(matters: (chat: Chat) => boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => reseedOnReconnect(daemonWs, () => setCount((n) => n + 1)), []);
  useEffect(
    () =>
      daemonWs.onEvent((event) => {
        if (event.type === 'chat.updated' && matters(event.chat)) setCount((n) => n + 1);
      }),
    [matters],
  );
  return [count, () => setCount((n) => n + 1)] as const;
}
