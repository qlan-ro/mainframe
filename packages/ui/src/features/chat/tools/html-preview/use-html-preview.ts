/**
 * One preview's life (todo #437): idle until the user runs it, then the
 * document (through the authenticated chat API) and the isolated renderer's
 * verdict, then the page in that renderer. Running again after a pause or a reopen starts
 * over: a preview keeps no state of its own between mounts.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { HtmlPreviewRef } from '@qlan-ro/mainframe-types';
import { getHtmlPreview } from '@/lib/api/html-previews';
import { ApiRequestError, apiBase } from '@/lib/api/http';
import { forgetIsolation, verifyIsolation } from './isolation-probe';

export type PreviewState =
  | { readonly status: 'idle'; readonly paused?: boolean }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly html: string }
  | {
      readonly status: 'unavailable';
      readonly reason: 'gone' | 'isolation' | 'error' | 'open';
      readonly detail?: string;
    };

async function load(
  chatId: string,
  toolCallId: string,
  ref: HtmlPreviewRef,
  signal: AbortSignal,
): Promise<PreviewState> {
  try {
    const [preview, isolation] = await Promise.all([
      getHtmlPreview(chatId, ref.previewId, toolCallId, signal),
      verifyIsolation(`${apiBase()}/health`),
    ]);
    if (!isolation.verified) return { status: 'unavailable', reason: 'isolation', detail: isolation.reason };
    return { status: 'ready', html: preview.html };
  } catch (err: unknown) {
    if (err instanceof ApiRequestError && err.status === 404) return { status: 'unavailable', reason: 'gone' };
    return { status: 'unavailable', reason: 'error', detail: err instanceof Error ? err.message : undefined };
  }
}

export function useHtmlPreview(chatId: string | undefined, toolCallId: string, ref: HtmlPreviewRef) {
  const [state, setState] = useState<PreviewState>({ status: 'idle' });
  const abort = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
  }, []);

  useEffect(() => cancel, [cancel]);

  const run = useCallback(() => {
    if (!chatId) {
      setState({ status: 'unavailable', reason: 'gone' });
      return;
    }
    cancel();
    const controller = new AbortController();
    abort.current = controller;
    setState({ status: 'loading' });
    void load(chatId, toolCallId, ref, controller.signal).then((next) => {
      if (!controller.signal.aborted) setState(next);
    });
  }, [cancel, chatId, toolCallId, ref]);

  /** Unmounts the page: the user stopped it, or it left the screen. */
  const stop = useCallback(
    (paused = false) => {
      cancel();
      setState({ status: 'idle', paused });
    },
    [cancel],
  );

  /** The host refused to open the page. Running again probes afresh. */
  const fail = useCallback(
    (detail: string) => {
      cancel();
      forgetIsolation();
      setState({ status: 'unavailable', reason: 'open', detail });
    },
    [cancel],
  );

  return { state, run, stop, fail };
}
