/** The workspace's tabs, driven through the title bar segment that shows the first pane's. */
import { act, fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LaunchConfiguration, LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { claimTerminalFocus } from '@/features/terminal/terminal-focus';
import { editorBufferKey, htmlBufferKey, useEditorStore } from '@/store/editor';
import { useLayoutStore } from '@/store/layout';
import type { RunTab } from '@/store/run-pane';
import { onSurfaceIntent } from '@/store/surface-intents';

const launch = vi.hoisted(() => ({
  configs: [] as LaunchConfiguration[],
  configsState: 'ready',
  scopeStatuses: {} as Record<string, LaunchProcessStatus>,
  handleActivate: vi.fn(),
  handleStop: vi.fn(),
}));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'proj-1', chatId: 'chat-1' }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
  useKnownDaemonPort: () => 31415,
}));
vi.mock('@/features/run/use-launch-actions', () => ({ useLaunchActions: () => launch }));
const setUp = vi.hoisted(() => vi.fn());
vi.mock('@/features/run/use-set-up-launch-configs', async (original) => ({
  ...(await original<object>()),
  useSetUpLaunchConfigs: () => setUp,
}));

import { WorkspaceMoreTabs } from '../WorkspaceMoreTabs';
import { SurfaceRail } from '../SurfaceRail';
import { TitleBarWorkspace } from '../TitleBarWorkspace';

const render = (ui = <TitleBarWorkspace />) => rtlRender(ui, { wrapper: TooltipProvider });
const config = (name: string, preview = false) => ({ name, preview }) as LaunchConfiguration;
const SHELL: RunTab = { id: 'shell', kind: 'terminal', title: 'zsh' };
const WEB: RunTab = { id: 'web', kind: 'preview', title: 'Web', config: 'Web' };
const openTabs = (...tabs: RunTab[]) =>
  useLayoutStore.setState({ run: { dir: 'v', flex: [1, 1], panes: [{ id: 'pane-1', tabs, active: tabs[0]!.id }] } });
const pane = () => useLayoutStore.getState().run!.panes[0]!;
const tabIds = () => pane().tabs.map((tab) => tab.id);
const pill = (id: string) => screen.getByTestId(`workspace-tab-${id}`);
const title = (id: string) => screen.getByTestId(`workspace-tab-title-${id}`);
// Radix menu triggers open on pointerdown, not click.
const openMenu = () => fireEvent.pointerDown(screen.getByRole('button', { name: 'Open in workspace' }), { button: 0 });

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(launch, { configs: [], configsState: 'ready', scopeStatuses: {} });
  useLayoutStore.setState({
    layout: { top: ['chat', 'workspace'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: null,
  });
});
afterEach(() => vi.restoreAllMocks());

it('shows each tab by its type, whatever its process does, and a Stop on live launch tabs only', () => {
  launch.configs = [config('live'), config('booting'), config('idle')];
  launch.scopeStatuses = { live: 'running', booting: 'starting', idle: 'stopped' };
  const logs = (name: string): RunTab => ({ id: name, kind: 'console', title: name, config: name });
  openTabs(logs('live'), logs('booting'), logs('idle'), { ...SHELL, title: 'live' });
  render();

  for (const [id, glyph, stop] of [
    ['live', 'lucide-square-terminal', 'Stop live'],
    ['booting', 'lucide-square-terminal', 'Stop booting'],
    ['idle', 'lucide-square-terminal', undefined],
    ['shell', 'lucide-terminal', undefined],
  ] as const) {
    expect(pill(id).querySelector('svg'), id).toHaveClass(glyph);
    expect(within(pill(id)).queryByRole('button', { name: /^Stop/ })?.ariaLabel, id).toBe(stop);
  }

  fireEvent.click(screen.getByTestId('workspace-tab-stop-booting'));
  expect(launch.handleStop).toHaveBeenCalledWith(expect.objectContaining({ name: 'booting' }));
  expect(tabIds()).toEqual(['live', 'booting', 'idle', 'shell']);
  expect(pane().active).toBe('live');
});

it('selects a tab on click, keeps a preview on double-click, and closes a background tab without selecting it', () => {
  openTabs(
    { id: 'kept', kind: 'code', title: 'b.ts', path: 'b.ts', mode: 'permanent' },
    { id: 'peek', kind: 'code', title: 'a.ts', path: 'a.ts', mode: 'preview' },
    SHELL,
  );
  render();
  expect(title('kept')).not.toHaveClass('italic');
  expect(title('peek')).toHaveClass('italic');
  fireEvent.doubleClick(pill('peek'));
  expect(title('peek')).not.toHaveClass('italic');

  fireEvent.click(pill('shell'));
  expect(pill('shell')).toHaveAttribute('aria-selected', 'true');
  expect(claimTerminalFocus('shell')).toBe(true);
  fireEvent.click(pill('peek'));
  expect(pill('peek')).toHaveAttribute('aria-selected', 'true');
  expect(claimTerminalFocus('peek')).toBe(false);

  fireEvent.click(screen.getByTestId('workspace-tab-close-kept'));
  expect(tabIds()).toEqual(['peek', 'shell']);
  expect(pane().active).toBe('peek');
});

it('opens a launch config, a terminal or a blank URL tab from the +, in its own pane', async () => {
  const field = document.body.appendChild(document.createElement('input'));
  const receive = vi.fn(() => field.focus());
  const unsubscribe = onSurfaceIntent(receive);
  launch.configs = [config('Web', true), config('Sleeper')];
  launch.scopeStatuses = { Web: 'failed', Sleeper: 'running' };
  openTabs(SHELL);
  render();

  openMenu();
  expect(screen.getByTestId('workspace-pane-launch-Web-pane-1')).toHaveTextContent('WebFailed');
  expect(
    within(screen.getByTestId('workspace-pane-launch-Sleeper-pane-1')).getByLabelText('Working'),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('workspace-pane-launch-Sleeper-pane-1'));
  expect(launch.handleActivate).toHaveBeenCalledWith(expect.objectContaining({ name: 'Sleeper' }));

  openMenu();
  fireEvent.click(screen.getByTestId('workspace-pane-new-terminal-pane-1'));
  await waitFor(() => expect(receive).toHaveBeenLastCalledWith({ type: 'new-terminal', paneId: 'pane-1' }));

  openMenu();
  fireEvent.click(screen.getByTestId('workspace-pane-open-url-pane-1'));
  await waitFor(() => expect(receive).toHaveBeenLastCalledWith({ type: 'open-url-tab', paneId: 'pane-1' }));
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  await act(async () => new Promise((settled) => setTimeout(settled, 20)));
  expect(field).toHaveFocus();
  field.remove();
  expect(pill('shell')).toBeInTheDocument();
  unsubscribe();
});

it('offers the + with the first tab and a setup action when the project has no launches', async () => {
  render();
  expect(screen.queryByRole('tablist')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Open in workspace' })).toBeNull();
  act(() => openTabs(SHELL));
  openMenu();
  expect(screen.getByTestId('workspace-add-menu-pane-1')).toHaveAccessibleName('New tab');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Set up launch configurations' }));
  await waitFor(() => expect(setUp).toHaveBeenCalledOnce());
});

it('takes keyboard focus off the tab that had it, in either pane’s strip, when another is pressed', () => {
  openTabs(SHELL, WEB);
  render(
    <>
      <div role="tablist">
        <div role="tab" tabIndex={0} />
      </div>
      <TitleBarWorkspace />
    </>,
  );
  const [other, first, second] = screen.getAllByRole('tab') as [HTMLElement, HTMLElement, HTMLElement];
  for (const [name, focused, pressed, after] of [
    ['its own strip', first, second, document.body],
    ['the other pane’s strip', other, first, document.body],
    ['the pressed tab keeps it', first, first, first],
  ] as const) {
    focused.focus();
    // fireEvent returns false once the default (focusing the pressed tab) is prevented.
    expect(fireEvent.mouseDown(pressed), name).toBe(false);
    expect(after, name).toHaveFocus();
  }
});

it('is one tab stop: arrows move along it, and closing hands focus on, at the end to the Workspace toggle', () => {
  openTabs(SHELL, WEB);
  render(
    <>
      <SurfaceRail />
      <TitleBarWorkspace />
    </>,
  );
  expect([pill('shell').tabIndex, pill('web').tabIndex]).toEqual([0, -1]);
  for (const tab of screen.getAllByRole('tab')) expect(tab).toHaveAttribute('aria-keyshortcuts', 'Delete Backspace');

  pill('shell').focus();
  fireEvent.keyDown(pill('shell'), { key: 'ArrowRight' });
  expect(pill('web')).toHaveFocus();
  fireEvent.keyDown(pill('web'), { key: 'Backspace' });
  expect(tabIds()).toEqual(['shell']);
  expect(pill('shell')).toHaveFocus();
  fireEvent.keyDown(pill('shell'), { key: 'Backspace' });
  expect(screen.getByTestId('surface-rail-workspace')).toHaveFocus();
});

it('Home and End reach the ends, and Enter selects the focused tab', () => {
  openTabs(SHELL, WEB);
  render();
  pill('shell').focus();
  fireEvent.keyDown(pill('shell'), { key: 'End' });
  expect(pill('web')).toHaveFocus();
  expect(pane().active).toBe('shell');
  fireEvent.keyDown(pill('web'), { key: 'Enter' });
  expect(pane().active).toBe('web');
  fireEvent.keyDown(pill('web'), { key: 'Home' });
  expect(pill('shell')).toHaveFocus();
});

it.each<[string, KeyboardEventInit, boolean]>([
  ['a held key', { repeat: true }, true],
  ['⌘', { metaKey: true }, true],
  ['⌃', { ctrlKey: true }, true],
  ['⌥', { altKey: true }, true],
  ['⇧', { shiftKey: true }, true],
  ['focus nobody can see', {}, false],
])('Delete closes nothing with %s', (_, init, focusVisible) => {
  openTabs(SHELL, WEB);
  render();
  pill('web').focus();
  vi.spyOn(pill('web'), 'matches').mockReturnValue(focusVisible);
  fireEvent.keyDown(pill('web'), { key: 'Delete', ...init });
  expect(tabIds()).toEqual(['shell', 'web']);
});

it('shows the shortest distinct folder for each matching file name', () => {
  openTabs(
    ...['one/src', 'two/src'].map((id): RunTab => ({ id, kind: 'code', title: 'index.ts', path: id + '/index.ts' })),
  );
  render();
  expect(title('one/src')).toHaveTextContent('one/src/index.ts');
  expect(title('two/src')).toHaveTextContent('two/src/index.ts');
});

it('marks a file tab with unsaved edits until they are saved, an HTML file by where the daemon found it', () => {
  const htmlIdentity = JSON.stringify(['project', '/p/page.html']);
  openTabs(
    { id: 'ts', kind: 'code', title: 'a.ts', path: 'a.ts', mode: 'permanent' },
    { id: 'html', kind: 'code', title: 'page.html', path: 'page.html', mode: 'permanent', htmlIdentity },
  );
  render();
  const marked = () => screen.queryAllByRole('img', { name: 'Unsaved' }).map((dot) => dot.dataset.testid);
  expect(marked()).toEqual([]);
  const { setBuffer } = useEditorStore.getState();
  const keys = [editorBufferKey('a.ts', { projectId: 'proj-1' }), htmlBufferKey(htmlIdentity, 'proj-1')];
  act(() => keys.forEach((key) => setBuffer(key, 'x', true)));
  expect(marked()).toEqual(['workspace-tab-unsaved-ts', 'workspace-tab-unsaved-html']);
  act(() => keys.forEach((key) => setBuffer(key, 'x', false)));
  expect(marked()).toEqual([]);
});

it.each([
  ['its ×', () => fireEvent.click(screen.getByTestId('workspace-tab-close-shell'))],
  [
    'Close in its menu',
    () => {
      fireEvent.contextMenu(pill('shell'));
      fireEvent.click(screen.getByTestId('workspace-close-tab'));
    },
  ],
])('%s asks before it ends a terminal', async (_, close) => {
  openTabs(SHELL, WEB);
  render();
  close();
  expect(useConfirmBridge.getState().pending?.body).toContain('zsh');
  expect(tabIds()).toEqual(['shell', 'web']);
  await act(async () => useConfirmBridge.getState().resolve(true));
  expect(tabIds()).toEqual(['web']);
});

it('makes room for the folder that tells two files of one name apart', () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly report: ResizeObserverCallback) {}
      observe = () => this.report([{ contentRect: { width: 350 } } as ResizeObserverEntry], this as never);
      unobserve() {}
      disconnect() {}
    },
  );
  const files = (...paths: string[]) =>
    paths.map((path): RunTab => ({ id: path, kind: 'code', title: path.split('/').pop()!, path }));
  const shown = () => screen.getAllByRole('tab').length;
  openTabs(...files('a.ts', 'b.ts', 'c.ts', 'd.ts'));
  const { unmount } = render();
  expect(shown()).toBe(4);
  unmount();
  openTabs(...files('api/a.ts', 'lib/a.ts', 'src/a.ts', 'web/a.ts'));
  render();
  expect(shown()).toBeLessThan(4);
  expect(screen.getByTestId('workspace-more')).toBeVisible();
  vi.unstubAllGlobals();
});

it('opens a hidden tab by typing a path and pressing Enter', async () => {
  const tabs = Array.from({ length: 9 }, (_, i): RunTab => ({
    kind: 'diff',
    id: String(i),
    title: 'index.ts',
    path: `project-${i}/index.ts`,
  }));
  openTabs(SHELL, ...tabs);
  render(<WorkspaceMoreTabs tabs={tabs} paneId="pane-1" statuses={{}} />);
  fireEvent.pointerDown(screen.getByTestId('workspace-more'), { button: 0 });
  const search = await screen.findByRole('textbox', { name: 'Search tabs' });
  fireEvent.change(search, { target: { value: 'PROJECT-6' } });
  expect(screen.getAllByRole('menuitem')).toHaveLength(1);
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(pane().active).toBe('6');
});
