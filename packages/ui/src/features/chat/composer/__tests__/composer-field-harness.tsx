/**
 * Mounts the real `Composer`, triggers, segments and attachment strip on a real external-store
 * runtime. The card's other children, the project's file list and the chat's extras are fakes.
 * Import it before anything that loads the composer, so its mocks are registered first.
 */
import { useEffect, useImperativeHandle, type ReactNode } from 'react';
import { act } from '@testing-library/react';
import { vi } from 'vitest';
import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type AppendMessage,
  type AssistantRuntime,
  type ThreadMessage,
} from '@assistant-ui/react';
import { TooltipProvider } from '@/components/ui/tooltip';

export const cyclePermission = vi.fn();
/** Stands in for the toolbar's own menus. */
export const toolbar = { menus: null as ReactNode };
/** Whether the chat's agent takes a message mid-turn. */
export const steering = { can: true };
/** Whether the turn waits on an open request. */
export const turn = { waiting: false };
/** Whether background agents work, with or without a turn. */
export const background = { agents: false };
const chatState = () => ({
  runState: turn.waiting ? { type: 'running', waiting: true } : { type: 'idle' },
  backgroundTasks: background.agents ? { a: { id: 'a', kind: 'agent' } } : {},
});
vi.mock('../config-toolbar/ComposerToolbar', () => ({
  ComposerToolbar: ({
    ref,
    context,
    actions,
  }: {
    ref?: React.Ref<{ cyclePermission: () => void }>;
    context?: React.ReactNode;
    actions?: React.ReactNode;
  }) => {
    useImperativeHandle(ref, () => ({ cyclePermission }));
    return (
      <>
        {toolbar.menus}
        {context}
        {actions}
      </>
    );
  },
}));
vi.mock('../strips/TopStrip', () => ({ TopStrip: () => <div data-testid="top-strip-stub" /> }));
vi.mock('../queue/QueuedRows', () => ({ QueuedRows: () => null }));
vi.mock('../config-toolbar/ComposerContext', () => ({ ComposerContext: () => null }));
vi.mock('../../orchestration/use-session-items', () => ({
  useSessionItems: () => [],
  useChatTitle: () => undefined,
}));
vi.mock('../attachments/ComposerAddMenu', () => ({ ComposerAddMenu: () => null }));
vi.mock('../send/use-enter-mode', async () => {
  const { useUiPrefs: prefs } = await import('@/store/ui-prefs');
  const useEnterMode = () => {
    const preferred = prefs((state) => state.enterWhileRunning);
    return steering.can ? preferred : 'queue';
  };
  return { useCanSteer: () => steering.can, useEnterMode };
});
vi.mock('../../runtime/chat-extras', async (importOriginal) => ({
  isTurnOpen: (await importOriginal<typeof import('../../runtime/chat-extras')>()).isTurnOpen,
  useChatExtrasSelector: (select: (extras: unknown) => unknown) => select({ state: chatState() }),
  useChatExtras: () => ({
    port: 31415,
    state: { chatId: 'chat-1', chatConfig: { projectId: 'proj-1', adapterId: 'claude' }, runState: { type: 'idle' } },
  }),
}));
vi.mock('@/features/skills/use-chat-skills', () => ({
  useChatSkills: () => {
    const commands = [
      { name: 'compact', description: 'Summarize the conversation', source: 'builtin' },
      { name: 'review', description: 'Review the diff', source: 'builtin', argumentHint: 'PR number' },
    ];
    return { skills: [], agents: [], commands, slash: { commands, skills: [] }, loading: false };
  },
  useChatAgents: () => [],
}));
vi.mock('@/lib/api/files', () => ({
  getSessionFiles: vi.fn().mockResolvedValue([]),
  searchFiles: vi.fn().mockResolvedValue([]),
  getFileTree: vi.fn().mockResolvedValue([]),
  browseFilesystem: vi.fn().mockResolvedValue([]),
}));
vi.mock('../sessions/use-session-mention-source', () => ({
  useSessionMentionSource: () => ({
    items: [{ id: 'chat-9', type: 'session', label: 'Fix login bug' }],
    pathByChatId: new Map([['chat-9', '/transcripts/chat-9.jsonl']]),
    refresh: vi.fn(),
  }),
}));

import { Composer } from '../Composer';
import { createAttachmentAdapter } from '../attachment-adapter';
import { useOpenComposer } from '../../outbox/open-composers';

const THREADS = [
  { id: 'thread-1', status: 'regular' as const, title: 'One' },
  { id: 'thread-2', status: 'regular' as const, title: 'Two' },
];

export interface HarnessProps {
  threadId?: string;
  running?: boolean;
  needsProject?: boolean;
  started?: boolean;
  variant?: 'main' | 'side';
  onNew?: (message: AppendMessage) => void | Promise<void>;
  onCancel?: () => void;
  onRuntime?: (runtime: AssistantRuntime) => void;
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

export function Harness({
  threadId = 'thread-1',
  running = false,
  needsProject,
  started = false,
  variant,
  onNew,
  onCancel,
  onRuntime,
}: HarnessProps) {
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
  useOpenComposer(
    threadId,
    () => runtime.thread.composer.getState(),
    () => runtime.thread.composer.reset(),
  );
  useEffect(() => {
    onRuntime?.(runtime);
  }, [runtime, onRuntime]);
  return (
    <TooltipProvider>
      <button data-testid="sidebar-row">Two</button>
      <div data-mf-chat-thread tabIndex={-1} data-testid="transcript">
        <AssistantRuntimeProvider runtime={runtime}>
          <Composer variant={variant} needsProject={needsProject} />
        </AssistantRuntimeProvider>
      </div>
    </TooltipProvider>
  );
}

/** Lets a follow-up land: a `waitFor` on the first send alone would pass with a second one queued behind it. */
export const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
