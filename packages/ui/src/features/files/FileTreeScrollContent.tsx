import { useContext, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { useScrollRegion } from '@/features/shared/SidebarScrollRegion';
import { fileTreeMemoryAt, useFileTreeMemory } from '@/store/file-tree-memory';
import { FileTreeMemoryRoot } from './use-file-tree-memory';

export function FileTreeScrollContent({
  children,
  scrollReset,
}: {
  children: ReactNode;
  scrollReset: RefObject<number>;
}) {
  const viewport = useScrollRegion();
  const content = useRef<HTMLDivElement>(null);
  const root = useContext(FileTreeMemoryRoot);

  useLayoutEffect(() => {
    if (!viewport || !content.current || root === undefined) return;
    const generation = scrollReset.current;
    return rememberScroll(viewport, content.current, root, () => scrollReset.current === generation);
  }, [root, viewport, scrollReset]);

  return (
    <div ref={content} className="px-1.5 pb-2">
      {children}
    </div>
  );
}

function batchScroll(root: string, isCurrent: () => boolean) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest: number;
  const flush = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    if (!isCurrent()) return;
    useFileTreeMemory
      .getState()
      .update(root, (previous) => (previous.scrollTop === latest ? previous : { ...previous, scrollTop: latest }));
  };
  return {
    save(scrollTop: number) {
      latest = scrollTop;
      timer ??= setTimeout(flush, 150);
    },
    flush,
  };
}

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

function rememberScroll(viewport: HTMLDivElement, content: HTMLDivElement, root: string, isCurrent: () => boolean) {
  const saved = fileTreeMemoryAt(useFileTreeMemory.getState().roots, root)?.scrollTop ?? 0;
  const batch = batchScroll(root, isCurrent);
  let pending = saved > 0;
  const stop = () => {
    pending = false;
    resize.disconnect();
    listings.disconnect();
  };
  const restore = () => {
    if (!pending || !viewport.clientHeight || content.querySelector('[data-listing-pending]')) return;
    stop();
    viewport.scrollTop = Math.min(saved, Math.max(0, viewport.scrollHeight - viewport.clientHeight));
    batch.save(viewport.scrollTop);
  };
  const resize = new ResizeObserver(restore);
  const listings = new MutationObserver(restore);
  if (pending) {
    resize.observe(viewport);
    listings.observe(content, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-listing-pending'],
    });
    restore();
  }
  const save = () => {
    if (!pending) batch.save(viewport.scrollTop);
  };
  viewport.addEventListener('scroll', save, { passive: true });
  viewport.addEventListener('wheel', stop, { passive: true });
  viewport.addEventListener('pointerdown', stop);
  const takeOverOnKey = (event: KeyboardEvent) => {
    const activatesRow = event.key === 'Enter' && event.target instanceof HTMLButtonElement;
    if (!event.defaultPrevented && (SCROLL_KEYS.has(event.key) || activatesRow)) stop();
  };
  viewport.addEventListener('keydown', takeOverOnKey);
  window.addEventListener('pagehide', batch.flush);
  return () => {
    stop();
    batch.flush();
    viewport.removeEventListener('scroll', save);
    viewport.removeEventListener('wheel', stop);
    viewport.removeEventListener('pointerdown', stop);
    viewport.removeEventListener('keydown', takeOverOnKey);
    window.removeEventListener('pagehide', batch.flush);
  };
}
