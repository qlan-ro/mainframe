import { MessageScroller } from '@shadcn/react/message-scroller';
import type { ComponentPropsWithoutRef } from 'react';

function observeListHeight(wrapper: HTMLDivElement | null) {
  const list = wrapper?.firstElementChild;
  if (!wrapper || !list || typeof ResizeObserver === 'undefined') return;

  // A layout read mid-commit can clamp WebKit's scroll position while the old row is gone and the new one is incomplete.
  const observer = new ResizeObserver(([entry]) => {
    const size = entry?.borderBoxSize[0];
    if (size) wrapper.style.minHeight = `${size.blockSize}px`;
  });
  observer.observe(list, { box: 'border-box' });
  return () => observer.disconnect();
}

export function ShadcnTranscriptContent(props: ComponentPropsWithoutRef<typeof MessageScroller.Content>) {
  return (
    <div ref={observeListHeight}>
      <MessageScroller.Content {...props} />
    </div>
  );
}
