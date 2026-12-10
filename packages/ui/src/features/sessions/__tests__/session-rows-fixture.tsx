/** Four sessions in a real remote thread list over a recording adapter, with the providers a session row needs. */
import {
  AssistantRuntimeProvider,
  useAuiState,
  useExternalStoreRuntime,
  useRemoteThreadListRuntime,
} from '@assistant-ui/react';
import type { AssistantRuntime, RemoteThreadListAdapter, ThreadMessage } from '@assistant-ui/react';
import { useEffect, type ReactNode } from 'react';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DaemonPortProvider } from '../runtime/daemon-port-context';
import type { SessionCustom, SessionItem } from '../view-model/chat-to-thread-custom';

export const PORT = 31415;

const threads = ['alpha', 'beta', 'gamma', 'delta'].map((id) => ({
  status: 'regular' as const,
  remoteId: id,
  title: id,
}));

/** What the thread list was asked to do, and the thread it shows. */
export const list = {
  archived: [] as string[],
  renamed: [] as [string, string][],
  mainId: null as string | null,
};

const adapter: RemoteThreadListAdapter = {
  list: async () => ({ threads }),
  fetch: async (id) => threads.find((thread) => thread.remoteId === id)!,
  rename: async (id, title) => void list.renamed.push([id, title]),
  archive: async (id) => void list.archived.push(id),
  unarchive: async () => {},
  delete: async () => {},
  initialize: async (id) => ({ remoteId: id, externalId: undefined }),
  generateTitle: () => Promise.resolve(new ReadableStream()),
};

const useStubThreadRuntime = (): AssistantRuntime =>
  useExternalStoreRuntime<ThreadMessage>({ isRunning: false, messages: [], onNew: async () => {} });

/** Switching to a thread the list has not loaded yet throws, so nothing shows before it has. */
function Loaded({ children }: { children: ReactNode }) {
  const mainId = useAuiState((s) => s.threads.mainThreadId);
  useEffect(() => {
    list.mainId = mainId;
  }, [mainId]);
  const loaded = useAuiState((s) => s.threads.threadItems.some((item) => item.id === 'alpha'));
  return loaded ? children : null;
}

export function SessionRowProviders({ children }: { children: ReactNode }) {
  const runtime = useRemoteThreadListRuntime({ runtimeHook: useStubThreadRuntime, adapter });
  return (
    <TooltipProvider>
      <DaemonPortProvider port={PORT}>
        <SidebarProvider>
          <AssistantRuntimeProvider runtime={runtime}>
            <Loaded>{children}</Loaded>
          </AssistantRuntimeProvider>
        </SidebarProvider>
      </DaemonPortProvider>
    </TooltipProvider>
  );
}

export function rowItem(id: string, custom: Partial<SessionCustom> = {}): SessionItem {
  return {
    id,
    remoteId: id,
    title: id,
    status: 'regular',
    custom: {
      projectId: 'proj-a',
      adapterId: 'claude',
      tags: [],
      pinned: false,
      temporary: false,
      noProject: false,
      status: 'active',
      displayStatus: 'idle',
      hasPending: false,
      detectedPrs: [],
      worktreeMissing: false,
      transcriptMissing: false,
      updatedAt: Date.now(),
      ...custom,
    },
  };
}

export const row = (id: string) => document.querySelector<HTMLElement>(`[data-chat-id="${id}"]`);
