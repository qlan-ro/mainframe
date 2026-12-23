import { type RefObject, useCallback, useEffect, useRef } from 'react';
import type { ArtifactPreviewDataMessage } from '@qlan-ro/mainframe-types';

type PageData = ArtifactPreviewDataMessage['data'];

/**
 * Passes on what the page in `frame` saves. One request runs at a time and only the latest data
 * waits, so a page that saves in a loop can't flood the worker.
 */
export function useSavedPageData(
  frame: RefObject<HTMLIFrameElement | null>,
  save: (data: PageData) => Promise<void>,
  onFailure: (error: unknown) => void,
) {
  const waiting = useRef<PageData>(undefined);
  const running = useRef<Promise<void>>(undefined);
  useEffect(() => {
    async function drain() {
      while (waiting.current) {
        const data = waiting.current;
        waiting.current = undefined;
        await save(data).catch(onFailure);
      }
      running.current = undefined;
    }
    function receive({ source, data }: MessageEvent<Partial<ArtifactPreviewDataMessage> | null>) {
      if (!source || source !== frame.current?.contentWindow) return;
      if (data?.type !== 'mainframe-preview-data' || !data.data) return;
      waiting.current = data.data;
      running.current ??= drain();
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [frame, save, onFailure]);
  /** Settles once everything the page saved so far was sent. */
  return useCallback(async () => running.current, []);
}
