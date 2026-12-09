/**
 * SessionTabs — the strip over the pinned-preview-draft model: pins, then the
 * peek, then the unsent draft; pinning promotes the peek in place; closing
 * resolves the next active over the DISPLAYED order; and the tablist keyboard,
 * where closing takes one deliberate press on a visibly focused tab.
 */
import { fireEvent, render as rtlRender, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useUiPrefs } from '@/store/ui-prefs';
import { useSessionTabsStore } from '../store';
import type { TabsState } from '../tabs-model';
import { resetTabs, seedStrip, switchToThread } from './harness';

const newSession = vi.hoisted(() => vi.fn());
vi.mock('@assistant-ui/react', async (orig) => (await import('./aui-mock')).mockAui(await orig()));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [], loading: false, reloadProjects: () => {} }),
}));
vi.mock('@/features/sessions/use-fork-chat', () => ({ useForkChat: () => vi.fn() }));
vi.mock('@/features/side-chat/use-open-side-chat', () => ({ useOpenSideChat: () => vi.fn() }));
vi.mock('@/features/sessions/new-thread/use-start-new-session', () => ({ useStartNewSession: () => newSession }));

import { SessionTabs } from '../SessionTabs';

const render = () => rtlRender(<SessionTabs />, { wrapper: TooltipProvider });

const SESSIONS = [
  { id: 'chat-a', status: 'regular', custom: { projectId: 'proj-1' }, title: 'Fix the parser' },
  { id: 'chat-b', status: 'regular', custom: { projectId: 'proj-1' }, title: 'Write the docs' },
  { id: 'chat-p', status: 'regular', custom: { projectId: 'proj-2' }, title: 'Peek at history' },
];
const DRAFT = '__LOCALID_1';

/** Pinned a + b, previewing p — the arrangement every case below varies from. */
const seed = (active: string | null) => seedStrip(SESSIONS, active, ['chat-a', 'chat-b'], 'chat-p');
const tab = (id: string) => screen.getByTestId(`session-tab-${id}`);
const tabOrder = () => screen.queryAllByRole('tab').map((el) => el.getAttribute('data-testid')?.slice(12));
const tabs = () => useSessionTabsStore.getState();

beforeEach(() => {
  resetTabs();
  newSession.mockReset();
});

it.each<[string, TabsState, string[]]>([
  [
    'pins, then the preview, then the draft',
    { tabIds: ['chat-a', 'chat-b'], previewId: 'chat-p', draftId: DRAFT },
    ['chat-a', 'chat-b', 'chat-p', DRAFT],
  ],
  ['a lone preview', { tabIds: [], previewId: 'chat-p', draftId: null }, ['chat-p']],
  ['nothing open', { tabIds: [], previewId: null, draftId: null }, []],
])('renders %s, beside the + button', (_, state, order) => {
  seedStrip(SESSIONS, null, []);
  useSessionTabsStore.setState(state);

  render();

  expect(tabOrder()).toEqual(order);
  expect(screen.getByTestId('session-tabs-new')).toBeInTheDocument();
});

it('marks the preview italic, the draft as a kept-open new session, and the active tab as the one tab stop', () => {
  seed('chat-a');
  useSessionTabsStore.setState({ draftId: DRAFT });

  render();

  expect(['chat-a', 'chat-p', DRAFT].map((id) => tab(id).getAttribute('data-preview'))).toEqual([
    'false',
    'true',
    'false',
  ]);
  expect(screen.getByText('Peek at history').className).toContain('italic');
  expect(screen.getByText('Fix the parser').className).not.toContain('italic');
  expect(within(tab(DRAFT)).getByText('New Session').className).not.toContain('italic');
  expect(screen.getAllByRole('tab').map((el) => el.getAttribute('aria-selected'))).toEqual([
    'true',
    'false',
    'false',
    'false',
  ]);
  expect(screen.getAllByRole('tab').map((el) => el.tabIndex)).toEqual([0, -1, -1, -1]);
});

it('leads each tab with its status: needs you, running, or a quiet idle dot', () => {
  seedStrip(
    [
      { id: 'chat-a', status: 'regular', custom: { hasPending: true } },
      { id: 'chat-b', status: 'regular', custom: { displayStatus: 'working' } },
      SESSIONS[2]!,
    ],
    'chat-a',
    ['chat-a', 'chat-b', 'chat-p'],
  );

  render();

  expect(screen.getByTestId('session-tab-waiting-chat-a')).toBeInTheDocument();
  expect(screen.getByTestId('session-tab-status-chat-b')).toHaveAttribute('data-status', 'working');
  expect(screen.getByTestId('session-tab-status-chat-p')).toHaveAttribute('data-status', 'idle');
  expect(screen.getAllByRole('img').map((el) => el.getAttribute('aria-label'))).toEqual(['Needs you', 'Running']);
});

describe('pinning', () => {
  it('"Keep Open" moves the preview into the pinned set, last, without switching', () => {
    seed('chat-a');
    render();

    fireEvent.contextMenu(tab('chat-p'));
    fireEvent.click(screen.getByTestId('session-tab-ctx-keep-open'));

    expect(tabs()).toMatchObject({ tabIds: ['chat-a', 'chat-b', 'chat-p'], previewId: null });
    expect(switchToThread).not.toHaveBeenCalled();
  });

  it('double-click pins the preview and leaves a pinned tab alone', () => {
    seed('chat-a');
    render();

    fireEvent.doubleClick(tab('chat-b'));
    expect(tabs()).toMatchObject({ tabIds: ['chat-a', 'chat-b'], previewId: 'chat-p' });

    fireEvent.doubleClick(tab('chat-p'));
    expect(tabs()).toMatchObject({ tabIds: ['chat-a', 'chat-b', 'chat-p'], previewId: null });
  });
});

it('clicking the active tab switches nothing and brings back the Chats sidebar', () => {
  seed('chat-a');
  useUiPrefs.setState({ sidebarView: 'tasks' });
  render();

  fireEvent.click(tab('chat-a'));

  expect(switchToThread).not.toHaveBeenCalled();
  expect(useUiPrefs.getState().sidebarView).toBe('chats');
});

it.each<[string, string, string, string | null, string[], string | null]>([
  // name, active, closed → switched to, pins, preview
  ['the inactive preview empties only the slot', 'chat-a', 'chat-p', null, ['chat-a', 'chat-b'], null],
  ['the active preview falls back to the pin on its left', 'chat-p', 'chat-p', 'chat-b', ['chat-a', 'chat-b'], null],
  ['the active last pin activates the preview on its right', 'chat-b', 'chat-b', 'chat-p', ['chat-a'], 'chat-p'],
  ['an inactive pin keeps the active session', 'chat-a', 'chat-b', null, ['chat-a'], 'chat-p'],
])('closing %s', (_, active, closed, next, tabIds, previewId) => {
  seed(active);
  render();

  fireEvent.click(screen.getByTestId(`session-tab-close-${closed}`));

  expect(switchToThread.mock.calls).toEqual(next === null ? [] : [[next]]);
  expect(tabs()).toMatchObject({ tabIds, previewId });
  expect(newSession).not.toHaveBeenCalled();
});

it('closing the only open tab starts the new-session flow', () => {
  seedStrip(SESSIONS, 'chat-p', [], 'chat-p');
  render();

  fireEvent.click(screen.getByTestId('session-tab-close-chat-p'));

  expect(newSession).toHaveBeenCalledTimes(1);
  expect(switchToThread).not.toHaveBeenCalled();
});

describe('keyboard', () => {
  it('moves focus with the arrows, Home and End, stops at the ends, and selects with Enter', () => {
    seed('chat-a');
    render();
    tab('chat-a').focus();

    fireEvent.keyDown(tab('chat-a'), { key: 'ArrowRight' });
    expect(tab('chat-b')).toHaveFocus();
    fireEvent.keyDown(tab('chat-b'), { key: 'End' });
    fireEvent.keyDown(tab('chat-p'), { key: 'ArrowRight' });
    expect(tab('chat-p')).toHaveFocus();
    fireEvent.keyDown(tab('chat-p'), { key: 'Home' });
    expect(tab('chat-a')).toHaveFocus();
    expect(switchToThread).not.toHaveBeenCalled();

    fireEvent.keyDown(tab('chat-a'), { key: 'ArrowRight' });
    fireEvent.keyDown(tab('chat-b'), { key: 'Enter' });
    expect(switchToThread).toHaveBeenCalledWith('chat-b');
  });

  it.each<[string, string, string[], string, string]>([
    // name, key, pins, closed → focused
    ['a middle tab with Delete', 'Delete', ['chat-a', 'chat-b'], 'chat-b', 'session-tab-chat-p'],
    ['a middle tab with Backspace', 'Backspace', ['chat-a', 'chat-b'], 'chat-b', 'session-tab-chat-p'],
    ['the last tab', 'Delete', ['chat-a', 'chat-b'], 'chat-p', 'session-tab-chat-b'],
    ['the only tab', 'Delete', ['chat-a'], 'chat-a', 'session-tabs-new'],
  ])('closes %s and moves focus to what takes its place', (_, key, tabIds, closed, focused) => {
    seedStrip(SESSIONS, 'chat-a', tabIds, tabIds.length > 1 ? 'chat-p' : null);
    render();
    tab(closed).focus();

    fireEvent.keyDown(tab(closed), { key });

    expect(screen.queryByTestId(`session-tab-${closed}`)).toBeNull();
    expect(screen.getByTestId(focused)).toHaveFocus();
  });

  it('closes one tab per press: a held key stops at the first', () => {
    seed('chat-a');
    render();
    tab('chat-a').focus();

    fireEvent.keyDown(tab('chat-a'), { key: 'Delete' });
    expect(tab('chat-b')).toHaveFocus();
    fireEvent.keyDown(tab('chat-b'), { key: 'Delete', repeat: true });

    expect(tabs().tabIds).toEqual(['chat-b']);
  });

  it.each<[string, string, Record<string, boolean>, boolean]>([
    ['Backspace with meta', 'Backspace', { metaKey: true }, true],
    ['Backspace with ctrl', 'Backspace', { ctrlKey: true }, true],
    ['Backspace with alt', 'Backspace', { altKey: true }, true],
    ['Backspace with shift', 'Backspace', { shiftKey: true }, true],
    ['Delete without visible focus', 'Delete', {}, false],
    ['Backspace without visible focus', 'Backspace', {}, false],
  ])('ignores %s', (_, key, modifiers, focusVisible) => {
    seed('chat-a');
    render();
    tab('chat-b').focus();
    vi.spyOn(tab('chat-b'), 'matches').mockReturnValue(focusVisible);

    fireEvent.keyDown(tab('chat-b'), { key, ...modifiers });

    expect(tabs().tabIds).toEqual(['chat-a', 'chat-b']);
  });

  it('takes keyboard focus off a tab when another is pressed, so Backspace cannot close the first one', () => {
    seed('chat-a');
    render();
    tab('chat-a').focus();

    fireEvent.mouseDown(tab('chat-b'));

    expect(tab('chat-a')).not.toHaveFocus();
    expect(tab('chat-b')).toHaveAttribute('aria-keyshortcuts', 'Delete Backspace');
  });
});
