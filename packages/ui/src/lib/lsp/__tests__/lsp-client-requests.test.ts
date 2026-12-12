/** What the LSP client asks of the active daemon and of the language server behind it. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setActiveDaemon } from '../../daemon/active-daemon';
import { LspClientManager } from '../lsp-client';

vi.mock('../../api/files', () => ({ resolvePath: () => Promise.resolve({ absolute: '/abs/project' }) }));

type Request = { id?: number; method: string; params: unknown };

/** Opens by itself and answers every request with what `answer` gives for it. */
class FakeWS {
  static readonly OPEN = 1;
  static urls: string[] = [];
  static answer: (request: Request) => unknown;
  readyState = 0;
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;

  constructor(url: string) {
    FakeWS.urls.push(url);
    queueMicrotask(() => {
      this.readyState = FakeWS.OPEN;
      this.onopen?.();
    });
  }

  send(data: string): void {
    const request = JSON.parse(data) as Request;
    const { id } = request;
    if (id === undefined) return;
    const result = FakeWS.answer(request);
    queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ jsonrpc: '2.0', id, result }) }));
  }
}

const fetchSpy = vi.fn<(url: string, init: RequestInit) => Promise<unknown>>();

beforeEach(() => {
  FakeWS.urls = [];
  FakeWS.answer = () => ({ capabilities: {} });
  fetchSpy.mockReset().mockResolvedValue({ ok: true, json: () => Promise.resolve({ success: false }) });
  vi.stubGlobal('WebSocket', FakeWS);
  vi.stubGlobal('fetch', fetchSpy);
});

afterEach(() => vi.unstubAllGlobals());

it.each([
  {
    name: 'a remote daemon',
    daemon: { kind: 'remote', baseUrl: 'https://studio.example.com', token: 'jwt' },
    chatId: undefined,
    socket: 'wss://studio.example.com/lsp/p1/typescript?token=jwt',
    headers: { Authorization: 'Bearer jwt' },
  },
  {
    name: 'a remote daemon, for a chat and with a token that needs encoding',
    daemon: { kind: 'remote', baseUrl: 'https://studio.example.com', token: 'tok/en=val&other' },
    chatId: 'chat-99',
    socket: 'wss://studio.example.com/lsp/p1/typescript?chatId=chat-99&token=tok%2Fen%3Dval%26other',
    headers: { Authorization: 'Bearer tok/en=val&other' },
  },
  {
    name: 'the local daemon, which takes no token',
    daemon: { kind: 'local', baseUrl: 'http://127.0.0.1:31415', token: null },
    chatId: undefined,
    socket: 'ws://127.0.0.1:31415/lsp/p1/typescript',
    headers: {},
  },
] as const)('reaches $name over its own address with its own credentials', async (row) => {
  setActiveDaemon({ id: 'd', label: 'D', ...row.daemon });
  const manager = new LspClientManager(0);
  await manager.ensureClient('p1', 'typescript', '/home/user/project', row.chatId);
  manager.preloadDocument('p1', 'typescript', 'src/index.ts');

  expect(FakeWS.urls).toEqual([row.socket]);
  expect(fetchSpy.mock.calls.map(([url, init]) => [url.split('?')[0], init.headers])).toEqual([
    [`${row.daemon.baseUrl}/api/projects/p1/search/files`, row.headers],
    [`${row.daemon.baseUrl}/api/projects/p1/files`, row.headers],
  ]);
});

it('searches workspace symbols by project-relative path, and finds none before a client is ready', async () => {
  const manager = new LspClientManager(0);
  await expect(manager.getWorkspaceSymbols('p1', 'typescript', 'useLayout')).resolves.toEqual([]);

  await manager.ensureClient('p1', 'typescript', '/home/user/project');
  const asked: Request[] = [];
  FakeWS.answer = (request) => {
    asked.push(request);
    const range = { start: { line: 41, character: 6 }, end: { line: 41, character: 20 } };
    const location = { uri: 'file:///abs/project/src/store/layout.ts', range };
    return [{ name: 'useLayoutStore', kind: 12, location }];
  };
  await expect(manager.getWorkspaceSymbols('p1', 'typescript', 'useLayout')).resolves.toEqual([
    { name: 'useLayoutStore', kind: 12, path: 'src/store/layout.ts', line: 41 },
  ]);
  expect(asked).toMatchObject([{ method: 'workspace/symbol', params: { query: 'useLayout' } }]);
});
