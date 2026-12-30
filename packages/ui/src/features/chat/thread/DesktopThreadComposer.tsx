import { RestoreSession } from '@/features/sessions/RestoreSession';
import { EnvKeyCards, TaskEnvKeyCards } from '@/features/credentials/EnvKeyCards';
import { RefusedKeys } from '@/features/credentials/RefusedKeys';
import { SessionRequests } from '@/features/credentials/SessionRequests';
import { useContext } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { useSideAwareChatId, useSideAwareThreadId } from '@/features/side-chat/side-chat-scope';
import { useIsUnplaced } from '@/features/sessions/new-thread/unplaced-draft';
import { Composer } from '../composer/Composer';
import { SecondChat } from '../composer/second-chat';
import { BottomStrip } from '../composer/strips/BottomStrip';

import { AgentOutboxChip } from '../orchestration/AgentOutboxChip';
import { useChatExtras } from '../runtime/chat-extras';
import { DegradedChatCard } from './DegradedChatCard';
import type { ChatThreadVariant } from './TranscriptThread';

const useDirectoryMissing = (): boolean => useChatExtras()?.state.chatConfig?.directoryMissing ?? false;
function ThreadFooterInput({ variant }: { variant: ChatThreadVariant }) {
  const directoryMissing = useDirectoryMissing();
  const itemId = useSideAwareThreadId();
  // Run on holds Send until its project is settled, and what was typed stays in sight.
  const needsProject = useIsUnplaced(itemId);
  return (
    <>
      <DegradedChatCard />
      {!directoryMissing && <Composer variant={variant} needsProject={needsProject} />}
    </>
  );
}

export function DesktopThreadComposer({ variant, readOnly }: { variant: ChatThreadVariant; readOnly: boolean }) {
  const directoryMissing = useDirectoryMissing();
  const second = useContext(SecondChat);
  const chatId = useSideAwareChatId();
  const archived = useAuiState((s) =>
    s.threadListItem?.status === 'archived' ? s.threadListItem.remoteId : undefined,
  );
  // The line under a task's tab says that it is read-only, and its branch.
  if (readOnly && second)
    return (
      <>
        <SessionRequests chatId={chatId} />
        <EnvKeyCards chatId={chatId} />
        <TaskEnvKeyCards chatId={chatId} />
      </>
    );
  if (archived && variant === 'main' && !readOnly) return <RestoreSession key={archived} chatId={archived} />;
  return (
    <div className="flex min-h-0 flex-col">
      <SessionRequests chatId={chatId} />
      <EnvKeyCards chatId={chatId} />
      <TaskEnvKeyCards chatId={chatId} />
      {!readOnly && <RefusedKeys chatId={chatId} />}
      {readOnly ? (
        <p data-testid="chat-read-only-note" className="py-2 text-center text-xs text-muted-foreground">
          Delegated task transcript · read-only
        </p>
      ) : (
        <>
          {variant !== 'side' && <AgentOutboxChip />}
          <ThreadFooterInput variant={variant} />
        </>
      )}
      {variant === 'main' && (!second || directoryMissing) && <BottomStrip fixed={readOnly || directoryMissing} />}
    </div>
  );
}
