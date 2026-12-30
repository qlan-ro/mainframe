/** Which language-server sockets stay open while an unsent session moves between folders. Only the socket is fake. */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/lib/host', () => ({ getHost: () => ({ daemon: { port: async () => 31415 } }) }));
vi.mock('@/lib/api/files', () => ({ resolvePath: vi.fn(async () => ({ absolute: '/src' })) }));

import { useWorkspaceSymbols } from '@/features/palette/use-workspace-symbols';
import { rebindLspToActiveDaemon } from '@/lib/lsp';
import { useLspConnection } from '../use-lsp-connection';

const API = '/src/api';
const DOCS = '/src/docs';

let sockets: FakeSocket[] = [];
let answering = true;

class FakeSocket {
  static readonly OPEN = 1;
  readyState = FakeSocket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: string) {
    sockets.push(this);
    if (answering) queueMicrotask(() => this.onopen?.());
  }
  send(data: string) {
    const { id } = JSON.parse(data) as { id?: number };
    if (id !== undefined) queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ id, result: [] }) }));
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
}

const open = () =>
  sockets
    .filter(({ readyState }) => readyState === FakeSocket.OPEN)
    .map(({ url }) => new URL(url).searchParams.get('folder') ?? new URL(url).searchParams.get('chatId'));
const settle = (ms = 50) => act(() => vi.advanceTimersByTimeAsync(ms));

type Place = { folder?: string; chatId?: string };
const editor = (place: Place) =>
  renderHook(
    ({ folder, chatId }: Place) =>
      useLspConnection({ projectId: 'p1', language: 'typescript', projectPath: '/src', chatId, draftFolder: folder }),
    { initialProps: place },
  );
const symbolSearch = (folder: string) =>
  renderHook(
    ({ enabled }) =>
      useWorkspaceSymbols({
        port: 31415,
        projectId: 'p1',
        projectPath: '/src',
        draftFolder: folder,
        term: 'x',
        enabled,
      }),
    { initialProps: { enabled: true } },
  );

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  answering = true;
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('fetch', async () => Response.json({ success: false }));
});
afterEach(async () => {
  cleanup();
  await rebindLspToActiveDaemon();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('closes the connection of a folder the session left, and the last one when the session goes', async () => {
  const session = editor({ folder: API });
  await settle();
  expect(open()).toEqual([API]);
  session.rerender({ folder: DOCS });
  await settle();
  expect(open()).toEqual([DOCS]);
  session.rerender({ folder: API });
  await settle();
  expect(open()).toEqual([API]);
  session.unmount();
  await settle();
  expect(open()).toEqual([]);
});

it('closes a connection that was still being made when the session left its folder', async () => {
  answering = false;
  const session = editor({ folder: API });
  await settle();
  answering = true;
  session.rerender({ folder: DOCS });
  await settle();
  act(() => sockets[0]!.onopen?.());
  await settle();
  expect(open()).toEqual([DOCS]);
});

it('closes a connection that was still being made when the app moved to another daemon', async () => {
  const session = editor({ folder: API });
  await settle();
  answering = false;
  session.rerender({ folder: DOCS });
  await settle();
  await act(rebindLspToActiveDaemon);
  session.unmount();
  await settle();
  act(() => sockets[1]!.onopen?.());
  await settle();
  expect(open()).toEqual([]);
});

it('closes a connection that takes too long, even if it opens later', async () => {
  answering = false;
  const session = editor({ folder: API });
  await settle(15_100);
  expect(open()).toEqual([]);
  session.unmount();
});

it('keeps a folder another editor still shows, without connecting again', async () => {
  const [first, second] = [editor({ folder: API }), editor({ folder: API })];
  await settle();
  first.unmount();
  await settle();
  expect(open()).toEqual([API]);
  second.unmount();
  const next = editor({ folder: API });
  await settle();
  expect(open()).toEqual([API]);
  expect(sockets).toHaveLength(1);
  next.unmount();
  await settle();
  expect(open()).toEqual([]);
});

it('leaves the connection of the project’s chats alone', async () => {
  const chat = editor({ chatId: 'chat-1' });
  await settle();
  const draft = editor({ folder: API });
  await settle();
  draft.unmount();
  chat.unmount();
  await settle();
  expect(open()).toEqual(['chat-1']);
});

it('closes the connection a symbol search made', async () => {
  const search = symbolSearch(API);
  await settle(300);
  expect(open()).toEqual([API]);
  search.rerender({ enabled: false });
  await settle();
  expect(open()).toEqual([]);
});

it('leaves the connection a symbol search shared with an editor', async () => {
  const session = editor({ folder: DOCS });
  await settle();
  const other = symbolSearch(DOCS);
  await settle(300);
  other.unmount();
  await settle();
  expect(open()).toEqual([DOCS]);
  session.unmount();
});
