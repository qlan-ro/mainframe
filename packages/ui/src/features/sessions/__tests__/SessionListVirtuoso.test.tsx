// @vitest-environment jsdom

/**
 * The windowed list's row identity. Rows own state (an open context menu, an
 * inline rename), and it must follow the session when an agent's activity
 * reorders the list under it. Real rows over the real Virtuoso; jsdom lays
 * nothing out, so its mock context supplies the sizes.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { VirtuosoMockContext } from 'react-virtuoso';
import { SidebarScrollRegion } from '@/features/shared/SidebarScrollRegion';
import type { SessionGroupResult } from '../view-model/group-sessions';
import { SessionList } from '../SessionList';
import { list, row, rowItem, SessionRowProviders } from './session-rows-fixture';

type Groups = [label: string, ids: string[]][];

const tree = (groups: Groups) => (
  <VirtuosoMockContext.Provider value={{ viewportHeight: 600, itemHeight: 28 }}>
    <SessionRowProviders>
      <SidebarScrollRegion>
        <SessionList
          groups={groups.map(([label, ids]): SessionGroupResult => ({
            label,
            items: ids.map((id) => rowItem(id)),
            depths: {},
          }))}
        />
      </SidebarScrollRegion>
    </SessionRowProviders>
  </VirtuosoMockContext.Provider>
);

async function mount(groups: Groups) {
  const view = render(tree(groups));
  await waitFor(() => expect(row('alpha')).toBeTruthy());
  return { reorder: (next: Groups) => act(async () => view.rerender(tree(next))) };
}

const order = () => screen.getAllByTestId('sessions-row').map((r) => r.getAttribute('data-chat-id'));
const EARLIER: Groups = [
  ['Today', ['alpha']],
  ['Earlier', ['beta', 'gamma', 'delta']],
];
const GAMMA_MOVED_UP: Groups = [
  ['Today', ['gamma', 'alpha']],
  ['Earlier', ['beta', 'delta']],
];

beforeEach(() => {
  list.archived.length = 0;
  list.renamed.length = 0;
});

it('archives the session its menu was opened on, after the session moved to another group', async () => {
  const { reorder } = await mount(EARLIER);
  fireEvent.contextMenu(row('gamma')!);
  await screen.findByTestId('sessions-ctx-archive');

  await reorder(GAMMA_MOVED_UP);
  expect(order()).toEqual(['gamma', 'alpha', 'beta', 'delta']);
  await userEvent.click(screen.getByTestId('sessions-ctx-archive'));

  await waitFor(() => expect(list.archived).toEqual(['gamma']));
});

it('keeps a rename, its text and its focus on its session as it moves to another group', async () => {
  const { reorder } = await mount(EARLIER);
  fireEvent.contextMenu(row('gamma')!);
  await userEvent.click(await screen.findByTestId('sessions-ctx-rename'));
  const input = await screen.findByTestId<HTMLInputElement>('sessions-rename-input');
  await userEvent.clear(input);
  await userEvent.type(input, 'half typed');

  await reorder(GAMMA_MOVED_UP);
  const after = screen.getByTestId('sessions-rename-input');
  expect(row('gamma')!.contains(after)).toBe(true);
  expect(after).toHaveValue('half typed');
  expect(after).toHaveFocus();
  expect(list.renamed).toEqual([]);

  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(list.renamed).toEqual([['gamma', 'half typed']]));
});

it('lists both of two projects that share a name', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  await mount([
    ['Pinned', ['delta']],
    ['web', ['alpha', 'beta']],
    ['web', ['gamma']],
  ]);

  expect(order()).toEqual(['delta', 'alpha', 'beta', 'gamma']);
  expect(screen.getAllByTestId('sessions-group-header-web')).toHaveLength(2);
  expect(error.mock.calls.flat().join(' ')).not.toContain('same key');
  error.mockRestore();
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
    await mount(EARLIER);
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
