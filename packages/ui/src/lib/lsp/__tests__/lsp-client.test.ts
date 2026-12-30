import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resolvePath } from '../../api/files';
import { setActiveDaemon } from '../../daemon/active-daemon';
import { LspClientManager } from '../lsp-client';

vi.mock('../../api/files', () => ({ resolvePath: vi.fn() }));

interface Frame {
  id?: number;
  method?: string;
  params?: unknown;
}

/** A language server that answers `initialize` and leaves every other request to the test. */
class FakeServer {
  static readonly OPEN = 1;
  static last: FakeServer;
  readyState = FakeServer.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  close = vi.fn();
  received: Frame[] = [];

  constructor(readonly url: string) {
    FakeServer.last = this;
  }
  send(data: string): void {
    const frame = JSON.parse(data) as Frame;
    this.received.push(frame);
    if (frame.method === 'initialize') queueMicrotask(() => this.emit({ id: frame.id, result: { capabilities: {} } }));
  }
  emit(frame: object): void {
    this.onmessage?.({ data: JSON.stringify({ jsonrpc: '2.0', ...frame }) });
  }
  answer(result: unknown): void {
    this.emit({ id: this.received[this.received.length - 1]!.id, result });
  }
}

const PROJECT = '/home/user/project';
const CURSOR = { filePath: 'src/app.ts', position: { line: 0, character: 10 } };
const fetched = vi.fn<(url: string) => { success: boolean; data?: unknown }>();

const resolvesTo = (absolute: string) =>
  vi
    .mocked(resolvePath)
    .mockResolvedValue({ relative: '.', absolute, baseKind: 'project', basePath: absolute, contained: true });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('WebSocket', FakeServer);
  vi.stubGlobal('fetch', async (url: string) => {
    const envelope = fetched(url);
    return { json: async () => envelope };
  });
  fetched.mockReset().mockReturnValue({ success: false });
  resolvesTo(PROJECT);
  setActiveDaemon({ id: 'local', kind: 'local', label: 'Local', baseUrl: 'http://127.0.0.1:31415', token: null });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function connect(scope?: string | { folder: string }) {
  const manager = new LspClientManager(31415, { requestTimeoutMs: 100 });
  const ready = manager.ensureClient('proj-1', 'typescript', PROJECT, scope);
  const server = FakeServer.last;
  server.onopen?.();
  await ready;
  return { manager, server };
}

it('initializes against the project folder, even when the search for others fails, and answers nothing until it has', async () => {
  fetched.mockImplementation(() => {
    throw new Error('search failed');
  });
  const manager = new LspClientManager(31415);
  const ready = manager.ensureClient('proj-1', 'typescript', PROJECT);
  const server = FakeServer.last;
  expect(server.url).toBe('ws://127.0.0.1:31415/lsp/proj-1/typescript');
  expect(manager.hasClient('proj-1', 'typescript')).toBe(false);
  await expect(manager.getDefinition('proj-1', 'typescript', CURSOR)).resolves.toEqual([]);
  expect(server.received).toEqual([]);

  server.onopen?.();
  await ready;
  expect(manager.hasClient('proj-1', 'typescript')).toBe(true);
  expect(server.received).toEqual([
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        processId: null,
        capabilities: expect.objectContaining({ textDocument: expect.any(Object) }),
        rootUri: `file://${PROJECT}`,
        workspaceFolders: [{ uri: `file://${PROJECT}`, name: 'project' }],
      },
    },
    { jsonrpc: '2.0', method: 'initialized', params: {} },
  ]);
});

it('works in the chat’s worktree: its files, its folders, and each document opened once', async () => {
  resolvesTo('/repo/worktrees/my feature');
  const { manager, server } = await connect('chat-42');
  expect(server.url).toBe('ws://127.0.0.1:31415/lsp/proj-1/typescript?chatId=chat-42');
  expect(fetched).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/\/search\/files\?.*chatId=chat-42/));
  const rootUri = 'file:///repo/worktrees/my%20feature';
  expect(server.received[0]).toMatchObject({
    params: { rootUri, workspaceFolders: [{ uri: rootUri, name: 'my feature' }] },
  });

  server.received = [];
  const content = { text: 'const x = 1;', languageId: 'typescript', version: 1 };
  manager.ensureDocumentOpen('proj-1', 'typescript', { filePath: 'src/my file.ts', ...content });
  manager.ensureDocumentOpen('proj-1', 'typescript', { filePath: 'src/my file.ts', ...content });
  const uri = `${rootUri}/src/my%20file.ts`;
  expect(server.received).toEqual([
    { jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri, ...content } } },
  ]);

  fetched.mockReturnValue({ success: true, data: { content: 'export {}' } });
  manager.preloadDocument('proj-1', 'typescript', 'src/lib.ts');
  expect(fetched).toHaveBeenLastCalledWith(expect.stringMatching(/\/files\?path=src%2Flib\.ts&chatId=chat-42$/));
  await vi.advanceTimersByTimeAsync(0);
  expect(server.received[1]).toMatchObject({
    params: { textDocument: { uri: expect.stringContaining('/src/lib.ts'), text: 'export {}' } },
  });
});

it('works in the folder picked before the first message, and connects anew for the next one', async () => {
  resolvesTo('/src/api');
  const { manager, server } = await connect({ folder: '/src/api' });
  expect(resolvePath).toHaveBeenLastCalledWith(31415, 'proj-1', '.', { folder: '/src/api' });
  expect(server.received[0]).toMatchObject({ params: { rootUri: 'file:///src/api' } });
  manager.preloadDocument('proj-1', 'typescript', 'src/lib.ts', '/src/api');
  expect(fetched.mock.calls.map(([url]) => new URL(url).searchParams.get('folder'))).toEqual(['/src/api', '/src/api']);

  resolvesTo('/src/my docs');
  const ready = manager.ensureClient('proj-1', 'typescript', PROJECT, { folder: '/src/my docs' });
  const next = FakeServer.last;
  next.onopen?.();
  await ready;
  const folders = [server, next].map(({ url }) => new URL(url).searchParams.get('folder'));
  expect(folders).toEqual(['/src/api', '/src/my docs']);
  void manager.inFolder('/src/my docs').getDefinition('proj-1', 'typescript', CURSOR);
  const textDocument = { uri: 'file:///src/my%20docs/src/app.ts' };
  expect(next.received.pop()).toMatchObject({ method: 'textDocument/definition', params: { textDocument } });
  expect(manager.hasClient('proj-1', 'typescript')).toBe(false);
});

it('asks for a definition and returns plain locations, or none when the server knows none', async () => {
  const { manager, server } = await connect();
  const location = {
    uri: `file://${PROJECT}/src/lib.ts`,
    range: { start: { line: 5, character: 0 }, end: { line: 5, character: 10 } },
  };
  const found = manager.getDefinition('proj-1', 'typescript', CURSOR);
  expect(server.received[server.received.length - 1]).toMatchObject({
    method: 'textDocument/definition',
    params: { textDocument: { uri: `file://${PROJECT}/src/app.ts` }, position: CURSOR.position },
  });
  server.answer([location]);
  await expect(found).resolves.toEqual([location]);

  const unknown = manager.getDefinition('proj-1', 'typescript', CURSOR);
  server.answer(null);
  await expect(unknown).resolves.toEqual([]);
});

it.each<[string, (manager: LspClientManager) => unknown, boolean]>([
  ['the client is disposed', (manager) => manager.disposeClient('proj-1', 'typescript'), false],
  ['the server never answers', () => vi.advanceTimersByTimeAsync(100), true],
])('requests in flight end empty instead of hanging when %s', async (_name, interrupt, connected) => {
  const { manager } = await connect();
  const pending = Promise.all([
    manager.getDefinition('proj-1', 'typescript', CURSOR),
    manager.getReferences('proj-1', 'typescript', CURSOR),
  ]);
  await interrupt(manager);
  await expect(pending).resolves.toEqual([[], []]);
  expect(manager.hasClient('proj-1', 'typescript')).toBe(connected);
});

it('answers the server’s own requests, so it never waits for a reply', async () => {
  const { server } = await connect();
  server.received = [];
  server.emit({ id: 99, method: 'client/registerCapability', params: { registrations: [] } });
  server.emit({ id: 5, method: 'workspace/configuration', params: { items: [{ section: 'typescript' }] } });
  expect(server.received).toEqual([
    { jsonrpc: '2.0', id: 99, result: null },
    { jsonrpc: '2.0', id: 5, result: [] },
  ]);
});

it('says when its socket closed, and a late event of that socket leaves the next client alone', async () => {
  const { manager, server } = await connect();
  const closed = manager.whenClosed('proj-1', 'typescript');
  server.onclose?.();
  await closed;
  expect(manager.whenClosed('proj-1', 'typescript')).toBeUndefined();

  const ready = manager.ensureClient('proj-1', 'typescript', PROJECT);
  FakeServer.last.onopen?.();
  await ready;
  server.onclose?.();
  expect(manager.hasClient('proj-1', 'typescript')).toBe(true);
});
