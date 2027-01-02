import { type RefObject, useCallback, useContext, useLayoutEffect, useRef } from 'react';
import type { ArtifactPreviewDataMessage } from '@qlan-ro/mainframe-types';
import { registerPageClose } from '@/store/artifact-tab';
import { PageOwner } from './tab-context';

type PageData = ArtifactPreviewDataMessage['data'];

function saveQueue(save: (data: PageData) => Promise<void>, onFailure: (error: unknown) => void) {
  let waiting: PageData | undefined;
  let failed: PageData | undefined;
  let running: Promise<void> | undefined;
  async function drain() {
    while (waiting) {
      const data: PageData = { ...failed, ...waiting };
      waiting = undefined;
      try {
        await save(data);
        failed = undefined;
      } catch (error) {
        failed = data;
        onFailure(error);
      }
    }
    running = undefined;
  }
  return {
    add(data: PageData) {
      waiting = { ...waiting, ...data };
      running ??= drain();
    },
    done: () => running,
  };
}

function closePage(host: Window) {
  return new Promise<void>((resolve) => {
    function finish() {
      clearTimeout(timer);
      window.removeEventListener('message', receive);
      resolve();
    }
    function receive({ source, data }: MessageEvent) {
      if (source === host && data?.type === 'mainframe-preview-closed') finish();
    }
    const timer = setTimeout(finish, 2000);
    window.addEventListener('message', receive);
    host.postMessage('mainframe-preview-close', '*');
  });
}

export function useSavedPageData(
  frame: RefObject<HTMLIFrameElement | null>,
  save: (data: PageData) => Promise<void>,
  onFailure: (error: unknown) => void,
  enabled: boolean,
) {
  const owner = useContext(PageOwner);
  const saved = useRef<() => Promise<void> | undefined>(undefined);
  useLayoutEffect(() => {
    const queue = saveQueue(save, onFailure);
    function receive({ source, data }: MessageEvent<Partial<ArtifactPreviewDataMessage> | null>) {
      if (!source || source !== frame.current?.contentWindow) return;
      if (data?.type === 'mainframe-preview-data' && data.data) queue.add(data.data);
    }
    let closing: Promise<void> | undefined;
    const finish = async () => {
      const host = frame.current?.contentWindow;
      if (enabled && host) await closePage(host);
      await queue.done();
    };
    const stop = () => (closing ??= finish());
    saved.current = queue.done;
    const unregister = enabled && owner ? registerPageClose(owner, stop) : undefined;
    window.addEventListener('message', receive);
    return () => {
      window.removeEventListener('message', receive);
      unregister?.();
    };
  }, [enabled, frame, owner, save, onFailure]);
  return useCallback(async () => saved.current?.(), []);
}
