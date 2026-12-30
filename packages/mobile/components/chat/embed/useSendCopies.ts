import { useCallback, useEffect, useRef } from 'react';
import type { BridgeEvent } from '../../../lib/transcript-bridge';
import { composerDraftKey, giveBackSends, keepSendCopy, reportSends } from '../../../store/composer-drafts';
import { useServersStore } from '../../../store/servers';
import type { BridgeCommand } from './bridge-requests';

/**
 * A message the composer let go of lives in the page's memory until it is settled. The phone keeps a copy
 * of each for as long as the page lists it, and gives them back to their drafts when that page is gone.
 */
export function useSendCopies(generation: string) {
  const server = useRef<string | null>(null);
  useEffect(() => {
    server.current = useServersStore.getState().activeId;
    return giveBackSends;
  }, [generation]);

  return useCallback((event: BridgeEvent, answered?: BridgeCommand) => {
    if (event.type === 'sends') reportSends(composerDraftKey(server.current, event.chatId), event.sends);
    if (event.type !== 'result' || !event.unsettled || answered?.type !== 'send' || !answered.chatId) return;
    const images = (answered.images ?? []).map((image) => ({
      ...image,
      uri: `data:${image.mediaType};base64,${image.base64}`,
    }));
    keepSendCopy(composerDraftKey(server.current, answered.chatId), { text: answered.text, images }, event.unsettled);
  }, []);
}
