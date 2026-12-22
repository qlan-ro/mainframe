import { useEffect, useState } from 'react';
import type { HtmlPreviewStatus } from '@qlan-ro/mainframe-types';
import { getHtmlPreviewStatus } from '@/lib/api/html-previews';
import { daemonWs } from '@/lib/daemon/ws-client';
import { fileOpenPaths, type FileBases } from '@/lib/files/file-ref';

const OFF: HtmlPreviewStatus = { enabled: false, live: null };

/** Whether HTML files show in the chat, and the one its agent is writing. Undefined until the daemon answers. */
export function useHtmlPreviewStatus(chatId: string | undefined): HtmlPreviewStatus | undefined {
  const [known, setKnown] = useState<{ chatId: string; status: HtmlPreviewStatus }>();
  useEffect(() => {
    if (!chatId) return;
    let latest: AbortController | undefined;
    const refresh = () => {
      latest?.abort();
      const { signal } = (latest = new AbortController());
      void getHtmlPreviewStatus(chatId, signal).then(
        (status) => !signal.aborted && setKnown({ chatId, status }),
        () => !signal.aborted && setKnown((last) => (last?.chatId === chatId ? last : { chatId, status: OFF })),
      );
    };
    const unsubscribe = daemonWs.onEvent((event) => {
      if (
        event.type === 'connection.ready' ||
        (event.type === 'chat.html_previews_changed' && (event.chatId ?? chatId) === chatId)
      )
        refresh();
    });
    refresh();
    return () => {
      unsubscribe();
      latest?.abort();
    };
  }, [chatId]);
  if (!chatId) return OFF;
  return known?.chatId === chatId ? known.status : undefined;
}

/** The call writing the file a tab has open, if one is. */
export function callWriting(live: HtmlPreviewStatus['live'], path: string, bases: FileBases): string | undefined {
  if (!live?.path) return undefined;
  const written = fileOpenPaths(live.path, bases);
  return [live.path, written.path, written.alternatePath].includes(path) ? live.toolCallId : undefined;
}
