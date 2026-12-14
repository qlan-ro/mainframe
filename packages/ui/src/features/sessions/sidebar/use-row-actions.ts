/** Pin/unpin/tags/archive/fork actions for one session row — extracted from `SessionRow.tsx`. */
import { useAui } from '@assistant-ui/react';
import { pinChat } from '@/lib/api/chats';
import { useAdaptersStore } from '@/store/adapters';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { forkAvailability, type ForkAvailability } from '../view-model/fork-availability';
import { useDaemonPort } from '../runtime/daemon-port-context';
import { useTagPopoverTarget } from '../tags/use-tag-popover-target';
import { useArchiveSession } from './use-archive-session';
import { useForkChat } from '../use-fork-chat';

export interface RowActions {
  onPin: () => void;
  onUnpin: () => void;
  onTags: (anchorRect?: DOMRect | null) => void;
  onArchive: () => void;
  onFork: () => void;
  forkAvailability: ForkAvailability;
}

export function useRowActions(item: SessionItem): RowActions {
  const port = useDaemonPort();
  const aui = useAui();
  // A chat created this app run keeps its `__LOCALID_*` row id; the daemon knows it by `remoteId`.
  const chatId = item.remoteId ?? item.id;
  const onArchive = useArchiveSession(chatId, item.custom.worktreePath != null, item.custom.temporary);
  const fork = useForkChat();
  const adapter = useAdaptersStore((s) => s.byId[item.custom.adapterId]);

  const setPinned = (pinned: boolean) => {
    void pinChat(port, chatId, pinned)
      .then(() => aui.threads.reload())
      .catch((e: unknown) => {
        console.warn('[SessionRow] pinChat failed', e);
      });
  };

  return {
    onPin: () => setPinned(true),
    onUnpin: () => setPinned(false),
    onTags: (anchorRect = null) => {
      useTagPopoverTarget.getState().open(chatId, item.custom.tags ?? [], anchorRect);
    },
    onArchive,
    onFork: () => void fork(chatId),
    forkAvailability: forkAvailability({
      capabilityFork: adapter?.capabilities.fork ?? false,
      capabilityReason: adapter?.forkUnavailableReason,
      adapterName: adapter?.name ?? item.custom.adapterId,
      temporary: item.custom.temporary,
      noProject: item.custom.noProject,
      vendorSessionId: item.custom.vendorSessionId,
      transcriptMissing: item.custom.transcriptMissing,
      directoryMissing: item.custom.directoryMissing ?? false,
      isRunning: item.custom.isRunning ?? false,
      hasPending: item.custom.hasPending,
    }),
  };
}
