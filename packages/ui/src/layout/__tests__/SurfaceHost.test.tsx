import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openSubagentTab } from '@/features/workspace-chat/conversation-tabs';
import { shortcutAction } from '@/features/shortcuts/action-store';
import { useLayoutStore, type SurfaceId } from '@/store/layout';
import { emitSurfaceIntent, type SurfaceIntent } from '@/store/surface-intents';
import { useUiPrefs } from '@/store/ui-prefs';
import { useRightColumn } from '@/store/right-column';
import { useWorkspaceSlide } from '@/store/workspace-slide';

vi.mock('@/layout/RightColumn', () => ({ PANE_BESIDE_COLUMN: 480, RightColumn: () => null }));
vi.mock('@/layout/TitleBar', () => ({ SidebarToggle: () => null }));
vi.mock('@/layout/TitleBarWorkspace', () => ({ TitleBarWorkspace: () => null }));
vi.mock('@/features/chat/thread/ChatColumnHeader', () => ({ ChatColumnHeader: () => null }));
vi.mock('@/features/sessions/new-thread/ChatSurface', () => ({ ChatSurface: () => <textarea aria-label="Draft" /> }));
vi.mock('../surfaces/WorkspaceSurface', () => ({
  WorkspaceSurface: ({ leaving }: { leaving?: boolean }) => <div data-testid="workspace" data-leaving={leaving} />,
}));
vi.mock('@/store/terminal-intent-subscriber', () => ({ subscribeToTerminalIntents: () => () => {} }));
vi.mock('@/store/url-tab-intent-subscriber', () => ({ subscribeToUrlTabIntents: () => () => {} }));

import { SurfaceHost } from '../SurfaceHost';
import { SurfaceRail } from '../SurfaceRail';
import { useSurfaceShortcuts } from '../surface-navigation';

const BOTH: SurfaceId[] = ['chat', 'workspace'];
const place = (top: SurfaceId[], activeSessionId = 'chat-1') =>
  act(() => useLayoutStore.setState({ layout: { top, topFlex: {} }, activeSessionId }));
const panel = (surface: SurfaceId) => document.querySelector<HTMLElement>(`[data-surface="${surface}"]`);
const slide = () => panel('workspace')?.dataset.slide ?? null;
const sliding = () => useWorkspaceSlide.getState().sliding;
/** The surfaces on screen that take input. */
const usable = () => BOTH.filter((surface) => panel(surface)?.hasAttribute('inert') === false);

const resizes = new Set<() => void>();
function setRowWidth(width: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ width }));
  act(() => resizes.forEach((notify) => notify()));
}

function App() {
  useSurfaceShortcuts();
  const view = useUiPrefs((state) => state.sidebarView);
  return (
    <>
      <SurfaceRail id="chat" />
      <SurfaceRail />
      {view === 'chats' && <SurfaceHost />}
    </>
  );
}
const railButton = (name: string) => screen.getByTestId('surface-rail-' + name.toLowerCase());
const press = (surface: SurfaceId) => act(() => shortcutAction(`workspace.toggle-${surface}`)?.(0));
const emit = (intent: SurfaceIntent) => act(() => emitSurfaceIntent(intent));

beforeEach(() => {
  useLayoutStore.setState({ run: null, sessions: new Map() });
  useRightColumn.setState({ sides: [], fits: false });
  place(['chat']);
  act(() => useUiPrefs.getState().setSidebarView('chats'));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(readonly callback: ResizeObserverCallback) {}
      observe(target: Element) {
        const entry = () => ({ target, contentRect: target.getBoundingClientRect() }) as ResizeObserverEntry;
        resizes.add(() => this.callback([entry()], this as unknown as ResizeObserver));
      }
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  resizes.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('toggles both surfaces independently and guards the last one', () => {
  render(<App />);
  const chat = railButton('Chat');
  const workspace = railButton('Workspace');
  const lit = () => [chat, workspace].map((button) => button.getAttribute('aria-pressed'));
  expect(chat).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(chat);
  expect(lit()).toEqual(['true', 'false']);
  fireEvent.click(workspace);
  expect(lit()).toEqual(['true', 'true']);
  fireEvent.click(chat);
  expect(lit()).toEqual(['false', 'true']);
  expect(workspace).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(workspace);
  expect(lit()).toEqual(['false', 'true']);
});

it('splits the row in half until it is dragged, and gives a lone workspace all of it', () => {
  place(BOTH);
  render(<SurfaceHost />);
  const share = () => panel('workspace')?.parentElement?.style.getPropertyValue('--mf-workspace-frac');
  expect(share()).toBe('0.5');
  act(() => useLayoutStore.getState().setTopFrac(0.3));
  expect(share()).toBe('0.7');
  act(() => useLayoutStore.getState().toggleSurface('chat'));
  expect(panel('workspace')).toHaveClass('flex-1');
  expect(screen.queryByTestId('surf-divider-x')).toBeNull();
});

describe('the slide (W4)', () => {
  const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  const allowMotion = (allowed: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: !allowed }));
  beforeEach(() => {
    vi.useFakeTimers();
    allowMotion(true);
  });

  it('opens and closes beside the chat, inert while it leaves, and turns around when reopened', () => {
    render(<SurfaceHost />);
    place(BOTH);
    expect([slide(), sliding()]).toEqual(['opening', true]);
    advance(320);
    expect([slide(), sliding()]).toEqual(['open', false]);

    place(['chat']);
    expect(slide()).toBe('closing');
    expect(usable()).toEqual(['chat']);
    expect(screen.getByTestId('workspace')).toHaveAttribute('data-leaving', 'true');

    advance(100);
    place(BOTH);
    expect(slide()).toBe('opening');
    advance(320);
    expect(slide()).toBe('open');

    place(['chat']);
    advance(320);
    expect(panel('workspace')).toBeNull();
  });

  it.each<[string, boolean, SurfaceId[], SurfaceId[], string, string | null]>([
    // name, motion allowed, from, to, session, phase at once
    ["another session's layout", true, ['chat'], BOTH, 'chat-2', 'open'],
    ['the chat returning as the workspace goes', true, ['workspace'], ['chat'], 'chat-1', null],
    ['opening under reduced motion', false, ['chat'], BOTH, 'chat-1', 'open'],
    ['closing under reduced motion', false, BOTH, ['chat'], 'chat-1', null],
  ])('skips %s', (_name, motion, from, to, session, phase) => {
    allowMotion(motion);
    place(from);
    render(<SurfaceHost />);
    place(to, session);
    expect(slide()).toBe(phase);
  });

  describe('and the divider', () => {
    const divider = () => screen.getByTestId('surf-divider-x');
    const handle = () => screen.getByRole('separator', { name: 'Resize the workspace' });
    const share = () => useLayoutStore.getState().layout.topFlex.workspace;
    const pointer = (type: string, clientX = 0) =>
      act(() => void window.dispatchEvent(Object.assign(new Event(type), { clientX })));
    beforeEach(() => setRowWidth(1000));

    it('follows a drag within both minimums until the pointer is up, and drops it with the panel', () => {
      render(<SurfaceHost />);
      place(BOTH);
      expect(slide()).toBe('opening');
      fireEvent.pointerDown(divider());
      expect([slide(), sliding()]).toEqual(['open', false]);
      expect(panel('workspace')).toHaveClass('transition-none');
      for (const [x, workspace] of [
        [400, 0.6],
        [0, 0.68],
        [1000, 0.32],
      ] as const) {
        pointer('pointermove', x);
        expect(share(), `dragged to ${x}`).toBeCloseTo(workspace);
      }
      expect(slide()).toBe('open');
      pointer('pointerup');
      pointer('pointermove', 500);
      expect(share()).toBeCloseTo(0.32);

      place(['chat']);
      fireEvent.pointerDown(divider());
      expect(slide()).toBe('closing');
      expect(document.body.style.cursor).toBe('col-resize');
      advance(320);
      expect(screen.queryByTestId('surf-divider-x')).toBeNull();
      expect(document.body.style.cursor).toBe('');
    });

    it('leaves both panes 480 px while the right column has its own place', () => {
      act(() => useRightColumn.setState({ sides: ['session'], fits: true, open: true }));
      render(<SurfaceHost />);
      place(BOTH);
      fireEvent.pointerDown(divider());
      pointer('pointermove', 0);
      expect(share()).toBeCloseTo(0.52);
      pointer('pointermove', 1000);
      expect(share()).toBeCloseTo(0.48);
      pointer('pointerup');
    });

    it('steps with the arrow keys within the same limits, from a handle that clears the workspace', () => {
      render(<SurfaceHost />);
      place(BOTH);
      expect(handle()).toHaveStyle({ right: '0px', width: '9px' });
      fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
      expect(slide()).toBe('open');
      expect(share()).toBeCloseTo(0.52);
      act(() => useLayoutStore.getState().setTopFrac(0.68));
      fireEvent.keyDown(handle(), { key: 'ArrowRight' });
      expect(share()).toBeCloseTo(0.32);
    });
  });
});

it('switches between mounted panes below their combined minimum width', () => {
  place(BOTH);
  render(<App />);
  const draft = screen.getByRole('textbox', { name: 'Draft' });
  const workspace = screen.getByTestId('workspace');
  fireEvent.change(draft, { target: { value: 'half a draft' } });
  setRowWidth(640);
  expect(usable()).toEqual(['chat']);
  press('workspace');
  expect(usable()).toEqual(['workspace']);
  press('chat');
  expect(usable()).toEqual(['chat']);

  const agent = { chatId: 'chat-1', toolCallId: 'second', title: 'Second agent' };
  act(() => openSubagentTab({ ...agent, toolCallId: 'first', title: 'First agent' }));
  act(() => openSubagentTab(agent));
  expect(usable()).toEqual(['workspace']);
  emit({ type: 'activate-surface', surface: 'chat' });
  expect(usable()).toEqual(['chat']);
  act(() => openSubagentTab(agent, { focus: true }));
  expect(usable()).toEqual(['workspace']);

  setRowWidth(641);
  expect(usable()).toEqual(BOTH);
  expect(screen.getByTestId('workspace')).toBe(workspace);
  expect(screen.getByRole('textbox', { name: 'Draft' })).toBe(draft);
  expect(draft).toHaveValue('half a draft');
  const pane = useLayoutStore.getState().run?.panes.find((pane) => pane.active === 'agent-second');
  expect(pane?.tabs.map((tab) => tab.id)).toEqual(expect.arrayContaining(['agent-first', 'agent-second']));
});

it.each<[string, () => void]>([
  ['the rail', () => fireEvent.click(railButton('Workspace'))],
  ['its shortcut', () => press('workspace')],
  ['reveal-file', () => emit({ type: 'reveal-file', path: 'README.md' })],
  ['open-file', () => emit({ type: 'open-file', path: 'README.md' })],
  ['open-diff', () => emit({ type: 'open-diff', path: 'README.md' })],
])('%s shows the workspace in a narrow row, when it first opens and when it was behind the chat', (_name, open) => {
  setRowWidth(640);
  render(<App />);
  open();
  expect(usable()).toEqual(['workspace']);
  press('chat');
  expect(usable()).toEqual(['chat']);
  open();
  expect(usable()).toEqual(['workspace']);
});

it.each<[string, SurfaceId, SurfaceId[], () => void]>([
  ['the rail', 'workspace', ['chat'], () => fireEvent.click(railButton('Workspace'))],
  ['the rail', 'workspace', BOTH, () => fireEvent.click(railButton('Workspace'))],
  ['its shortcut', 'workspace', BOTH, () => press('workspace')],
  ['its shortcut', 'chat', BOTH, () => press('chat')],
])('%s leaves Settings for the %s in one go, with %j open', (_name, surface, open, go) => {
  place(open);
  act(() => useUiPrefs.getState().setSidebarView('settings'));
  render(<App />);
  expect(usable()).toEqual([]);
  go();
  expect(useUiPrefs.getState().sidebarView).toBe('chats');
  setRowWidth(640);
  expect(usable()).toEqual([surface]);
});
