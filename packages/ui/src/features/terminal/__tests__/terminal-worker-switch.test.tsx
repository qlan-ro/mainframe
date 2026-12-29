/** Terminals run on this Mac: a worker switch leaves them running, and their tab usable once the person is back. */
import {
  BLOG,
  inUnsent,
  leaveServerIn,
  linesOf,
  open,
  press,
  pressEnterIn,
  SHOP,
  startServer,
  visibleTab,
  type Pty,
} from './terminal-switch-fixture';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { getCachedTerminal } from '../terminal-cache-lifecycle';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useLayoutStore } from '@/store/layout';

const hiddenTab = ({ id }: Pty) => screen.queryByTestId(`run-terminal-${id}`);
async function expectUsable(server: Pty) {
  expect((await visibleTab(server)).style.visibility).toBe('visible');
  expect(server.alive).toBe(true);
  pressEnterIn(server);
  expect(server.typed).toBe('\r');
}

it('leaves a server running while a session on another worker is open, and its terminal usable after', async () => {
  const server = await startServer();
  await open('far');
  expect(server.alive).toBe(true);
  expect(screen.queryByTestId(`run-terminal-${server.id}`)).toBeNull();
  server.handlers.onData(new TextEncoder().encode('GET / 200\r\n'));

  await open('s');
  expect((await visibleTab(server)).style.visibility).toBe('visible');
  await waitFor(() => expect(linesOf(server)).toBe('ready on :3000\nGET / 200'));
  pressEnterIn(server);
  expect(server.typed).toBe('\r');

  const pane = useLayoutStore.getState().run!.panes[0]!;
  act(() => useLayoutStore.getState().closeRunTab(pane.id, server.id));
  expect(server.alive).toBe(false);
});

it('gives the terminal of an unsent session to the next one on its worker', async () => {
  await press('new session');
  await waitFor(() => expect(useLayoutStore.getState().activeSessionId).toMatch(/^__LOCALID_/));
  const server = await startServer();
  await open('far');
  expect(server.alive).toBe(true);
  await open('s');
  expect(screen.queryByTestId(`run-terminal-${server.id}`)).toBeNull();
  await press('new session');
  await visibleTab(server);
  pressEnterIn(server);
  expect(server.typed).toBe('\r');
});

it.each([
  ['its project', 'New in Shop', SHOP],
  ['no project', 'New without a project', null],
])(
  'keeps a server of an unsent session in %s through the app’s own New, and shows it there',
  async (_, action, scope) => {
    const server = await leaveServerIn(action, scope);
    await press(action);
    await expectUsable(server);
  },
);

it('keeps it through a New without a project, and shows it once its project is picked', async () => {
  const server = await leaveServerIn('New in Shop', SHOP);
  await press('New');
  await inUnsent(null);
  expect(hiddenTab(server)).toBeNull();
  await press('pick Shop');
  await expectUsable(server);
});

it.each([
  ['a session of another project', 'New in Blog', BLOG, 'New in Shop', SHOP],
  ['a session of a project, when it had none', 'New in Shop', SHOP, 'New without a project', null],
])(
  'leaves it out of %s that is sent, for the next one in its own place',
  async (_, other, otherScope, own, ownScope) => {
    const server = await leaveServerIn(own, ownScope);
    await press(other);
    await inUnsent(otherScope);
    await press('send');
    await waitFor(() => expect(useLayoutStore.getState().activeSessionId).toBe('sent'));
    expect(server.alive).toBe(true);
    expect(JSON.stringify([...useLayoutStore.getState().sessions])).not.toContain(server.id);
    await press(own);
    await expectUsable(server);
  },
);

it('keeps one that waits when New replaces the unsent session on screen, whose own terminal ends', async () => {
  const waiting = await leaveServerIn('New in Shop', SHOP);
  await press('New in Blog');
  await inUnsent(BLOG);
  const onScreen = await startServer();
  await press('New in Shop');
  await expectUsable(waiting);
  expect(onScreen.alive).toBe(false);
});

it('ends one that waits when its worker is removed', async () => {
  await open('far');
  await press('new session');
  await inUnsent(null);
  const remote = await startServer();
  await open('s');
  expect(remote.alive).toBe(true);
  await press('remove studio');
  await waitFor(() => expect(remote.alive).toBe(false));
});

it('ends the terminals of a removed worker’s sessions, which nothing leads to any more, and no others', async () => {
  const server = await startServer();
  await open('far');
  const remote = await startServer();
  await press('remove studio');
  await waitFor(() => expect(remote.alive).toBe(false));
  expect(server.alive).toBe(true);
  await waitFor(() => expect(screen.getByTestId('place')).toHaveTextContent('local:'));
  await open('s');
  await visibleTab(server);
});

it('asks for a note beside a quoted selection, and adds both to the current draft without typing anything into the terminal', async () => {
  const server = await startServer();
  const term = getCachedTerminal(server.id)!.term;
  act(() => term.select(0, 0, 14));
  await screen.findByTestId('terminal-quote');
  await press('Quote');
  expect(await screen.findByRole('dialog')).toHaveTextContent('1 line of output');
  fireEvent.change(screen.getByTestId('picked-note-input'), { target: { value: 'Starts too late' } });
  fireEvent.click(screen.getByTestId('picked-note-save'));
  const quotes = Object.values(useDraftContent.getState().byThread).flat();
  const source = expect.stringMatching(/^From the output of Terminal at \d/);
  expect(quotes).toContainEqual(expect.objectContaining({ quote: 'ready on :3000', source, note: 'Starts too late' }));
  expect(server.typed).toBe('');
  expect(term.hasSelection()).toBe(false);
});
