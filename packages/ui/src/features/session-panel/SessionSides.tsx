import { useEffect, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { useColumnGuest } from '@/features/sessions/new-thread/column-guest';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useSessionContext } from '@/features/sessions/use-session-context';
import { activeSessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { useBookmarks } from '@/features/turn-bookmarks/use-bookmarks';
import { useRightColumn, type ColumnSide } from '@/store/right-column';
import { deriveContextFiles } from './context-groups';
import { deriveSessionItems } from './derive-session-items';
import { stepList } from './plan-view';
import { useActivityEntries } from './use-activity-entries';
import { useHasSessionDetails } from './use-has-session-details';

/** Whether a chat without a project has anything of its own. The person's global memory file is in every chat, so it doesn't count. */
function OwnContent({ chatId, report }: { chatId: string; report: (has: boolean) => void }) {
  const { context } = useSessionContext();
  const { entries } = useActivityEntries();
  const { rows } = useBookmarks(chatId);
  const plans = useChatExtrasSelector((extras) => extras?.state.plans);
  const prs = useAuiState((s) => activeSessionCustom(s.threadListItem, s.threads.threadItems)?.detectedPrs?.length);
  const has =
    !!prs ||
    entries.length > 0 ||
    rows.length > 0 ||
    stepList(plans).length > 0 ||
    (context != null &&
      (context.skillFiles.length > 0 ||
        context.attachments.length > 0 ||
        deriveSessionItems(context).length > 0 ||
        deriveContextFiles(context).some((file) => file.scope !== 'global')));
  useEffect(() => {
    report(has);
    return () => report(false);
  }, [has, report]);
  return null;
}

/** Tells the right column which sides the open conversation has. Renders nothing, so its churn stays here. */
export function SessionSides({ files }: { files: boolean }) {
  const { chatId, projectId, noProject } = useActiveIdentity();
  const details = useHasSessionDetails(chatId);
  const hasGuest = useColumnGuest() != null;
  const [own, setOwn] = useState(false);
  const offer = useRightColumn((s) => s.offer);
  const session = details && !hasGuest && (projectId != null || (chatId != null && (!noProject || own)));
  useEffect(() => {
    offer([session && 'session', files && 'files'].filter(Boolean) as ColumnSide[]);
  }, [session, files, offer]);
  return noProject && chatId != null && details ? <OwnContent key={chatId} chatId={chatId} report={setOwn} /> : null;
}
