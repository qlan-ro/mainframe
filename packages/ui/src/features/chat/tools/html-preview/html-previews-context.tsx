/** What the open chat's transcript knows of HTML files: whether they render in it by themselves, the one being
 * written now, and the page a file opens on. */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { HtmlPreviewStatus } from '@qlan-ro/mainframe-types';
import { useAfterFirstPaint } from '@/lib/after-first-paint';
import { getHtmlPreviewStatus } from '@/lib/api/html-previews';
import { daemonWs } from '@/lib/daemon/ws-client';
import { isTouchTranscript } from '../../transcript-density';
import { useTranscriptScope } from '../../messages/turn/transcript-scope';
import { useOpenFile } from '../chat-tool-context';
import { HtmlPageDialog, type HtmlPage } from './HtmlPageDialog';
import { fileName } from './html-path';

const OFF: HtmlPreviewStatus = { enabled: false, live: null };

const Enabled = createContext(false);
const Live = createContext<HtmlPreviewStatus['live']>(null);
const OpenPage = createContext<((page: HtmlPage) => void) | null>(null);

export const useHtmlPreviewsEnabled = () => useContext(Enabled);
export const useLiveHtml = () => useContext(Live);
export const useOpenHtmlPage = () => useContext(OpenPage);

/** Opens an HTML file: in the workspace on the desktop, on a page over the transcript on the phone. */
export function useOpenHtmlFile(): (path: string) => void {
  // Read off the scope: a file link also renders where there is no chat runtime.
  const { chatId } = useTranscriptScope();
  const openPage = useOpenHtmlPage();
  const { openFile } = useOpenFile();
  return useCallback(
    (path) => {
      if (openPage && isTouchTranscript()) openPage({ chatId, path, title: fileName(path) });
      else openFile(path);
    },
    [chatId, openFile, openPage],
  );
}

function useStatus(chatId: string | undefined): HtmlPreviewStatus {
  const painted = useAfterFirstPaint();
  const [known, setKnown] = useState<{ chatId: string; status: HtmlPreviewStatus }>();
  useEffect(() => {
    if (!painted || !chatId) return;
    let latest: AbortController | undefined;
    const refresh = () => {
      latest?.abort();
      const { signal } = (latest = new AbortController());
      void getHtmlPreviewStatus(chatId, signal).then(
        (status) => {
          if (!signal.aborted) setKnown({ chatId, status });
        },
        // An older daemon has no such route: files stay links.
        () => undefined,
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
  }, [chatId, painted]);
  return known && known.chatId === chatId ? known.status : OFF;
}

export function HtmlPreviewsProvider({ children }: { children: ReactNode }) {
  const { enabled, live } = useStatus(useTranscriptScope().chatId);
  const [page, setPage] = useState<HtmlPage>();
  return (
    <Enabled.Provider value={enabled}>
      <Live.Provider value={live}>
        <OpenPage.Provider value={setPage}>
          {children}
          {page && <HtmlPageDialog page={page} onClose={() => setPage(undefined)} />}
        </OpenPage.Provider>
      </Live.Provider>
    </Enabled.Provider>
  );
}
