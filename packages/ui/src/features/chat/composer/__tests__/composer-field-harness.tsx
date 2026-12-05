import { useImperativeHandle } from 'react';
import { vi } from 'vitest';
import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type AppendMessage,
  type ThreadMessage,
} from '@assistant-ui/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ComposerEditProvider } from '../edit/composer-edit-context';

export const cyclePermission = vi.fn();
vi.mock('../config-toolbar/ComposerToolbar', () => ({
  ComposerToolbar: ({ ref }: { ref?: React.Ref<{ cyclePermission: () => void }> }) => {
    useImperativeHandle(ref, () => ({ cyclePermission }));
    return null;
  },
}));
vi.mock('../strips/TopStrip', () => ({ TopStrip: () => null }));
vi.mock('../queue/QueuedRows', () => ({ QueuedRows: () => null }));
vi.mock('../config-toolbar/ComposerContext', () => ({ ComposerContext: () => null }));
vi.mock('../send/SendControls', () => ({ SendControls: () => null }));
vi.mock('../attachments/ComposerAddMenu', () => ({ ComposerAddMenu: () => null }));
vi.mock('../segments/ComposerSegments', () => ({ ComposerSegments: () => null }));
vi.mock('../send/use-enter-mode', async () => {
  const { useUiPrefs: prefs } = await import('@/store/ui-prefs');
  return { useCanSteer: () => true, useEnterMode: () => prefs((state) => state.enterWhileRunning) };
});
vi.mock('../../runtime/chat-extras', () => ({
  useChatExtrasSelector: () => undefined,
  useChatExtras: () => ({
    port: 31415,
    state: { chatId: 'chat-1', chatConfig: { projectId: 'proj-1', adapterId: 'claude' }, runState: { type: 'idle' } },
  }),
}));
vi.mock('@/features/sessions/runtime/draft-config', () => ({
  useDraftConfig: () => undefined,
  getDraftConfig: () => undefined,
}));
vi.mock('@/features/skills/use-chat-skills', () => ({
  useChatSkills: () => ({ skills: [], agents: [], commands: [], loading: false }),
  useChatAgents: () => [],
}));
vi.mock('@/lib/api/files', () => ({
  searchFiles: vi.fn().mockResolvedValue([]),
  getFileTree: vi.fn().mockResolvedValue([]),
  browseFilesystem: vi.fn().mockResolvedValue([]),
}));
vi.mock('../sessions/use-session-mention-source', () => ({
  useSessionMentionSource: () => ({ items: [], pathByChatId: new Map(), refresh: vi.fn() }),
}));

import { Composer } from '../Composer';
import { createAttachmentAdapter } from '../attachment-adapter';

const THREADS = [
  { id: 'thread-1', status: 'regular' as const, title: 'One' },
  { id: 'thread-2', status: 'regular' as const, title: 'Two' },
];

interface HarnessProps {
  threadId?: string;
  running?: boolean;
  started?: boolean;
  onNew?: (message: AppendMessage) => void;
  onCancel?: () => void;
}

const STARTED: ThreadMessage[] = [
  {
    id: 'm1',
    role: 'user',
    content: [{ type: 'text', text: 'hi' }],
    createdAt: new Date(0),
    attachments: [],
    metadata: { custom: {} },
  } as unknown as ThreadMessage,
];

export function Harness({ threadId = 'thread-1', running = false, started = false, onNew, onCancel }: HarnessProps) {
  const runtime = useExternalStoreRuntime<ThreadMessage>({
    isRunning: running,
    messages: started ? STARTED : [],
    onNew: async (message) => onNew?.(message),
    onCancel: async () => onCancel?.(),
    adapters: {
      attachments: createAttachmentAdapter(),
      threadList: { threadId, threads: THREADS, onSwitchToThread: () => {} },
    },
  });
  return (
    <TooltipProvider>
      <button data-testid="sidebar-row">Two</button>
      <div data-mf-chat-thread tabIndex={-1} data-testid="transcript">
        <AssistantRuntimeProvider runtime={runtime}>
          <ComposerEditProvider>
            <Composer />
          </ComposerEditProvider>
        </AssistantRuntimeProvider>
      </div>
    </TooltipProvider>
  );
}
