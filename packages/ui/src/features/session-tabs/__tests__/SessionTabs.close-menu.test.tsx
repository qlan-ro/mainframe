import { createRef, type ReactNode } from 'react';
import { act, render as rtlRender, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionPanel } from '@/features/session-panel/SessionPanel';
import type { SessionPanelState } from '@/features/session-panel/use-session-panel-state';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useSessionTabsStore } from '../store';

let itemsValue: Array<{ id: string; status?: string; custom?: unknown; remoteId?: string; title?: string }>;
let mainThreadIdValue: string | null;
const switchToThread = vi.fn();
const newSession = vi.fn();

vi.mock('@assistant-ui/react', async () => {
  const actual = await vi.importActual<typeof import('@assistant-ui/react')>('@assistant-ui/react');
  return {
    ...actual,
    useAui: () => ({ threads: { switchToThread } }),
    useAuiState: (sel: (s: { threads: { threadItems: typeof itemsValue; mainThreadId: string | null } }) => unknown) =>
      sel({ threads: { threadItems: itemsValue, mainThreadId: mainThreadIdValue } }),
  };
});

vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [], loading: false, reloadProjects: () => {} }),
}));

vi.mock('@/features/sessions/use-fork-chat', () => ({ useForkChat: () => vi.fn() }));
vi.mock('@/features/side-chat/use-open-side-chat', () => ({ useOpenSideChat: () => vi.fn() }));

vi.mock('@/features/sessions/new-thread/use-start-new-session', () => ({
  useStartNewSession: () => newSession,
}));

vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({ chatId: 'chat-a' }) }));
vi.mock('@/features/session-panel/ContextSections', () => ({
  SessionContextProvider: ({ children }: { children: ReactNode }) => children,
  AttachmentsSection: () => null,
  MemorySection: () => null,
  MentionsSection: () => null,
  SkillsSection: () => null,
}));

vi.mock('@/features/session-panel/panel-sections', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/session-panel/panel-sections')>()),
  visibleSections: () => [],
}));

const closeTabMenu = vi.hoisted(() => ({ handler: undefined as (() => void) | undefined }));
vi.mock('@/lib/tauri/bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/tauri/bridge')>()),
  onCloseTabMenu: (handler: () => void) => {
    closeTabMenu.handler = handler;
    return Promise.resolve(() => {
      closeTabMenu.handler = undefined;
    });
  },
}));

import { SessionTabs } from '../SessionTabs';

const render = () => rtlRender(<SessionTabs />, { wrapper: TooltipProvider });

const SESSIONS = [
  { id: 'chat-a', status: 'regular', custom: { projectId: 'proj-1' }, title: 'Fix the parser' },
  { id: 'chat-b', status: 'regular', custom: { projectId: 'proj-1' }, title: 'Write the docs' },
  { id: 'chat-p', status: 'regular', custom: { projectId: 'proj-2' }, title: 'Peek at history' },
];

function seed(active: string | null): void {
  itemsValue = SESSIONS;
  mainThreadIdValue = active;
  useSessionTabsStore.setState({ tabIds: ['chat-a', 'chat-b'], previewId: 'chat-p', hydrated: true });
}

beforeEach(() => {
  switchToThread.mockReset();
  newSession.mockReset();
  useSessionTabsStore.setState({ tabIds: [], previewId: null, draftId: null, hydrated: false });
});

describe('native Close Tab menu', () => {
  it.each([true, false])('closes the active tab with other tabs open: %s', (hasNeighbors) => {
    seed('chat-a');
    if (!hasNeighbors) useSessionTabsStore.setState({ tabIds: ['chat-a'], previewId: null });
    render();

    act(() => closeTabMenu.handler?.());

    expect(useSessionTabsStore.getState().tabIds).toEqual(hasNeighbors ? ['chat-b'] : []);
    if (hasNeighbors) expect(switchToThread).toHaveBeenCalledWith('chat-b');
    else expect(newSession).toHaveBeenCalledOnce();
  });

  it.each(['dialog', 'alertdialog'])('leaves the active tab open while the %s is open', (role) => {
    seed('chat-a');
    rtlRender(
      <>
        <SessionTabs />
        <div role={role} data-state="open" />
      </>,
      { wrapper: TooltipProvider },
    );

    act(() => closeTabMenu.handler?.());

    expect(useSessionTabsStore.getState().tabIds).toEqual(['chat-a', 'chat-b']);
    expect(switchToThread).not.toHaveBeenCalled();
    expect(newSession).not.toHaveBeenCalled();
  });

  it.each([null, 'chat-p'])('does nothing when the active thread is absent from the strip: %s', (active) => {
    seed(active);
    const tabIds = active === null ? [] : ['chat-a', 'chat-b'];
    useSessionTabsStore.setState({ tabIds, previewId: null });
    render();

    expect(closeTabMenu.handler).toBeTypeOf('function');
    act(() => closeTabMenu.handler?.());

    expect(useSessionTabsStore.getState().tabIds).toEqual(tabIds);
    expect(switchToThread).not.toHaveBeenCalled();
    expect(newSession).not.toHaveBeenCalled();
  });
});

it('keeps the active tab open while the Session panel floats over the conversation', () => {
  seed('chat-a');
  const state: SessionPanelState = {
    columnId: 'main',
    hostRef: vi.fn(),
    rootRef: createRef<HTMLDivElement>(),
    surfaceWidth: 1000,
    mode: 'overlay',
    isPanelOpen: () => true,
    isPanelVisible: () => true,
    togglePanel: vi.fn(),
    isSectionOpen: () => false,
    toggleSection: vi.fn(),
  };
  rtlRender(
    <>
      <SessionTabs />
      <DaemonPortProvider port={1}>
        <SessionPanel state={state} />
      </DaemonPortProvider>
    </>,
    { wrapper: TooltipProvider },
  );
  expect(screen.getByRole('dialog', { name: 'Session panel' })).toBeVisible();
  expect(closeTabMenu.handler).toBeTypeOf('function');

  act(() => closeTabMenu.handler?.());

  expect(useSessionTabsStore.getState().tabIds).toEqual(['chat-a', 'chat-b']);
});
