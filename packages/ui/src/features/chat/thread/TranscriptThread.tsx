import { useContext, useRef, type ComponentType, type ReactNode, type RefObject } from 'react';
import { ThreadPrimitive } from '@assistant-ui/react';
import { ThreadComposerProvider } from '../composer/thread-composer';
import { SkillsProvider } from '@/features/skills/use-chat-skills';
import { RootTranscriptScope } from '../messages/turn/transcript-scope';
import { ChatThreadViewport } from './ChatThreadViewport';
import { ThreadComposerContext, type ThreadComposer } from './thread-composer-context';
import { VisitContext } from '@/lib/ui/put-away';
import '../transcript.css';

export type ChatThreadVariant = 'main' | 'side';

export interface TranscriptThreadProps {
  emptyState?: ReactNode;
  header?: ReactNode;
  variant?: ChatThreadVariant;
}

/** The transcript without any composer: the phone embed renders this, with its composer native. */
export function TranscriptThread({
  emptyState,
  header,
  variant = 'main',
  composer = null,
  SelectionToolbar,
}: TranscriptThreadProps & {
  composer?: ThreadComposer | null;
  SelectionToolbar?: ComponentType<{ scopeRef: RefObject<HTMLDivElement | null> }>;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const visit = useContext(VisitContext);
  return (
    <ThreadComposerProvider>
      <SkillsProvider>
        <RootTranscriptScope>
          <ThreadPrimitive.Root
            ref={rootRef}
            data-testid="chat-thread"
            className="flex h-full flex-col overflow-hidden bg-background text-foreground"
          >
            {header}
            <ThreadComposerContext.Provider value={composer}>
              <ChatThreadViewport emptyState={emptyState} variant={variant} />
            </ThreadComposerContext.Provider>
            {SelectionToolbar && visit && <SelectionToolbar key={visit.count} scopeRef={rootRef} />}
          </ThreadPrimitive.Root>
        </RootTranscriptScope>
      </SkillsProvider>
    </ThreadComposerProvider>
  );
}
