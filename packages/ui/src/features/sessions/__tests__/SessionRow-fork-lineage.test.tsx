// @vitest-environment jsdom

/** A fork's row: its indent under a listed parent, and the way to the parent from its hover card, over a real thread list. */
import type { ReactNode } from 'react';
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';

const getChat = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/chats', () => ({ getChat }));

import type { Project } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@/lib/api/http';
import { useDirectory } from '@/features/projects/bot-listings';
import { useProjectsStore } from '@/store/projects';
import { useForkLineageRow } from '../sidebar/use-fork-lineage-row';
import { SessionLineageProvider, useSessionLineageValue } from '../SessionLineageContext';
import { SessionRow } from '../SessionRow';
import { __resetParentChatCacheForTests } from '../use-parent-chat';
import { list, PORT, row, rowItem, SessionRowProviders } from './session-rows-fixture';

const parent = rowItem('alpha');
const fork = rowItem('beta', { parentChatId: 'alpha' });
const grandfork = rowItem('gamma', { parentChatId: 'beta' });
const sibling = rowItem('delta', { parentChatId: 'alpha' });

beforeEach(() => {
  getChat.mockReset();
  __resetParentChatCacheForTests();
});

it('indents a fork one step per level under a parent in its group', async () => {
  const ids = ['alpha', 'beta', 'gamma'];
  const lineage = { allItems: [parent, fork, grandfork], listedIds: new Set(ids), unfilteredIds: new Set(ids) };
  render(
    <SessionRowProviders>
      <SessionLineageProvider value={lineage}>
        <SessionRow item={parent} depth={0} />
        <SessionRow item={fork} depth={1} />
        <SessionRow item={grandfork} depth={2} />
      </SessionLineageProvider>
    </SessionRowProviders>,
  );
  await screen.findByText('gamma');
  expect(ids.map((id) => row(id)!.dataset.depth)).toEqual([undefined, '1', '2']);
  expect(getChat).not.toHaveBeenCalled();
});

it.each([
  { kind: 'different-group', listed: true, depth: 0 },
  { kind: 'filtered-out', listed: false, depth: 0 },
  { kind: 'linked', listed: true, depth: 1 },
] as const)('resolves a local parent in the $kind hover state', async ({ kind, listed, depth }) => {
  const local = { ...parent, id: '__LOCALID_x' };
  function Wrapper({ children }: { children: ReactNode }) {
    const groups = depth > 0 ? [{ items: [local, fork] }] : [{ items: [fork] }];
    if (depth === 0 && listed) groups.push({ items: [local] });
    const lineage = useSessionLineageValue([local, fork], groups);
    return (
      <SessionRowProviders>
        <SessionLineageProvider value={lineage}>{children}</SessionLineageProvider>
      </SessionRowProviders>
    );
  }

  getChat.mockResolvedValue({ status: 'active' });
  const { result } = renderHook(() => useForkLineageRow(fork, depth), { wrapper: Wrapper });
  await waitFor(() => expect(result.current?.parentState).toEqual({ kind, title: 'alpha' }));
  expect(getChat).not.toHaveBeenCalled();
});

const card = () => screen.queryByTestId('sessions-meta-card');

/** Focuses the fork's row with the keyboard, which opens its card. Its parent is not in its group. */
async function openCard({ known = true, listed = true } = {}) {
  const ids = [...(known ? ['alpha'] : []), 'beta', 'delta'];
  const lineage = {
    allItems: known ? [parent, fork, sibling] : [fork, sibling],
    listedIds: new Set(listed ? ['alpha'] : []),
    unfilteredIds: new Set(ids),
  };
  render(
    <SessionRowProviders>
      <SessionLineageProvider value={lineage}>
        <SessionRow item={fork} />
        <button type="button">After the row</button>
        <SessionRow item={sibling} />
      </SessionLineageProvider>
    </SessionRowProviders>,
  );
  await screen.findByText('beta');
  const user = userEvent.setup();
  const trigger = row('beta')!.querySelector('button')!;
  await user.tab();
  expect(trigger).toHaveFocus();
  const line = await screen.findByTestId('sessions-meta-card-forked-from');
  return { user, trigger, line, link: screen.queryByTestId('sessions-meta-card-open-parent')! };
}

/** jsdom knows neither `:hover` nor what a mouse does to `:focus-visible`. */
function pointTo(trigger: HTMLElement) {
  const item = trigger.closest('li')!;
  item.matches = ((selector: string) => selector === ':hover') as unknown as HTMLElement['matches'];
  trigger.matches = (() => false) as unknown as HTMLElement['matches'];
}

it.each([
  ['listed in another group', { listed: true }, 'alpha'],
  ['hidden by a filter', { listed: false }, 'alpha'],
])('names and opens a parent %s', async (_where, where, name) => {
  const { user, line, link } = await openCard(where);
  expect(line).toHaveTextContent(name);
  await user.click(link);
  await waitFor(() => expect(list.mainId).toBe('alpha'));
  expect(getChat).not.toHaveBeenCalled();
});

it.each([
  ['archived', () => getChat.mockResolvedValue({ status: 'archived', title: 'Old one' }), 'Old one (archived)'],
  ['deleted', () => getChat.mockRejectedValue(new ApiRequestError('not found', [], 404)), 'a deleted session'],
])('names an %s parent without a link, asking the daemon once for all its forks', async (_state, answer, name) => {
  answer();
  const { line, link } = await openCard({ known: false, listed: false });
  expect(line).toHaveTextContent(name);
  expect(link).toBeNull();
  expect(getChat).toHaveBeenCalledExactlyOnceWith(PORT, 'alpha');
});

it.each([
  ['Enter on the parent opens it', '{Enter}', 'alpha'],
  ['Escape stays in the chat', '{Escape}', undefined],
])('%s, and the card closes for good with the focus back on the row', async (_what, key, opens) => {
  const { user, trigger, link } = await openCard();
  const before = list.mainId;
  await user.tab();
  expect(link).toHaveFocus();
  await user.keyboard(key);

  await waitFor(() => expect(list.mainId).toBe(opens ?? before));
  await waitFor(() => expect(card()).toBeNull());
  expect(trigger).toHaveFocus();
  // Handing focus back to the row must not bring the card back with it.
  await new Promise((resolve) => setTimeout(resolve, 700));
  expect(card()).toBeNull();
});

it('keeps the card open as Tab goes in and back out, and closes it past the last link', async () => {
  const { user, trigger, link } = await openCard();
  await user.tab();
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(link).toHaveFocus();

  await user.tab({ shift: true });
  expect(trigger).toHaveFocus();
  expect(card()).not.toBeNull();

  await user.tab();
  await user.tab();
  expect(screen.getByRole('button', { name: 'After the row' })).toHaveFocus();
  await waitFor(() => expect(card()).toBeNull());
});

it('opens again on hover after a mouse click closed it', async () => {
  const { user, trigger, link } = await openCard();
  pointTo(trigger);
  await user.click(link);
  await waitFor(() => expect(card()).toBeNull());
  expect(trigger).toHaveFocus();

  await user.hover(trigger);
  expect(await screen.findByTestId('sessions-meta-card')).toBeTruthy();
});

it('stays closed while the name is being edited, and leaves Tab to the input', async () => {
  const { user, trigger } = await openCard();
  fireEvent.contextMenu(trigger);
  await user.click(await screen.findByTestId('sessions-ctx-rename'));
  const input = await screen.findByTestId('sessions-rename-input');
  pointTo(trigger);
  await user.hover(trigger);
  await new Promise((resolve) => setTimeout(resolve, 700));
  expect(card()).toBeNull();
  expect(input).toHaveFocus();

  await user.tab();
  expect(screen.queryByTestId('sessions-rename-input')).toBeNull();
});

it('names the coordinator that started a session with its project', async () => {
  useProjectsStore.setState({ projects: [{ id: 'proj-a', name: 'Northwind' } as Project] });
  const bots = [{ id: 'b', name: 'Coordinator', coordinator: true, chatId: 'alpha' }];
  useDirectory.setState({ entries: new Map([['proj-a', { loading: false, data: { bots } as never }]]) });
  const started = rowItem('beta', { createdByChatId: 'alpha' });
  const items = [parent, started];
  function Sidebar() {
    const lineage = useSessionLineageValue(items, []);
    return (
      <SessionLineageProvider value={lineage}>
        <SessionRow item={started} />
      </SessionLineageProvider>
    );
  }
  render(<Sidebar />, { wrapper: SessionRowProviders });
  await screen.findByText('beta');
  await userEvent.tab();
  expect(await screen.findByTestId('sessions-meta-card-started-by')).toHaveTextContent(
    'Started byNorthwind / Coordinator',
  );
  useDirectory.setState({ entries: new Map() });
});
