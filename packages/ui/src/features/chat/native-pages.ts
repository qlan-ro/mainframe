/** Pages that open over the phone's transcript. The app draws their bar and footer, so each one says what goes there. */
import { createContext, useContext, useEffect, useId, useRef } from 'react';
import { create } from 'zustand';

export interface NativePage {
  kind: 'file' | 'picture' | 'agent';
  title: string;
  working?: boolean;
  /** Present while it can be stopped alone. */
  stop?: { busy: boolean; run: () => void };
  dismiss: () => void;
}

interface OpenPage extends NativePage {
  id: string;
}

export const useNativePages = create<{ pages: readonly OpenPage[] }>(() => ({ pages: [] }));

/** Whether the app draws the bar. A shared bot's page has no such host, so its pages draw their own. */
export const NativePageHost = createContext(false);

/** Puts the calling page on top for as long as it is mounted. */
export function useNativePage(page: NativePage) {
  const hosted = useContext(NativePageHost);
  const id = useId();
  const latest = useRef(page);
  useEffect(() => {
    latest.current = page;
  });
  const { kind, title, working = false } = page;
  const stoppable = page.stop !== undefined;
  const busy = page.stop?.busy === true;
  useEffect(() => {
    if (!hosted) return;
    const open: OpenPage = {
      id,
      kind,
      title,
      working,
      ...(stoppable && { stop: { busy, run: () => latest.current.stop?.run() } }),
      dismiss: () => latest.current.dismiss(),
    };
    useNativePages.setState(({ pages }) => ({
      pages: pages.some((other) => other.id === id)
        ? pages.map((other) => (other.id === id ? open : other))
        : [...pages, open],
    }));
  }, [hosted, id, kind, title, working, stoppable, busy]);
  useEffect(
    () => () => useNativePages.setState(({ pages }) => ({ pages: pages.filter((other) => other.id !== id) })),
    [id],
  );
}
