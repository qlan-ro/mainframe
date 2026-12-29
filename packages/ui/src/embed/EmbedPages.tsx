import { useEffect, type ReactNode } from 'react';
import type { z } from 'zod';
import type { embedPageCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { NativePageHost, useNativePages } from '@/features/chat/native-pages';
import { post } from './native-bridge';

export function applyPageCommand({ action }: z.output<typeof embedPageCommand>) {
  const { pages } = useNativePages.getState();
  if (action === 'close') for (const page of pages) page.dismiss();
  else if (action === 'stop') pages[pages.length - 1]?.stop?.run();
  else pages[pages.length - 1]?.dismiss();
}

/** Tells the app which page covers the transcript, so it draws that page's bar in place of the chat's. */
export function EmbedPages({ chatId, children }: { chatId: string; children: ReactNode }) {
  const pages = useNativePages((s) => s.pages);
  const top = pages[pages.length - 1];
  const from = pages[pages.length - 2]?.title;
  const { kind, title, working = false } = top ?? {};
  const stop = top?.stop && (top.stop.busy ? 'stopping' : 'ready');
  useEffect(() => {
    post({ type: 'page', chatId, page: kind && title !== undefined ? { kind, title, from, working, stop } : null });
  }, [chatId, kind, title, from, working, stop]);
  return <NativePageHost value>{children}</NativePageHost>;
}
