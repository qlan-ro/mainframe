import { useEffect, useState } from 'react';
import { getChatSegments } from '../../../lib/api';

/**
 * Whether the daemon can switch this chat's provider in place. It advertises no
 * capability for it, so the segments route doubles as the probe: a daemon
 * without provider switching answers 404, and the composer keeps the provider
 * locked once the chat has messages.
 */
export function useProviderSwitchSupport(chatId: string, enabled: boolean): boolean {
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    setSupported(false);
    if (!enabled) return;
    let live = true;
    getChatSegments(chatId)
      .then(() => live && setSupported(true))
      .catch(() => live && setSupported(false));
    return () => {
      live = false;
    };
  }, [chatId, enabled]);

  return supported;
}
