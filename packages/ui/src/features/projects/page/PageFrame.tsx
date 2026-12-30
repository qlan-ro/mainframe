import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { SplitDivider } from '@/components/ui/split-divider';
import { onUserSent } from '@/features/chat/controller/user-sent';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { TRANSCRIPT_WIDTH_VAR } from '@/features/chat/thread/TranscriptWidthHandle';
import { useFloatingDismiss } from '@/lib/use-floating-dismiss';
import { cn } from '@/lib/utils';
import { MIN_HALF, usePageSplit } from '@/store/page-split';
import { useUiPrefs } from '@/store/ui-prefs';

interface Props {
  conversation: string;
  overview: ReactNode;
  children: ReactNode;
}

function usePageWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const page = ref.current;
    if (!page) return;
    const update = (next: number) => {
      // Hidden behind the project's settings.
      if (next === 0) return;
      setWidth(next);
      usePageSplit.getState().measure(next > 2 * MIN_HALF);
    };
    update(page.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => entry && update(entry.contentRect.width));
    observer.observe(page);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

/** What takes the person to the conversation sends the Overview away from over it. */
function useOverviewLeaves(conversation: string) {
  const close = usePageSplit((s) => s.close);
  const finding = useFindInChatStore((s) => s.isOpen);
  useEffect(() => {
    if (finding) close();
  }, [finding, close]);
  useEffect(() => {
    const stop = onUserSent(conversation, close);
    return () => {
      stop();
      close();
    };
  }, [conversation, close]);
}

/** Home or a project: its Overview on the left, the chat with its coordinator on the right. Where both don't fit, the Overview slides over the chat. */
export function PageFrame({ conversation, overview, children }: Props) {
  const { ref, width } = usePageWidth();
  const overviewRef = useRef<HTMLDivElement>(null);
  const { chatWidth, fits, open, setChatWidth, close } = usePageSplit();
  const transcriptWidth = useUiPrefs((s) => s.transcriptWidth);
  useOverviewLeaves(conversation);
  useFloatingDismiss({ ref: overviewRef, floating: open, toggle: '[data-overview-toggle]', dismiss: close });
  const chat = Math.max(MIN_HALF, Math.min(chatWidth, width - MIN_HALF - 1));
  return (
    <div ref={ref} className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <div
        ref={overviewRef}
        id="page-overview"
        inert={!fits && !open}
        style={{ [TRANSCRIPT_WIDTH_VAR]: `${transcriptWidth}px` } as CSSProperties}
        className={cn(
          'min-w-0 bg-background',
          fits
            ? 'flex-1'
            : 'absolute inset-y-0 left-0 z-30 w-[min(26rem,calc(100%-3rem))] border-r border-(--pane-line) transition-[translate,visibility] duration-200 ease-out motion-reduce:transition-none',
          !fits && (open ? 'shadow-mf-pop' : 'invisible -translate-x-full'),
        )}
      >
        {overview}
      </div>
      {fits && (
        <SplitDivider
          label="Resize the chat"
          testId="page-divider"
          containerRef={ref}
          frac={width ? 1 - chat / width : 0.5}
          minLeft={MIN_HALF}
          minRight={MIN_HALF}
          onFrac={(frac) => setChatWidth(Math.round((1 - frac) * width))}
        />
      )}
      <div
        style={fits ? { width: chat } : undefined}
        className={cn('flex min-h-0 min-w-0 flex-col', fits ? 'shrink-0' : 'flex-1')}
      >
        {children}
      </div>
    </div>
  );
}
