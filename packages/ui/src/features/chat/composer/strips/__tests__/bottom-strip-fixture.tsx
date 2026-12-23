export const state = {
  mockChat: null as Partial<Chat> | null,
  mockListed: undefined as object | undefined,
  mockBranch: undefined as string | undefined,
  mockChanges: { files: [], loading: false, error: false } as Changes & { loading: boolean; error: boolean },
};

import type { ComposerHandoff } from '../../use-composer-handoff';
import { TooltipProvider } from '@/components/ui/tooltip';
import { PanelColumnContext } from '@/features/session-panel/panel-control-store';
import type { Chat } from '@qlan-ro/mainframe-types';
import { render } from '@testing-library/react';
import { beforeEach, vi } from 'vitest';

const composer = { text: '', setText: vi.fn(), getState: () => ({ text: composer.text }) };
vi.mock('../../thread-composer', () => ({ useThreadComposer: () => () => composer }));

vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (s: unknown) => unknown) =>
    select({
      thread: { messages: [{}], isRunning: false },
      threadListItem: {
        id: 'chat-1',
        remoteId: state.mockListed && 'chat-1',
        status: 'regular',
        custom: state.mockListed,
      },
      threads: { threadItems: [], mainThreadId: 'chat-1' },
    }),
}));
vi.mock('../../../runtime/chat-extras', () => ({
  useChatExtrasSelector: (select: (extras: unknown) => unknown) => select({ state: { chatConfig: state.mockChat } }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));

vi.mock('@/features/sessions/use-display-branch', () => ({
  useDisplayBranch: () => ({ branch: state.mockBranch, liveBranch: state.mockBranch, refetch: vi.fn() }),
}));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectPath: '/Users/me/repo' }),
}));
vi.mock('@/features/git/BranchPopover', () => ({
  BranchPopover: ({ children, agentComposer }: { children: React.ReactElement; agentComposer?: ComposerHandoff }) => {
    branchMenu.agentComposer = agentComposer;
    return children;
  },
}));
vi.mock('../../config-toolbar/WorktreePopover', () => ({
  WorktreePopover: ({ children }: { children: React.ReactElement }) => children,
}));
export const branchMenu: { agentComposer?: ComposerHandoff } = {};
type Changes = { files: { path: string; additions?: number }[]; totalAdditions?: number; totalDeletions?: number };
const changesOptions = vi.fn();

vi.mock('@/features/review/use-working-changes', () => ({
  useWorkingChanges: (options: unknown) => {
    changesOptions(options);
    return state.mockChanges;
  },
  toChangesSummary: (c: Changes) => ({
    fileCount: c.files.length,
    additions: c.totalAdditions,
    deletions: c.totalDeletions,
  }),
}));
const emit = vi.fn();
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: (...a: unknown[]) => emit(...a) }));

import { BottomStrip } from '../BottomStrip';

const CHAT: Partial<Chat> = { id: 'chat-1', projectId: 'p1', temporary: false, noProject: false };
const renderStrip = ({ fixed, inColumn = true }: { fixed?: boolean; inColumn?: boolean } = {}) =>
  render(<BottomStrip fixed={fixed} />, {
    wrapper: ({ children }) => (
      <TooltipProvider>
        <PanelColumnContext.Provider value={inColumn ? 'main' : null}>{children}</PanelColumnContext.Provider>
      </TooltipProvider>
    ),
  });

beforeEach(() => {
  vi.clearAllMocks();
  state.mockChat = CHAT;
  state.mockListed = undefined;
  state.mockBranch = 'feat/quota';
  state.mockChanges = { files: [], loading: false, error: false };
});

export { BottomStrip, composer, changesOptions, CHAT, emit, renderStrip };
