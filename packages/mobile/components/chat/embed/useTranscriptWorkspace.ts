import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { WebView } from 'react-native-webview';
import { commandScript, type decodeEmbedEvent } from '../../../lib/transcript-bridge';

type PageEvent = ReturnType<typeof decodeEmbedEvent>;
export type WorkspaceState = Extract<NonNullable<PageEvent>, { type: 'workspace-state' }>;

/** The files the page has open for its chat, and the way to show them or the transcript. */
export function useTranscriptWorkspace(web: RefObject<WebView<unknown> | null>, document: string, generation: string) {
  const [state, setState] = useState<WorkspaceState | null>(null);
  useEffect(() => setState(null), [generation]);
  const show = useCallback(
    (chatId: string, open: boolean) =>
      web.current?.injectJavaScript(commandScript(document, { type: 'workspace', chatId, open })),
    [web, document],
  );
  const receive = useCallback((event: PageEvent) => {
    if (event?.type === 'workspace-state') setState(event);
  }, []);
  return { state, show, receive };
}
