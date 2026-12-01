import { useContext, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useScrollRegion } from '@/features/shared/SidebarScrollRegion';
import { useFileTreeMemory } from '@/store/file-tree-memory';
import { FileTreeMemoryRoot } from './use-file-tree-memory';

export function FileTreeScrollContent({ children }: { children: ReactNode }) {
  const viewport = useScrollRegion();
  const content = useRef<HTMLDivElement>(null);
  const root = useContext(FileTreeMemoryRoot);

  useLayoutEffect(() => {
    if (!viewport || !content.current || root === undefined) return;
    return rememberScroll(viewport, content.current, root);
  }, [root, viewport]);

  return (
    <div ref={content} className="px-1.5 pb-2">
      {children}
    </div>
  );
}

function rememberScroll(viewport: HTMLDivElement, content: HTMLDivElement, root: string) {
  const { roots, update } = useFileTreeMemory.getState();
  const saved = roots.find(([key]) => key === root)?.[1].scrollTop ?? 0;
  let pending = saved > 0;
  const restore = () => {
    if (!pending || viewport.clientHeight === 0 || viewport.scrollHeight - viewport.clientHeight < saved) return;
    pending = false;
    viewport.scrollTop = saved;
  };
  const stop = () => {
    pending = false;
  };
  const save = () => {
    if (pending) return;
    const scrollTop = viewport.scrollTop;
    update(root, (previous) => (previous.scrollTop === scrollTop ? previous : { ...previous, scrollTop }));
  };
  const resize = new ResizeObserver(restore);
  resize.observe(content);
  resize.observe(viewport);
  restore();
  viewport.addEventListener('scroll', save, { passive: true });
  viewport.addEventListener('wheel', stop, { passive: true });
  viewport.addEventListener('pointerdown', stop);
  viewport.addEventListener('keydown', stop);
  return () => {
    resize.disconnect();
    viewport.removeEventListener('scroll', save);
    viewport.removeEventListener('wheel', stop);
    viewport.removeEventListener('pointerdown', stop);
    viewport.removeEventListener('keydown', stop);
  };
}
