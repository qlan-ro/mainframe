import { type RefObject, useCallback, useContext, useLayoutEffect, useRef } from 'react';
import type { ArtifactPreviewDataMessage } from '@qlan-ro/mainframe-types';
import { useIsConnected } from '@/app/ConnectionStatusContext';
import { requestConfirm } from '@/lib/confirm-bridge';
import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import { registerPageClose } from '@/store/artifact-tab';
import { PageOwner } from './tab-context';

type PageData = ArtifactPreviewDataMessage['data'];
type Save = (data: PageData) => Promise<void>;

function rejectedSize(error: unknown) {
  return error && typeof error === 'object' && 'status' in error && (error.status === 400 || error.status === 413);
}

async function saveSmaller(data: PageData, write: Save) {
  const entries = Object.entries(data);
  if (entries.length < 2) return data;
  const encoder = new TextEncoder();
  let largest = '';
  let size = -1;
  for (const [key, value] of entries) {
    if (value === null) continue;
    const bytes = encoder.encode(JSON.stringify([key, value])).length;
    if (bytes > size) {
      largest = key;
      size = bytes;
    }
  }
  if (size < 0) return data;
  const rest = { ...data };
  delete rest[largest];
  await write(rest);
  return { [largest]: data[largest]! };
}

function saveQueue(save: Save, onFailure: (error: unknown) => void) {
  let waiting: PageData | undefined;
  let failed: PageData | undefined;
  let running: Promise<void> | undefined;
  const current = sameWorkerCheck();
  async function write(data: PageData) {
    if (!current()) throw new Error('The worker changed.');
    await save(data);
  }
  async function drain() {
    while (waiting) {
      const data: PageData = { ...failed, ...waiting };
      waiting = undefined;
      try {
        await write(data);
        failed = undefined;
      } catch (error) {
        failed = data;
        if (rejectedSize(error)) {
          try {
            failed = await saveSmaller(data, write);
          } catch (next) {
            error = next;
          }
        }
        onFailure(error);
      }
    }
    running = undefined;
  }
  function add(data: PageData) {
    waiting = { ...waiting, ...data };
    running ??= drain();
  }
  return {
    add,
    async retry() {
      await running;
      if (failed && !running) add({});
      await running;
      return !failed && !running;
    },
  };
}

function closePage(host: Window) {
  return new Promise<boolean>((resolve) => {
    function finish(closed: boolean) {
      clearTimeout(timer);
      window.removeEventListener('message', receive);
      resolve(closed);
    }
    function receive({ source, data }: MessageEvent) {
      if (source === host && data?.type === 'mainframe-preview-closed') finish(true);
    }
    const timer = setTimeout(() => finish(false), 2000);
    window.addEventListener('message', receive);
    host.postMessage('mainframe-preview-close', '*');
  });
}

async function flush(retry: () => Promise<boolean>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), 2000);
  });
  return Promise.race([retry(), timeout]).finally(() => clearTimeout(timer));
}

function pageCloser(
  frame: RefObject<HTMLIFrameElement | null>,
  started: RefObject<Window | null>,
  retry: () => Promise<boolean>,
) {
  let closing: Promise<boolean> | undefined;
  async function finish() {
    const host = frame.current?.contentWindow;
    const closed = !host || started.current !== host || (await closePage(host));
    const saved = await flush(retry);
    if (frame.current?.contentWindow !== host) return false;
    if (closed && saved) return true;
    const discard = await requestConfirm({
      title: 'Leave without saving?',
      body: 'This page couldn’t confirm its last save. You may lose recent changes.',
      confirmLabel: 'Leave anyway',
      cancelLabel: 'Stay',
      destructive: true,
    });
    if (!discard && host && started.current === host && host === frame.current?.contentWindow)
      host.postMessage('mainframe-preview-resume', '*');
    return discard;
  }
  return () =>
    (closing ??= finish().finally(() => {
      closing = undefined;
    }));
}

export function useSavedPageData(
  frame: RefObject<HTMLIFrameElement | null>,
  save: Save,
  onFailure: (error: unknown) => void,
  enabled: boolean,
  src?: string,
) {
  const owner = useContext(PageOwner);
  const started = useRef<Window | null>(null);
  const retry = useRef<() => Promise<boolean>>(undefined);
  const connected = useIsConnected();
  useLayoutEffect(() => {
    const queue = saveQueue(save, onFailure);
    retry.current = queue.retry;
    function receive({
      source,
      data,
    }: MessageEvent<Partial<ArtifactPreviewDataMessage> | { type: 'mainframe-preview-ready' } | null>) {
      if (!source || source !== frame.current?.contentWindow) return;
      if (data?.type === 'mainframe-preview-ready' || data?.type === 'mainframe-preview-data')
        started.current = frame.current.contentWindow;
      if (data?.type === 'mainframe-preview-data' && data.data) queue.add(data.data);
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [enabled, frame, save, onFailure]);
  useLayoutEffect(() => {
    if (enabled && owner && retry.current) return registerPageClose(owner, pageCloser(frame, started, retry.current));
  }, [enabled, owner, src, frame, save, onFailure]);
  useLayoutEffect(() => {
    if (connected && enabled) void retry.current?.();
  }, [connected, enabled]);
  return useCallback(() => retry.current && flush(retry.current), []);
}
