import { createServer, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test as base, type Page } from '@playwright/test';

import { WebSocketServer, type WebSocket } from 'ws';

const host = '127.0.0.1';
const dist = fileURLToPath(new URL('../../ui/dist/transcript-embed/', import.meta.url));
const sessionId = 'garden';
const chat = { id: sessionId, title: 'Garden notes', adapterId: 'claude', projectId: 'garden-project' };
const longLine = 'seedling_inventory_'.repeat(32);
const headings = ['Seeds', 'Soil', 'Water', 'Light', 'Notes', 'Harvest'];
const table = [headings, headings.map(() => '---'), headings.map(() => 'Ready')]
  .map((row) => `| ${row.join(' | ')} |`)
  .join('\n');
export const markdown = [
  'The garden is ready.',
  '[Planting guide](https://example.test/guide)',
  table,
  ['```text', longLine, '```'].join('\n'),
].join('\n\n');

const backends = new WeakMap<Page, Awaited<ReturnType<typeof startBackend>>>();

export const test = base.extend<{ embedBackend: void }>({
  embedBackend: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const backend = await startBackend();
      backends.set(page, backend);
      try {
        await use();
        expect(errors, 'Uncaught embed errors').toEqual([]);
      } finally {
        backends.delete(page);
        backend.close();
      }
    },
    { auto: true },
  ],
});

export async function openEmbed(page: Page, fontScale = 1) {
  const events: Record<string, unknown>[] = [];
  const backend = backends.get(page)!;
  const { origin, replies } = backend;

  await page.exposeFunction('captureNativeEvent', (message: string) => events.push(JSON.parse(message)));
  await page.addInitScript(
    ({ endpoint, chatId, fontScale }) =>
      Object.assign(window, {
        mainframeTranscriptConfig: {
          version: 1,
          endpoint,
          chatId,
          token: 'fictional-test-token',
          theme: 'light',
          fontScale,
        },
        ReactNativeWebView: {
          postMessage: (message: string) =>
            (window as unknown as { captureNativeEvent: (message: string) => void }).captureNativeEvent(message),
        },
      }),
    { endpoint: origin, chatId: sessionId, fontScale },
  );

  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
  await page.goto(`${origin}/transcript.html`);
  await expect
    .poll(() => events, { message: 'Embed must report a ready chat over the native bridge' })
    .toContainEqual(expect.objectContaining({ type: 'chat-state', load: 'ready' }));
  const socket = backend.attachedSocket();
  expect(socket, 'Embed must attach over ACP').toBeDefined();
  return {
    events,
    replies,
    update: (update: object) => send(socket!, { method: 'session/update', params: { sessionId, update } }),
    retry: () =>
      send(socket!, {
        method: '_mainframe.dev/retry_status',
        params: { sessionId, attempt: 2, maxAttempts: 5, reason: 'Reconnect fixture' },
      }),
    permission: (toolName = 'Edit', input: object = { file_path: '/garden/inventory.txt' }) =>
      send(socket!, permissionFrame(toolName, input)),
  };
}

async function startBackend() {
  const replies: Record<string, unknown>[] = [];
  let acp: WebSocket | undefined;
  const server = createServer((request, response) => {
    void serve(request.url ?? '/', response).catch(() => response.writeHead(500).end());
  });
  const sockets = new WebSocketServer({ server });
  sockets.on('connection', (socket, request) => {
    if (request.url?.startsWith('/acp/')) {
      mockAcp(socket, replies, () => {
        acp = socket;
      });
    }
  });
  await new Promise<void>((ready, reject) => {
    server.once('error', reject);
    server.listen(0, host, ready);
  });
  const { port } = server.address() as { port: number };
  return {
    origin: `http://${host}:${port}`,
    replies,
    attachedSocket: () => acp,
    close() {
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
      server.close();
      server.closeAllConnections();
    },
  };
}

const contentTypes = new Map([
  ['.html', 'text/html'],
  ['.js', 'text/javascript'],
  ['.css', 'text/css'],
  ['.woff2', 'font/woff2'],
]);

async function serve(requestUrl: string, response: ServerResponse) {
  const pathname = new URL(requestUrl, `http://${host}`).pathname;
  if (pathname === '/transcript.html' || /^\/assets\/[\w.-]+$/.test(pathname)) {
    const body = await readFile(resolve(dist, `.${pathname}`));
    const type = contentTypes.get(extname(pathname)) ?? 'application/octet-stream';
    response.writeHead(200, { 'Content-Type': type }).end(body);
    return;
  }
  const emptyPaths = ['/api/adapters', '/api/chats/garden/workflow-runs'];
  const data = pathname === '/api/chats/garden' ? chat : pathname === '/api/chats' ? [chat] : [];
  const known = pathname === '/api/chats/garden' || pathname === '/api/chats' || emptyPaths.includes(pathname);
  response.writeHead(known ? 200 : 404, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(known ? { data } : { error: 'Endpoint not mocked' }));
}

function mockAcp(socket: WebSocket, replies: Record<string, unknown>[], attached: () => void) {
  socket.on('message', (message) => {
    const frame = JSON.parse(message.toString());
    if (frame.id === 'garden-gate') replies.push(frame);
    if (!frame.method || frame.id === undefined) return;
    send(socket, {
      id: frame.id,
      result:
        frame.method === 'initialize' ? { protocolVersion: 2, info: { name: 'phone-fixture', version: '1.0.0' } } : {},
    });
    if (frame.method === 'session/resume') attached();
  });
}

function permissionFrame(toolName: string, input: object) {
  return {
    id: 'garden-gate',
    method: 'session/request_permission',
    params: {
      sessionId,
      title: 'Update the planting notes?',
      options: [
        { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
      ],
      _meta: {
        '_mainframe.dev': {
          controlRequest: {
            requestId: 'garden-gate',
            toolUseId: 'garden-edit',
            toolName,
            input,
            suggestions: [],
          },
        },
      },
    },
  };
}

function send(socket: WebSocket, frame: object) {
  socket.send(JSON.stringify({ jsonrpc: '2.0', ...frame }));
}

export async function seedTranscript(page: Page) {
  const wire = await openEmbed(page);
  wire.update({
    sessionUpdate: 'user_message_chunk',
    messageId: 'garden-question',
    content: { type: 'text', text: 'How is the garden?' },
  });
  wire.update({
    sessionUpdate: 'tool_call',
    toolCallId: 'garden-edit',
    title: 'Edit',
    kind: 'edit',
    status: 'completed',
    rawInput: {
      file_path: '/garden/' + 'greenhouse-inventory/'.repeat(6) + 'inventory.txt',
      old_string: 'seed',
      new_string: longLine,
    },
  });
  wire.update({
    sessionUpdate: 'agent_message_chunk',
    messageId: 'garden-answer',
    content: { type: 'text', text: markdown },
  });
  return wire;
}
