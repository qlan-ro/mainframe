import type { Terminal, ITheme } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import { clearTerminalFocus } from './terminal-focus';

/** The dim line that ends the output of a program that is gone. */
export const PROCESS_EXITED = '\r\n\x1b[2m[process exited]\x1b[0m\r\n';

export interface CachedTerminal {
  wrapper: HTMLDivElement;
  term: Terminal;
  fitAddon: FitAddon;
  /** Disposables to run on disposeCachedTerminal — xterm listeners + PTY handle teardown. */
  disposers: Array<() => void>;
}

// Module-level cache: xterm instances survive component unmount so output is
// preserved across tab/session switches. Entries are removed only by
// disposeCachedTerminal() (tab close / pane close / Run toggle-off).
export const cache = new Map<string, CachedTerminal>();

let themeObserver: MutationObserver | undefined;

export function watchTerminalTheme(root: HTMLElement, readTerminalTheme: (root: HTMLElement) => ITheme): void {
  if (themeObserver) return;
  let dark = root.classList.contains('dark');
  themeObserver = new MutationObserver(() => {
    const nextDark = root.classList.contains('dark');
    if (nextDark === dark) return;
    dark = nextDark;
    const theme = readTerminalTheme(root);
    for (const { term } of cache.values()) term.options.theme = theme;
  });
  themeObserver.observe(root, { attributes: true, attributeFilter: ['class'] });
}

/** Read-only accessor (used by create-terminal + tests). */
export function getCachedTerminal(id: string): CachedTerminal | undefined {
  return cache.get(id);
}

/** Permanently destroy a cached terminal. Call on tab close — never on unmount. */
export function disposeCachedTerminal(id: string): void {
  const entry = cache.get(id);
  if (!entry) return;
  for (const d of entry.disposers) {
    try {
      d();
    } catch (err) {
      console.warn('[terminal-cache] disposer failed', err);
    }
  }
  entry.term.dispose();
  entry.wrapper.remove();
  cache.delete(id);
  if (!cache.size) {
    themeObserver?.disconnect();
    themeObserver = undefined;
  }
  clearTerminalFocus(id);
}
