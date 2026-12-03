import { MessageScroller, useMessageScroller, useMessageScrollerScrollable } from '@shadcn/react/message-scroller';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { useSideAwareThreadId } from '@/features/side-chat/side-chat-scope';
import { useChatExtras } from '../runtime/chat-extras';
import { useAwayFromTail } from '../runtime/use-away-from-tail';
import { ShadcnScrollOnSend } from './ShadcnScrollOnSend';
import { TranscriptFrame, type TranscriptFrameProps } from './OwnedChatThreadViewport';
import { createFlag, createOwnerState } from './scroll-owner-state';
import { registerTraceOwner } from './scroll-owner-trace';

export function ShadcnChatThreadViewport(props: TranscriptFrameProps) {
  const threadId = useSideAwareThreadId();
  const away = useAwayFromTail();
  return (
    <MessageScroller.Provider key={threadId} autoScroll={!away} defaultScrollPosition={away ? 'start' : 'end'}>
      <ShadcnScrollOnSend threadId={away ? null : threadId} />
      <ShadcnTranscript {...props} away={away} />
    </MessageScroller.Provider>
  );
}

function ShadcnTranscript({ away, ...props }: TranscriptFrameProps & { away: boolean }) {
  const { scrollToEnd, scrollToStart } = useMessageScroller();
  const { end } = useMessageScrollerScrollable();
  const chatId = useChatExtras()?.state.chatId;
  const focused = useAuiState((s) => s.threads?.mainThreadId === s.threadListItem?.id);
  const findOwner = focused && props.variant === 'main';
  const viewportElement = useRef<HTMLDivElement | null>(null);
  const [viewport, attach] = useState<HTMLDivElement | null>(null);
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const setViewport = useCallback((element: HTMLDivElement | null) => {
    viewportElement.current = element;
    attach(element);
  }, []);
  const pinned = useMemo(() => createFlag(), []);
  const trace = useRef(createOwnerState(true, false));
  useLayoutEffect(() => {
    pinned.set(!away && !end);
    trace.current.following = pinned.get();
  }, [away, end, pinned]);
  useEffect(() => {
    if (!viewport || !content) return;
    const state = trace.current;
    const unregister = registerTraceOwner(viewport, content, state, footer);
    const record = () => state.trace?.note('scroll');
    viewport.addEventListener('scroll', record, { passive: true });
    return () => {
      viewport.removeEventListener('scroll', record);
      unregister();
    };
  }, [viewport, content, footer]);
  const wasAway = useRef(away);
  useLayoutEffect(() => {
    if (away !== wasAway.current) (away ? scrollToStart : scrollToEnd)({ behavior: 'instant' });
    wasAway.current = away;
  }, [away, scrollToEnd, scrollToStart]);
  const controller = useMemo(
    () => ({
      owned: true,
      shadcn: true,
      viewport,
      viewportElement,
      chatId,
      findOwner,
      pinned,
      isFollowing: pinned.get,
      beginInteraction: () => () => undefined,
    }),
    [viewport, chatId, findOwner, pinned],
  );
  const owner = {
    controller,
    setViewport,
    setContent,
    setFooter,
    isPinned: pinned.get,
    subscribePinned: pinned.subscribe,
    pinToBottom: () => scrollToEnd({ behavior: 'instant' }),
  };
  return <TranscriptFrame {...props} owner={owner} />;
}
