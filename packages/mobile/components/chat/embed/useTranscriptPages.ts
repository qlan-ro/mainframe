import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { WebView } from 'react-native-webview';
import { EMBED_VERSION, type embedPageCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
import type { BridgeEvent } from '../../../lib/transcript-bridge';

type PageEvent = Extract<BridgeEvent, { type: 'page' }>;
export type TranscriptPage = NonNullable<PageEvent['page']>;
export type PageAction = ReturnType<typeof embedPageCommand.parse>['action'];

/** The page open over the transcript, and its bar's line to it. */
export function useTranscriptPages(web: RefObject<WebView<unknown> | null>, document: string, generation: string) {
  const [state, setState] = useState<PageEvent | null>(null);
  useEffect(() => setState(null), [generation]);
  const command = useCallback(
    (chatId: string, action: PageAction) => {
      const message = JSON.stringify({ version: EMBED_VERSION, type: 'page', chatId, action });
      web.current?.injectJavaScript(
        `if (location.href === ${JSON.stringify(document)}) window.mainframeTranscriptReceive?.(${message}); true;`,
      );
    },
    [web, document],
  );
  const receive = useCallback((event: { type: string } | undefined) => {
    if (event?.type === 'page') setState(event as PageEvent);
  }, []);
  return { state, command, receive };
}
