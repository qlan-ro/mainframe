/**
 * SessionTabs — the native Close Tab menu item closes the active session tab,
 * except while a dialog or the overlay Session panel holds the screen.
 */
import { createRef, type ReactNode } from 'react';
import { act, render as rtlRender, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { SessionPanel } from '@/features/session-panel/SessionPanel';
import type { SessionPanelState } from '@/features/session-panel/use-session-panel-state';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useSessionTabsStore } from '../store';
import { resetTabs, seedStrip, switchToThread } from './harness';

const newSession = vi.hoisted(() => vi.fn());
vi.mock('@assistant-ui/react', async (orig) => (await import('./aui-mock')).mockAui(await orig()));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [], loading: false, reloadProjects: () => {} }),
}));
vi.mock('@/features/sessions/use-fork-chat', () => ({ useForkChat: () => vi.fn() }));
vi.mock('@/features/side-chat/use-open-side-chat', () => ({ useOpenSideChat: () => vi.fn() }));
vi.mock('@/features/sessions/new-thread/use-start-new-session', () => ({ useStartNewSession: () => newSession }));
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

const SESSIONS = [
  { id: 'chat-a', status: 'regular', custom: { projectId: 'proj-1' }, title: 'Fix the parser' },
  { id: 'chat-b', status: 'regular', custom: { projectId: 'proj-1' }, title: 'Write the docs' },
  { id: 'chat-p', status: 'regular', custom: { projectId: 'proj-2' }, title: 'Peek at history' },
];

const renderWith = (extra: ReactNode = null) =>
  rtlRender(
    <>
      <SessionTabs />
      {extra}
    </>,
    { wrapper: TooltipProvider },
  );

function closeFromMenu(): void {
  expect(closeTabMenu.handler).toBeTypeOf('function');
  act(() => closeTabMenu.handler?.());
}

beforeEach(() => {
  resetTabs();
  newSession.mockReset();
});

it('closes the active tab and switches to its neighbour', () => {
  seedStrip(SESSIONS, 'chat-a', ['chat-a', 'chat-b'], 'chat-p');
  renderWith();

  closeFromMenu();

  expect(useSessionTabsStore.getState().tabIds).toEqual(['chat-b']);
  expect(switchToThread).toHaveBeenCalledWith('chat-b');
});

it('closes the only tab and starts a new session', () => {
  seedStrip(SESSIONS, 'chat-a', ['chat-a']);
  renderWith();

  closeFromMenu();

  expect(useSessionTabsStore.getState().tabIds).toEqual([]);
  expect(newSession).toHaveBeenCalledOnce();
});

it.each<[string, string | null, string[], ReactNode]>([
  ['a dialog is open', 'chat-a', ['chat-a', 'chat-b'], <div role="dialog" data-state="open" />],
  ['an alert dialog is open', 'chat-a', ['chat-a', 'chat-b'], <div role="alertdialog" data-state="open" />],
  ['nothing is active', null, [], null],
  ['the active thread is not in the strip', 'chat-p', ['chat-a', 'chat-b'], null],
])('does nothing when %s', (_, active, tabIds, extra) => {
  seedStrip(SESSIONS, active, tabIds);
  renderWith(extra);

  closeFromMenu();

  expect(useSessionTabsStore.getState().tabIds).toEqual(tabIds);
  expect(switchToThread).not.toHaveBeenCalled();
  expect(newSession).not.toHaveBeenCalled();
});

it('keeps the active tab open while the Session panel floats over the conversation', () => {
  seedStrip(SESSIONS, 'chat-a', ['chat-a', 'chat-b'], 'chat-p');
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
  renderWith(
    <DaemonPortProvider port={1}>
      <SessionPanel state={state} />
    </DaemonPortProvider>,
  );
  expect(screen.getByRole('dialog', { name: 'Session panel' })).toBeVisible();

  closeFromMenu();

  expect(useSessionTabsStore.getState().tabIds).toEqual(['chat-a', 'chat-b']);
});
