import { useRef, type ReactNode } from 'react';
import { ThreadPrimitive } from '@assistant-ui/react';
import { ChatSelectionToolbar } from './ChatSelectionToolbar';
import { ComposerEditProvider } from '../composer/edit/composer-edit-context';
import { ThreadComposerProvider } from '../composer/thread-composer';
import { SkillsProvider } from '@/features/skills/use-chat-skills';
import { RootTranscriptScope } from '../messages/turn/transcript-scope';
import { ChatThreadViewport } from './ChatThreadViewport';
import { useActiveThreadId } from '../runtime/use-active-thread-id';
import '../transcript.css';

import { NativeComposerContext } from './native-composer-context';

export type ChatThreadVariant = 'main' | 'side';
export function ChatThread({
  emptyState,
  header,
  variant = 'main',
  nativeComposer = false,
}: { emptyState?: ReactNode; header?: ReactNode; variant?: ChatThreadVariant; nativeComposer?: boolean } = {}) {
  const scope = useActiveThreadId();
  const rootRef = useRef<HTMLDivElement>(null);
  return (
    <ThreadComposerProvider>
      <ComposerEditProvider scope={scope}>
        <SkillsProvider>
          <RootTranscriptScope>
            <ThreadPrimitive.Root
              ref={rootRef}
              data-testid="chat-thread"
              className="flex h-full flex-col overflow-hidden bg-background text-foreground"
            >
              {header}
              <NativeComposerContext.Provider value={nativeComposer}>
                <ChatThreadViewport emptyState={emptyState} variant={variant} />
              </NativeComposerContext.Provider>
              {!nativeComposer && <ChatSelectionToolbar scopeRef={rootRef} />}
            </ThreadPrimitive.Root>
          </RootTranscriptScope>
        </SkillsProvider>
      </ComposerEditProvider>
    </ThreadComposerProvider>
  );
}
