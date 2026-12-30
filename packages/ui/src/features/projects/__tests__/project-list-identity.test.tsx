// @vitest-environment jsdom
/** Rows own state (an open context menu, an inline rename), and it must follow the chat when activity reorders the list. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { chatToSessionItem } from '../../sessions/view-model/chat-to-thread-custom';
import { useSidebarPrefs } from '@/store/sidebar-prefs';

vi.mock('../bot-directory', () => ({
  useDirectBot: () => undefined,
  useOpenBot: () => vi.fn(),
  useDirectoryEntries: () => new Map(),
}));

import { list, row } from '../../sessions/__tests__/session-rows-fixture';
import { listed, show } from './project-list-harness';

const WEB = { projectId: 'web' };
const EARLIER = { alpha: WEB, beta: WEB, gamma: WEB };
const GAMMA_MOVED_UP = { gamma: WEB, alpha: WEB, beta: WEB };

beforeEach(() => {
  list.archived.length = 0;
  list.renamed.length = 0;
  useSidebarPrefs.setState({ folded: { web: false }, pinnedProjects: [], hiddenProjects: [] });
});

it('archives the session its menu was opened on, after activity moved it up the list', async () => {
  const { update } = await show({ chats: EARLIER });
  fireEvent.contextMenu(row('gamma')!);
  await screen.findByTestId('sessions-ctx-archive');

  const current = {
    id: 'gamma',
    title: 'gamma',
    projectId: 'web',
    adapterId: 'claude',
    status: 'active',
    temporary: false,
    noProject: false,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date().toISOString(),
  } as Chat;
  const archived: unknown[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const target = new URL(url);
    if (init.method === 'POST') archived.push([target.pathname, JSON.parse(init.body as string)]);
    return Response.json({ success: true, data: init.method === 'POST' ? {} : current });
  });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  await update({ chats: { ...GAMMA_MOVED_UP, gamma: chatToSessionItem(current).custom } });
  expect(listed()).toEqual(['gamma', 'alpha', 'beta']);
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByTestId('sessions-ctx-archive'));
    await act(async () => vi.advanceTimersByTimeAsync(6100));
  } finally {
    vi.useRealTimers();
  }

  expect(archived).toEqual([
    ['/api/chats/gamma/archive-idle', { expectedUpdatedAt: current.updatedAt, sideChat: null, keepWorktree: null }],
  ]);
});

it('keeps a rename, its text and its focus on its session as it moves up the list', async () => {
  const { update } = await show({ chats: EARLIER });
  fireEvent.contextMenu(row('gamma')!);
  await userEvent.click(await screen.findByTestId('sessions-ctx-rename'));
  const input = await screen.findByTestId<HTMLInputElement>('sessions-rename-input');
  await userEvent.clear(input);
  await userEvent.type(input, 'half typed');

  await update({ chats: GAMMA_MOVED_UP });
  const after = screen.getByTestId('sessions-rename-input');
  expect(row('gamma')!.contains(after)).toBe(true);
  expect(after).toHaveValue('half typed');
  expect(after).toHaveFocus();
  expect(list.renamed).toEqual([]);

  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(list.renamed).toEqual([['gamma', 'half typed']]));
});

it('gives the rename input the focus and the selected title once its menu has animated out', async () => {
  // jsdom runs no CSS animations, so fake one on the menu: it stays mounted until
  // `animationend`, as in the app. The delayed focus restore would then send focus back
  // to the element focused before it, and the input's blur would cancel the rename.
  const realStyle = window.getComputedStyle.bind(window);
  const style = vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
    if (!(el instanceof HTMLElement && el.dataset.slot === 'context-menu-content')) return realStyle(el, pseudo);
    // The menu's live style is cached at mount, so key off its state at read time.
    return new Proxy(realStyle(el, pseudo), {
      get: (t, k) => (k === 'animationName' ? (el.dataset.state === 'closed' ? 'exit' : 'none') : Reflect.get(t, k)),
    });
  });
  const outside = document.body.appendChild(document.createElement('button'));
  try {
    const user = userEvent.setup();
    await show({ chats: EARLIER });
    outside.focus();
    await user.pointer({ keys: '[MouseRight]', target: row('alpha')! });
    const rename = await screen.findByTestId('sessions-ctx-rename');
    const menu = rename.closest('[data-slot="context-menu-content"]')!;
    await user.click(rename);
    await new Promise((r) => setTimeout(r, 100));
    expect(menu.isConnected).toBe(true);
    expect(screen.queryByTestId('sessions-rename-input')).toBeNull();
    act(() => {
      const end = new Event('animationend', { bubbles: true });
      menu.dispatchEvent(Object.defineProperty(end, 'animationName', { value: 'exit' }));
    });

    const input = await screen.findByTestId<HTMLInputElement>('sessions-rename-input');
    await new Promise((r) => setTimeout(r, 100));
    expect(menu.isConnected).toBe(false);
    expect(screen.getByTestId('sessions-rename-input')).toBe(input);
    expect(input).toHaveFocus();
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 'alpha'.length]);
  } finally {
    style.mockRestore();
    outside.remove();
  }
});
