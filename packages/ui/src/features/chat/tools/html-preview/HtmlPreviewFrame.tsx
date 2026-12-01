/**
 * The running preview (todo #437): the agent's page in a sandboxed frame at a
 * fixed height that the row, not the page, controls. The page scrolls inside
 * its frame and is clipped to it. Leaving the screen unmounts it.
 */
import { useEffect, useRef } from 'react';
import { previewDocument, PREVIEW_ALLOW, PREVIEW_SANDBOX } from './preview-document';

export const PREVIEW_HEIGHT = { collapsed: 320, expanded: 640 } as const;

/** Calls `onLeave` (keep it stable) once the frame has been seen and then scrolled fully out of view. */
function useLeaveScreen(onLeave: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    let seen = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) seen = true;
      else if (seen) onLeave();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [onLeave]);
  return ref;
}

export function HtmlPreviewFrame({
  html,
  title,
  expanded,
  testId,
  onLeave,
}: {
  html: string;
  title: string;
  expanded: boolean;
  testId: string;
  onLeave: () => void;
}) {
  const ref = useLeaveScreen(onLeave);
  return (
    <div
      ref={ref}
      className="overflow-hidden rounded-[8px] border border-border bg-white"
      style={{ height: expanded ? PREVIEW_HEIGHT.expanded : PREVIEW_HEIGHT.collapsed }}
    >
      <iframe
        data-testid={testId}
        title={title}
        sandbox={PREVIEW_SANDBOX}
        allow={PREVIEW_ALLOW}
        referrerPolicy="no-referrer"
        srcDoc={previewDocument(html)}
        className="block size-full border-0"
      />
    </div>
  );
}
