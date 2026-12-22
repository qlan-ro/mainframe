import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { WebView } from 'react-native-webview';
import { EMBED_VERSION, type embedFindCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
import type { decodeEmbedEvent } from '../../../lib/transcript-bridge';

export type TranscriptFindState = Extract<NonNullable<ReturnType<typeof decodeEmbedEvent>>, { type: 'find-state' }>;
export type FindAction = ReturnType<typeof embedFindCommand.parse>['action'];

/** The native find bar's line to the page: commands go straight in, never queued behind a send. */
export function useTranscriptFind(web: RefObject<WebView<unknown> | null>, document: string, generation: string) {
  const [state, setState] = useState<TranscriptFindState | null>(null);
  useEffect(() => setState(null), [generation]);
  const command = useCallback(
    (chatId: string, action: FindAction, query?: string, current?: number) => {
      const message = JSON.stringify({ version: EMBED_VERSION, type: 'find', chatId, action, query, current });
      web.current?.injectJavaScript(
        `if (location.href === ${JSON.stringify(document)}) window.mainframeTranscriptReceive?.(${message}); true;`,
      );
    },
    [web, document],
  );
  const receive = useCallback((event: ReturnType<typeof decodeEmbedEvent> | { type: string }) => {
    if (event?.type === 'find-state') setState(event as TranscriptFindState);
  }, []);
  return { state, command, receive };
}
