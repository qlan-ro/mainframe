import { useCallback, useEffect, useRef } from 'react';
import type { BridgeEvent } from '../../../lib/transcript-bridge';
import { composerDraftKey, dropFailedSends, keepFailedSend, restoreFailedSends } from '../../../store/composer-drafts';
import { useServersStore } from '../../../store/servers';
import type { BridgeCommand } from './bridge-requests';

/**
 * Failed messages live in the page's memory, and the composer has let go of them. The phone keeps a copy
 * of each while the page lists it, and gives them back to their drafts when that page is gone.
 */
export function useFailedSends(generation: string) {
  const server = useRef<string | null>(null);
  useEffect(() => {
    server.current = useServersStore.getState().activeId;
    return restoreFailedSends;
  }, [generation]);

  return useCallback((event: BridgeEvent, answered?: BridgeCommand) => {
    if (event.type === 'chat-state' && event.pendingSends) {
      dropFailedSends(composerDraftKey(server.current, event.chatId), event.pendingSends);
    }
    if (event.type !== 'result' || !event.failedId || answered?.type !== 'send' || !answered.chatId) return;
    const images = (answered.images ?? []).map((image) => ({
      ...image,
      uri: `data:${image.mediaType};base64,${image.base64}`,
    }));
    keepFailedSend(event.failedId, composerDraftKey(server.current, answered.chatId), { text: answered.text, images });
  }, []);
}
