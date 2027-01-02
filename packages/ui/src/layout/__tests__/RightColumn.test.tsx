/** The right column: when it has a place of its own, what sends it away while it floats, and what it lists. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const identity = vi.hoisted(() => ({
  chatId: 'chat-9' as string | undefined,
  projectId: 'p' as string | undefined,
  noProject: false,
}));
const context = vi.hoisted(() => ({ skillFiles: [] as object[], globalFiles: [], projectFiles: [], attachments: [] }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({ ...identity }) }));
vi.mock('@/features/sessions/use-session-context', () => ({ useSessionContext: () => ({ context }) }));
vi.mock('@/features/session-panel/use-activity-entries', () => ({ useActivityEntries: () => ({ entries: [] }) }));
vi.mock('@/features/session-panel/derive-session-items', () => ({ deriveSessionItems: () => [] }));
vi.mock('@/features/session-panel/context-groups', () => ({ deriveContextFiles: () => [{ scope: 'global' }] }));
vi.mock('@/features/turn-bookmarks/use-bookmarks', () => ({ useBookmarks: () => ({ rows: [] }) }));
vi.mock('@/features/chat/runtime/chat-extras', () => ({ useChatExtrasSelector: () => undefined }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAuiState: () => undefined,
}));
vi.mock('@/features/files/FilesPanel', () => ({ FilesPanel: () => <button>rate-limiter.ts</button> }));
function stub(key: string) {
  return ({ port }: { port?: number }) => <div data-section={key}>{port}</div>;
}
vi.mock('@/features/session-panel/PullRequestsSection', () => ({ PullRequestsSection: stub('prs') }));
vi.mock('@/features/session-panel/PlanSection', () => ({
  PlanSection: (plan: { open: boolean; onToggle: () => void }) => (
    <button data-section="plan" aria-label="Steps" aria-expanded={plan.open} onClick={plan.onToggle} />
  ),
}));
vi.mock('@/features/session-panel/ActivitySection', () => ({ ActivitySection: stub('activity') }));
vi.mock('@/features/session-panel/BookmarksSection', () => ({ BookmarksSection: stub('bookmarks') }));
vi.mock('@/features/session-panel/LaunchSection', () => ({ LaunchSection: stub('launch') }));
vi.mock('@/features/session-panel/ContextSections', () => ({
  SessionContextProvider: ({ children }: { children: ReactNode }) => children,
  MemorySection: stub('memory'),
  MentionsSection: stub('mentions'),
  SkillsSection: stub('skills'),
  AttachmentsSection: stub('attachments'),
}));
vi.mock('@/features/session-panel/TasksSection', () => ({ TasksSection: stub('tasks') }));

import { TooltipProvider } from '@/components/ui/tooltip';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useDirectory, type Listing } from '@/features/projects/bot-listings';
import { OVERLAY_SELECTOR } from '@/lib/host/tauri/page-view/use-preview-occlusion';
import { useLayoutStore } from '@/store/layout';
import { useRightColumn } from '@/store/right-column';
import { subscribeToFileIntents } from '@/store/intent-subscriber';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useUiPrefs } from '@/store/ui-prefs';
import { RightColumn } from '../RightColumn';

let width = 0;
const observers = new Set<() => void>();
class FakeResizeObserver {
  constructor(readonly notify: (entries: object[]) => void) {
    observers.add(this.tell);
  }
  tell = () => this.notify([{ contentRect: { width } }]);
  observe = () => {};
  unobserve = () => {};
  disconnect = () => observers.delete(this.tell);
}
function setWidth(next: number) {
  width = next;
  act(() => observers.forEach((tell) => tell()));
}

function Window() {
  const workspace = useLayoutStore((s) => s.layout.top.includes('workspace'));
  const [host, setHost] = useState<HTMLElement | null>(null);
  return (
    <div ref={setHost}>
      <button>Elsewhere</button>
      <RightColumn host={host} workspace={workspace} />
    </div>
  );
}
function show({ workspace = false } = {}) {
  act(() =>
    useLayoutStore.setState({
      activeSessionId: identity.chatId ?? 'draft',
      layout: { top: workspace ? ['chat', 'workspace'] : ['chat'], topFlex: {} },
    }),
  );
  return render(<Window />, {
    wrapper: ({ children }) => (
      <DaemonPortProvider port={31415}>
        <TooltipProvider>{children}</TooltipProvider>
      </DaemonPortProvider>
    ),
  });
}
const mode = () => screen.queryByTestId('right-column')?.getAttribute('data-mode') ?? 'away';
const toggle = () => screen.getByTestId('right-column-toggle');
const sections = () => [...document.querySelectorAll('[data-section]')].map((el) => el.getAttribute('data-section'));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => DOMRect.fromRect({ width }));
  width = 0;
  observers.clear();
  Object.assign(identity, { chatId: 'chat-9', projectId: 'p', noProject: false });
  context.skillFiles = [];
  useUiPrefs.setState({ sessionPanelSections: {}, sessionPanelHiddenSections: [] });
  useRightColumn.setState({ side: 'session', open: true, floating: false, fits: false, sides: [] });
  useDirectory.setState({ entries: new Map() });
});
afterEach(() => vi.restoreAllMocks());

it.each([
  ['the chat alone', false, 780],
  ['the chat and the workspace', true, 1261],
])('has its own place once %s keep 480 px each', (_name, workspace, room) => {
  show({ workspace });
  setWidth(room - 1);
  expect(mode()).toBe('away');
  setWidth(room);
  expect(mode()).toBe('inline');
  fireEvent.click(toggle());
  expect(mode()).toBe('away');
});

it('opens on the side used last, with Files only beside an open workspace', async () => {
  const { unmount } = show({ workspace: true });
  setWidth(1400);
  await userEvent.click(screen.getByRole('tab', { name: 'Files' }));
  expect(screen.getByRole('button', { name: 'rate-limiter.ts' })).toBeVisible();
  fireEvent.click(toggle());
  fireEvent.click(toggle());
  expect(screen.getByRole('complementary', { name: 'Files' })).toBeVisible();
  unmount();
  show();
  setWidth(1400);
  expect(screen.queryByRole('tab')).toBeNull();
  expect(screen.getByRole('complementary', { name: 'Session' })).toBeVisible();
});

describe('beside the chat alone, once the workspace opens', () => {
  let unsubscribe: () => void;
  beforeEach(() => {
    unsubscribe = subscribeToFileIntents();
    show();
  });
  afterEach(() => unsubscribe());

  it.each([
    ['a file to reveal', 1100, 'overlay', () => emitSurfaceIntent({ type: 'reveal-file', path: 'a.ts' })],
    ['a file to reveal', 1400, 'inline', () => emitSurfaceIntent({ type: 'reveal-file', path: 'a.ts' })],
    ['Show or hide files', 1100, 'overlay', () => emitSurfaceIntent({ type: 'toggle-workspace-files' })],
  ])('shows Files for %s at %i px', (_name, room, expected, ask) => {
    setWidth(room);
    expect(mode()).toBe('inline');
    act(ask);
    expect(screen.getByRole('complementary', { name: 'Files' })).toBeVisible();
    expect(mode()).toBe(expected);
  });

  it('gives its place up when nobody asked for it', () => {
    setWidth(1100);
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    act(() => useLayoutStore.getState().toggleSurface('workspace'));
    expect(mode()).toBe('away');
  });
});

describe('floating over a narrow window', () => {
  beforeEach(() => {
    show({ workspace: true });
    setWidth(1100);
    fireEvent.click(toggle());
    expect(mode()).toBe('overlay');
  });
  it('stays for a press inside it', () => {
    fireEvent.pointerDown(screen.getByRole('tab', { name: 'Files' }));
    expect(mode()).toBe('overlay');
  });
  it.each([
    ['a press elsewhere', () => fireEvent.pointerDown(screen.getByText('Elsewhere'))],
    ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['a file that opens', () => act(() => emitSurfaceIntent({ type: 'open-file', path: 'a.ts' }))],
  ])('leaves on %s, and gives the focus back to its button', async (_name, leave) => {
    toggle().focus();
    leave();
    expect(mode()).toBe('away');
    await waitFor(() => expect(toggle()).toHaveFocus());
  });
});

it('stays closed on an Overview page, where it holds only Files', () => {
  const data = { bots: [{ id: 'coordinator', coordinator: true, chatId: 'chat-9' }] } as Listing['data'];
  useDirectory.setState({ entries: new Map([['p', { data } as Listing]]) });
  show({ workspace: true });
  setWidth(2400);
  expect(mode()).toBe('away');
  fireEvent.click(toggle());
  const floating = screen.getByRole('complementary', { name: 'Files' });
  expect(floating).toHaveAttribute('data-mode', 'overlay');
  // A web page drawn above the DOM steps aside for it.
  expect(floating.matches(OVERLAY_SELECTOR)).toBe(true);
});

it('has nothing to show for a chat without a project until the chat has something of its own', () => {
  Object.assign(identity, { projectId: undefined, noProject: true });
  const { unmount } = show();
  setWidth(1400);
  expect(screen.queryByTestId('right-column-toggle')).toBeNull();
  expect(mode()).toBe('away');
  unmount();
  context.skillFiles = [{ path: '/s.md' }];
  show();
  setWidth(1400);
  expect(mode()).toBe('inline');
});

it('comes back for Activity with that section turned back on', () => {
  useUiPrefs.setState({ sessionPanelHiddenSections: ['activity'] });
  show();
  setWidth(600);
  act(() => useRightColumn.getState().revealActivity());
  expect(mode()).toBe('overlay');
  expect(sections()).toContain('activity');
});

describe('the Session side', () => {
  it('lists every section in order, and only the project’s before the first message', () => {
    const { unmount } = show();
    setWidth(1600);
    expect(sections().join(' ')).toBe('prs plan activity bookmarks launch memory mentions skills attachments tasks');
    const onPort = screen.getAllByText('31415').map((el) => el.getAttribute('data-section'));
    expect(onPort).toEqual(['launch', 'attachments']);
    const plan = screen.getByRole('button', { name: 'Steps' });
    expect(plan).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(plan);
    expect(plan).toHaveAttribute('aria-expanded', 'true');
    expect(useUiPrefs.getState().sessionPanelSections).toEqual({ plan: true });

    unmount();
    identity.chatId = undefined;
    show();
    setWidth(1600);
    expect(sections()).toEqual(['memory', 'skills', 'tasks']);
    act(() => useUiPrefs.setState({ sessionPanelHiddenSections: ['memory', 'skills', 'tasks'] }));
    expect(screen.getByTestId('session-panel-none')).toHaveTextContent('Every section is turned off');
  });

  it('turns a section off and on from the Sections menu, which stays open', async () => {
    show();
    setWidth(1600);
    await userEvent.click(screen.getByRole('button', { name: 'Sections' }));
    const labels = screen.getAllByRole('menuitemcheckbox').map((item) => item.textContent);
    expect(labels.join(', ')).toBe(
      'Pull requests, Plan, Activity, Bookmarks, Launch, Memory files, Mentioned files, Skills, Attachments, Project tasks',
    );
    const launch = () => screen.getByRole('menuitemcheckbox', { name: 'Launch' });
    await userEvent.click(launch());
    expect(launch()).not.toBeChecked();
    expect(sections()).not.toContain('launch');
    await userEvent.click(launch());
    expect(sections()).toContain('launch');
  });
});
