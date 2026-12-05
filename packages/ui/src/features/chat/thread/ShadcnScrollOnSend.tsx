import { useLayoutEffect } from 'react';
import { useMessageScroller } from '@shadcn/react/message-scroller';
import { onUserSent } from '../controller/user-sent';

export function ShadcnScrollOnSend({ threadId }: { threadId: string | null }) {
  const { scrollToEnd } = useMessageScroller();
  useLayoutEffect(() => {
    if (threadId == null) return;
    let frame = 0;
    const unsubscribe = onUserSent(threadId, () => {
      cancelAnimationFrame(frame);
      // The send event can precede the optimistic prompt's DOM commit.
      frame = requestAnimationFrame(() => scrollToEnd({ behavior: 'instant' }));
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, [threadId, scrollToEnd]);
  return null;
}
