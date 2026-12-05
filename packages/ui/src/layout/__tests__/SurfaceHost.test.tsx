import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openSubagentTab } from '@/features/workspace-chat/conversation-tabs';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { shortcutAction } from '@/features/shortcuts/action-store';
import { useUiPrefs } from '@/store/ui-prefs';
import { useLayoutStore } from '@/store/layout';
import { useWorkspaceSlide } from '@/store/workspace-slide';
vi.mock('@/layout/TitleBar', () => ({ ShowSidebar: () => null }));
vi.mock('@/layout/TitleBarWorkspace', () => ({ TitleBarWorkspace: () => null }));
vi.mock('@/features/chat/thread/ChatColumnHeader', () => ({ ChatColumnHeader: () => null }));
vi.mock('@/features/sessions/new-thread/ChatSurface', () => ({
  ChatSurface: () => (
    <div data-testid="chat-surface-stub">
      <textarea aria-label="Draft" />
    </div>
  ),
}));
vi.mock('../surfaces/WorkspaceSurface', () => ({
  WorkspaceSurface: ({ leaving }: { leaving?: boolean }) => (
    <div data-testid="workspace-surface-stub" data-leaving={leaving} />
  ),
}));
vi.mock('@/store/terminal-intent-subscriber', () => ({
  subscribeToTerminalIntents: () => () => {},
}));
vi.mock('@/store/url-tab-intent-subscriber', () => ({
  subscribeToUrlTabIntents: () => () => {},
}));
import { SurfaceRail } from '../SurfaceRail';
import { useSurfaceShortcuts } from '../surface-navigation';
import { SurfaceHost } from '../SurfaceHost';
import { observeSurfaceWidth } from './observe-surface-width';
const place = (top: ('chat' | 'workspace')[], topFlex: Partial<Record<'chat' | 'workspace', number>> = {}) =>
  useLayoutStore.setState({ layout: { top, topFlex } });
const workspace = () => document.querySelector<HTMLElement>('[data-surface="workspace"]');
const slide = () => workspace()?.dataset.slide ?? null;
beforeEach(() => {
  useLayoutStore.setState({ layout: { top: ['chat'], topFlex: {} }, activeSessionId: 'chat-1' });
});
afterEach(() => {
  act(() => useUiPrefs.getState().setSidebarView('chats'));
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it('toggles both surfaces independently and guards the last one', () => {
  render(
    <>
      <SurfaceRail />
      <SurfaceHost />
    </>,
  );
  const chat = screen.getByRole('button', { name: 'Chat' });
  const workspace = screen.getByRole('button', { name: 'Workspace' });
  expect(chat).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(chat);
  expect(chat).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(workspace);
  expect(workspace).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(chat);
  expect(chat).toHaveAttribute('aria-pressed', 'false');
  expect(workspace).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(workspace);
  expect(workspace).toHaveAttribute('aria-pressed', 'true');
});
describe('SurfaceHost — share of the row', () => {
  const share = () => workspace()?.parentElement?.style.getPropertyValue('--mf-workspace-frac');
  it('gives the workspace half the row until it is dragged', () => {
    place(['chat', 'workspace']);
    render(<SurfaceHost />);
    expect(share()).toBe('0.5');
    act(() => useLayoutStore.getState().setTopFrac(0.3));
    expect(share()).toBe('0.7');
  });
  it('gives the survivor the whole row', () => {
    place(['workspace'], { chat: 0.3, workspace: 0.7 });
    render(<SurfaceHost />);
    expect(workspace()).toHaveClass('flex-1');
    expect(screen.queryByTestId('surf-divider-x')).toBeNull();
  });
});
describe('SurfaceHost — slide (W4)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
  });
  it('slides in beside the chat and settles', () => {
    render(<SurfaceHost />);
    act(() => place(['chat', 'workspace']));
    expect(slide()).toBe('opening');
    expect(useWorkspaceSlide.getState().sliding).toBe(true);

    act(() => vi.advanceTimersByTime(320));
    expect(slide()).toBe('open');
    expect(useWorkspaceSlide.getState().sliding).toBe(false);
  });

  it('slides out before it leaves, inert and without the empty state', () => {
    place(['chat', 'workspace']);
    render(<SurfaceHost />);
    act(() => place(['chat']));
    expect(slide()).toBe('closing');
    expect(workspace()).toHaveAttribute('inert');
    expect(screen.getByTestId('workspace-surface-stub')).toHaveAttribute('data-leaving', 'true');

    act(() => vi.advanceTimersByTime(320));
    expect(workspace()).toBeNull();
  });

  it('turns around when it is reopened on its way out', () => {
    place(['chat', 'workspace']);
    render(<SurfaceHost />);
    act(() => place(['chat']));
    act(() => vi.advanceTimersByTime(100));
    act(() => place(['chat', 'workspace']));
    expect(slide()).toBe('opening');
    act(() => vi.advanceTimersByTime(320));
    expect(slide()).toBe('open');
  });

  it('does not slide when another session brings its own layout', () => {
    render(<SurfaceHost />);
    act(() =>
      useLayoutStore.setState({ layout: { top: ['chat', 'workspace'], topFlex: {} }, activeSessionId: 'chat-2' }),
    );
    expect(slide()).toBe('open');
  });

  it('does not slide when the chat comes back as the workspace goes', () => {
    place(['workspace']);
    render(<SurfaceHost />);
    act(() => place(['chat']));
    expect(workspace()).toBeNull();
  });

  it('does not slide under reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    render(<SurfaceHost />);
    act(() => place(['chat', 'workspace']));
    expect(slide()).toBe('open');
    act(() => place(['chat']));
    expect(workspace()).toBeNull();
  });

  describe('with the divider', () => {
    const divider = () => screen.getByTestId('surf-divider-x');
    const frac = () => useLayoutStore.getState().layout.topFlex.workspace;
    beforeEach(() => {
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ width: 1000 }));
    });
    afterEach(() => vi.restoreAllMocks());
    const moveTo = (clientX: number) =>
      act(() => void window.dispatchEvent(Object.assign(new Event('pointermove'), { clientX })));

    it('stops for a drag, which the panel then follows', () => {
      render(<SurfaceHost />);
      act(() => place(['chat', 'workspace']));
      expect(slide()).toBe('opening');

      fireEvent.pointerDown(divider());
      expect(slide()).toBe('open');
      expect(workspace()).toHaveClass('transition-none');
      expect(useWorkspaceSlide.getState().sliding).toBe(false);

      moveTo(400);
      expect(frac()).toBeCloseTo(0.6);
      expect(slide()).toBe('open');
    });

    it('stops for an arrow key', () => {
      render(<SurfaceHost />);
      act(() => place(['chat', 'workspace']));
      fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize the workspace' }), { key: 'ArrowLeft' });
      expect(slide()).toBe('open');
    });

    it('lets a closing panel go on closing', () => {
      place(['chat', 'workspace']);
      render(<SurfaceHost />);
      act(() => place(['chat']));
      fireEvent.pointerDown(divider());
      expect(slide()).toBe('closing');
    });
  });
});

it('switches between mounted panes below their combined minimum width', () => {
  const width = observeSurfaceWidth();
  place(['chat', 'workspace']);
  render(<SurfaceView collapsed />);
  const chat = screen.getByTestId('chat-surface-stub');
  const work = screen.getByTestId('workspace-surface-stub');
  const draft = screen.getByRole('textbox', { name: 'Draft' });
  fireEvent.change(draft, { target: { value: 'half a draft' } });
  width(640);
  expect(work.closest('[inert]')).not.toBeNull();
  act(() => shortcutAction('workspace.toggle-workspace')?.(0));
  expect(chat.closest('[inert]')).not.toBeNull();
  expect(work.closest('[inert]')).toBeNull();
  act(() => shortcutAction('workspace.toggle-chat')?.(0));
  expect(work.closest('[inert]')).not.toBeNull();
  const agent = { chatId: 'chat-1', toolCallId: 'second', title: 'Second agent' };
  act(() => openSubagentTab({ ...agent, toolCallId: 'first', title: 'First agent' }));
  act(() => openSubagentTab(agent));
  expect(work.closest('[inert]')).toBeNull();
  act(() => emitSurfaceIntent({ type: 'activate-surface', surface: 'chat' }));
  expect(work.closest('[inert]')).not.toBeNull();
  act(() => openSubagentTab(agent, { focus: true }));
  expect(work.closest('[inert]')).toBeNull();
  width(641);
  expect(chat.closest('[inert]')).toBeNull();
  expect(screen.getByTestId('workspace-surface-stub')).toBe(work);
  expect(screen.getByTestId('chat-surface-stub')).toBe(chat);
  expect(draft).toHaveValue('half a draft');
  const pane = useLayoutStore.getState().run?.panes.find((pane) => pane.active === 'agent-second');
  expect(pane?.tabs.map((tab) => tab.id)).toEqual(expect.arrayContaining(['agent-first', 'agent-second']));
});

it.each(['open-file', 'open-diff'] as const)('reveals the workspace when %s reopens the selected tab', (type) => {
  const width = observeSurfaceWidth();
  render(<SurfaceView collapsed />);
  width(640);
  act(() => emitSurfaceIntent({ type, path: 'README.md' }));
  expect(workspace()?.closest('[inert]')).toBeNull();
  act(() => shortcutAction('workspace.toggle-chat')?.(0));
  expect(workspace()?.closest('[inert]')).not.toBeNull();
  act(() => emitSurfaceIntent({ type, path: 'README.md' }));
  expect(workspace()?.closest('[inert]')).toBeNull();
});

it.each(['switch', 'shortcut', 'reveal-file'] as const)('shows Workspace on the first narrow %s action', (action) => {
  const width = observeSurfaceWidth();
  render(<SurfaceView collapsed />);
  width(640);
  render(<SurfaceRail />);

  if (action === 'switch') fireEvent.click(screen.getByTestId('surface-rail-workspace'));
  if (action === 'shortcut') act(() => shortcutAction('workspace.toggle-workspace')?.(0));
  if (action === 'reveal-file') act(() => emitSurfaceIntent({ type: 'reveal-file', path: 'README.md' }));

  expect(workspace()).toBeInTheDocument();
  expect(workspace()).not.toHaveAttribute('inert');
  expect(screen.getByTestId('chat-surface-stub').closest('[inert]')).not.toBeNull();
});

function SurfaceView({ collapsed = false }: { collapsed?: boolean }) {
  useSurfaceShortcuts();
  const view = useUiPrefs((state) => state.sidebarView);
  return (
    <>
      {!collapsed && <SurfaceRail />}
      {view === 'chats' && <SurfaceHost />}
    </>
  );
}

it.each([false, true])('returns from Settings to Workspace on one click (already open: %s)', (open) => {
  const width = observeSurfaceWidth();
  if (open) place(['chat', 'workspace']);
  useUiPrefs.getState().setSidebarView('settings');
  render(<SurfaceView />);
  const button = screen.getByRole('button', { name: 'Workspace' });
  fireEvent.click(button);
  expect(useUiPrefs.getState().sidebarView).toBe('chats');
  width(640);
  expect(workspace()).toBeInTheDocument();
  expect(workspace()).not.toHaveAttribute('inert');
  expect(button).toHaveAttribute('aria-pressed', 'true');
});

it('brings the hidden open pane forward without closing it', () => {
  const width = observeSurfaceWidth();
  place(['chat', 'workspace']);
  render(<SurfaceView />);
  width(640);
  const button = screen.getByRole('button', { name: 'Workspace' });
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-pressed', 'true');
  expect(workspace()).not.toHaveAttribute('inert');
});

it.each(['chat', 'workspace'] as const)('opens %s from collapsed Settings via its shortcut', (surface) => {
  const width = observeSurfaceWidth();
  place(['chat', 'workspace']);
  render(<SurfaceView collapsed />);
  act(() => useUiPrefs.getState().setSidebarView('settings'));
  expect(screen.queryByTestId('chat-thread-area')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Workspace' })).not.toBeInTheDocument();

  act(() => shortcutAction(`workspace.toggle-${surface}`)?.(0));

  expect(useUiPrefs.getState().sidebarView).toBe('chats');
  width(640);
  expect(screen.getByTestId(`${surface}-surface-stub`).closest('[inert]')).toBeNull();
});
