/**
 * The running preview (todo #437): a slot at a fixed height that the row, not
 * the page, controls. The page itself runs in the isolated renderer, a native
 * view kept over the slot (`use-isolated-renderer.ts`); it scrolls inside its
 * own view and is clipped to the transcript. It opens only once the slot is
 * on screen, and the slot unmounts as soon as it is fully out of view or
 * clipped away, including when it never came into view.
 */
import { useEffect, useRef, useState } from 'react';
import { previewDocument } from './preview-document';
import { useIsolatedRenderer } from './use-isolated-renderer';

export const PREVIEW_HEIGHT = { collapsed: 320, expanded: 640 } as const;

/** Some of the slot shows: an edge touching the transcript's edge intersects with no area, which shows nothing. */
const showsArea = (entry: IntersectionObserverEntry) =>
  entry.isIntersecting && entry.intersectionRect.width > 0 && entry.intersectionRect.height > 0;

/**
 * Whether the slot shows, and `onLeave` (keep it stable) whenever it doesn't.
 * The observer clips to every scrolling ancestor, so a slot scrolled out of the
 * transcript counts as gone. Without an observer the slot never counts as shown.
 */
function useOnScreen(onLeave: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry && showsArea(entry)) setVisible(true);
      else onLeave();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [onLeave]);
  return { ref, visible };
}

export function HtmlPreviewFrame({
  html,
  title,
  expanded,
  testId,
  onLeave,
  onOpenFailed,
}: {
  html: string;
  title: string;
  expanded: boolean;
  testId: string;
  onLeave: () => void;
  onOpenFailed: (message: string) => void;
}) {
  const { ref, visible } = useOnScreen(onLeave);
  useIsolatedRenderer(ref, previewDocument(html), { visible, onOpenFailed });
  return (
    <div
      ref={ref}
      data-testid={testId}
      role="region"
      aria-label={title}
      className="overflow-hidden rounded-[8px] border border-border bg-white"
      style={{ height: expanded ? PREVIEW_HEIGHT.expanded : PREVIEW_HEIGHT.collapsed }}
    />
  );
}
