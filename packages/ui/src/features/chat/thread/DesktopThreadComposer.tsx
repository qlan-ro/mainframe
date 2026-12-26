import { RestoreSession } from '@/features/sessions/RestoreSession';
import { SessionRequests } from '@/features/credentials/SessionRequests';
import { useAuiState } from '@assistant-ui/react';
import { useSideAwareChatId, useSideAwareThreadId } from '@/features/side-chat/side-chat-scope';
import { useDraftConfigStore } from '@/features/sessions/runtime/draft-config';
import { useRunOnHandoff } from '@/features/sessions/run-on/run-on-handoff';
import { Composer } from '../composer/Composer';
import { BottomStrip } from '../composer/strips/BottomStrip';

import { AgentOutboxChip } from '../orchestration/AgentOutboxChip';
import { useChatExtras } from '../runtime/chat-extras';
import { DegradedChatCard } from './DegradedChatCard';
import type { ChatThreadVariant } from './TranscriptThread';

const useDirectoryMissing = (): boolean => useChatExtras()?.state.chatConfig?.directoryMissing ?? false;
function ThreadFooterInput({ variant }: { variant: ChatThreadVariant }) {
  const directoryMissing = useDirectoryMissing();
  const itemId = useSideAwareThreadId();
  const itemStatus = useAuiState((s) => s.threadListItem?.status);
  const hasDraftCfg = useDraftConfigStore((s) => (itemId ? s.drafts.has(itemId) : false));
  const runOn = useRunOnHandoff(itemId ?? null) != null;
  // Run on holds Send until its project is settled, and what was typed stays in sight.
  const projectlessDraft = itemId?.startsWith('__LOCALID_') === true && itemStatus === 'new' && !hasDraftCfg && !runOn;
  return (
    <>
      <DegradedChatCard />
      {!directoryMissing && <Composer variant={variant} needsProject={projectlessDraft} />}
    </>
  );
}

export function DesktopThreadComposer({ variant, readOnly }: { variant: ChatThreadVariant; readOnly: boolean }) {
  const directoryMissing = useDirectoryMissing();
  const chatId = useSideAwareChatId();
  const archived = useAuiState((s) =>
    s.threadListItem?.status === 'archived' ? s.threadListItem.remoteId : undefined,
  );
  if (archived && variant === 'main' && !readOnly) return <RestoreSession key={archived} chatId={archived} />;
  return (
    <div className="flex min-h-0 flex-col">
      <SessionRequests chatId={chatId} />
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
      {variant === 'main' && <BottomStrip fixed={readOnly || directoryMissing} />}
    </div>
  );
}
