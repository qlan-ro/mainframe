import { MessageScroller } from '@shadcn/react/message-scroller';
import { EarlierMessages } from './EarlierMessages';
import { LaterMessages } from './LaterMessages';
import { useTrimAtTail } from './use-trim-at-tail';
import { useCallback, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { useThreadMessagesSelector } from '../view-model/message-data';
import { useUiPrefs } from '@/store/ui-prefs';
import { useSideAwareThreadId } from '@/features/side-chat/side-chat-scope';
import { TurnTranscript } from '../messages/turn/TurnTranscript';
import { isTurnOpen, useChatExtras } from '../runtime/chat-extras';
import { useAwayFromTail } from '../runtime/use-away-from-tail';
import { ContextNotPreservedNotice } from './ContextNotPreservedNotice';
import { TranscriptEdgeFades } from './TranscriptEdgeFades';
import { DecidedWithoutYou } from '../messages/DecidedWithoutYou';
import { ThreadFooter } from './ThreadFooter';
import { useElementHeight } from './use-element-height';
import { useScrollOwner } from './use-scroll-owner';
import { TranscriptScrollToBottom } from './TranscriptScrollToBottom';
import { TranscriptCover, useTranscriptCovered } from './transcript-cover';
import { TranscriptScrollProvider } from './transcript-scroll-context';
import { TRANSCRIPT_WIDTH_VAR, TranscriptWidthHandle } from './TranscriptWidthHandle';
import { ChatThreadLoadingSpinner, LoadErrorBanner } from './ChatThreadIndicators';
import type { ChatThreadVariant } from './TranscriptThread';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';

/** In a window around a jump target the bottom is not the live tail: the button always takes the reader there. */
const NEVER_PINNED = () => false;

type TranscriptFrameProps = { emptyState?: ReactNode; variant: ChatThreadVariant };

export function OwnedChatThreadViewport({ shadcn, ...props }: TranscriptFrameProps & { shadcn: boolean }) {
  const threadId = useSideAwareThreadId();
  const chatId = useChatExtras()?.state.chatId;
  const away = useAwayFromTail();
  const focused = useAuiState((s) => s.threads?.mainThreadId === s.threadListItem?.id);
  const owner = useScrollOwner(threadId, chatId, { findOwner: focused && props.variant === 'main', away, shadcn });
  const frame = <TranscriptFrame owner={owner} {...props} />;
  if (!shadcn) return frame;
  return (
    <MessageScroller.Provider key={threadId} autoScroll={false} defaultScrollPosition={away ? 'start' : 'end'}>
      {frame}
    </MessageScroller.Provider>
  );
}

type FrameOwner = ReturnType<typeof useScrollOwner>;

function TranscriptFrame({ owner, emptyState, variant }: TranscriptFrameProps & { owner: FrameOwner }) {
  const { controller, setViewport, setContent, setFooter, isPinned, subscribePinned, pinToBottom } = owner;
  const shadcn = controller.shadcn === true;
  const Root = shadcn ? MessageScroller.Root : 'div';
  const Viewport = shadcn ? MessageScroller.Viewport : 'div';
  const threadId = useSideAwareThreadId();
  const readOnly = useAuiState((s) => (s.threadListItem?.custom as SessionCustom | undefined)?.delegation != null);
  const extras = useChatExtras();
  const chatId = extras?.state.chatId;
  const away = useAwayFromTail();
  const covered = useTranscriptCovered();
  useTrimAtTail(owner, extras?.trimToNewestPage, away, extras !== undefined && isTurnOpen(extras.state));
  const [footerEl, setFooterEl] = useState<HTMLDivElement | null>(null);
  const footerHeight = useElementHeight(footerEl);
  const [overlayHost, setOverlayHost] = useState<HTMLDivElement | null>(null);
  const messageCount = useThreadMessagesSelector((messages) => messages.length);
  const rootRef = useRef<HTMLDivElement>(null);
  const transcriptWidth = useUiPrefs((s) => s.transcriptWidth);
  const footerRef = useCallback(
    (node: HTMLDivElement | null) => {
      setFooterEl(node);
      setFooter(node);
    },
    [setFooter],
  );
  return (
    <TranscriptScrollProvider value={controller}>
      {/* WebKit loses scroll offsets when size containment is on the scroller itself. */}
      <div
        ref={rootRef}
        style={{ [TRANSCRIPT_WIDTH_VAR]: `${transcriptWidth}px` } as CSSProperties}
        className="relative flex min-h-0 flex-1 flex-col [container-type:size]"
      >
        <Root className="relative flex min-h-0 flex-1 flex-col">
          <Viewport
            ref={setViewport}
            inert={covered}
            {...(shadcn && { preserveScrollOnPrepend: false })}
            data-transcript-scroller={shadcn ? 'shadcn' : 'plain'}
            data-testid="chat-thread-viewport"
            data-mf-chat-thread
            data-mf-chat-id={chatId}
            data-scrollbar="none"
            tabIndex={-1}
            className="relative flex min-h-0 flex-1 flex-col overflow-y-auto"
          >
            <ChatThreadLoadingSpinner />
            <div
              ref={setContent}
              className={`relative mx-auto w-[calc(100%-0.5rem)] max-w-(--mf-transcript-width) flex-1 px-5 pt-(--mf-edge-fade-size) ${shadcn ? '' : 'pb-(--mf-edge-fade-size)'}`}
            >
              <TranscriptWidthHandle side="left" rootRef={rootRef} />
              <TranscriptWidthHandle side="right" rootRef={rootRef} />
              <LoadErrorBanner />
              {variant !== 'side' && <ContextNotPreservedNotice />}
              {messageCount === 0 && emptyState != null ? emptyState : null}
              <EarlierMessages />
              <TurnTranscript key={threadId ?? ''} />
              <LaterMessages />
              <DecidedWithoutYou />
            </div>
          </Viewport>
          <TranscriptEdgeFades />
          <TranscriptCover />
        </Root>
        <ThreadFooter variant={variant} readOnly={readOnly} footerRef={footerRef} sticky={false} />
        <div ref={setOverlayHost} className="pointer-events-none absolute inset-0" />
        <TranscriptScrollToBottom
          host={covered ? null : overlayHost}
          footerHeight={footerHeight}
          isPinned={away ? NEVER_PINNED : isPinned}
          subscribePinned={subscribePinned}
          onPin={away && extras?.returnToTail ? extras.returnToTail : pinToBottom}
        />
      </div>
    </TranscriptScrollProvider>
  );
}
