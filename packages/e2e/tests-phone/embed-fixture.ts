import { createServer, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test as base, type Page } from '@playwright/test';

import { WebSocketServer, type WebSocket } from 'ws';
import { isGateReply, permissionFrame, questionFrame, type Question } from './embed-gates.js';

const host = '127.0.0.1';
const dist = fileURLToPath(new URL('../../ui/dist/transcript-embed/', import.meta.url));
const sessionId = 'garden';
const chat = { id: sessionId, title: 'Garden notes', adapterId: 'claude', projectId: 'garden-project' };
const project = {
  id: chat.projectId,
  name: 'Garden',
  path: '/garden',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastOpenedAt: '2026-01-01T00:00:00.000Z',
};
const longLine = 'seedling_inventory_'.repeat(32);
const headings = ['Seeds', 'Soil', 'Water', 'Light', 'Notes', 'Harvest'];
const table = [headings, headings.map(() => '---'), headings.map(() => 'Ready')]
  .map((row) => `| ${row.join(' | ')} |`)
  .join('\n');
export const markdown = [
  'The garden is ready.',
  '[Planting guide](https://example.test/guide)',
  table,
  ['```text', longLine, 'two', 'three', 'four', '```'].join('\n'),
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
  const { origin, replies, bootLog } = backend;
  page.on('pageerror', (error) => bootLog.push(`Browser exception: ${error.message}`));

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
  try {
    await page.goto(`${origin}/transcript.html`);
    await expect.poll(() => latestLoad(events)).toMatch(/^(ready|error)$/);
    expect(latestLoad(events), 'Embed must report a ready chat over the native bridge').toBe('ready');
    expect(backend.attachedSocket(), 'Embed must attach over ACP').toBeDefined();
  } catch (error) {
    throw new Error(`Phone embed boot failed (bridge load: ${latestLoad(events) ?? 'none'})\n${bootLog.join('\n')}`, {
      cause: error,
    });
  }
  const socket = backend.attachedSocket()!;
  return {
    events,
    replies,
    update: (update: object) => send(socket, { method: 'session/update', params: { sessionId, update } }),
    retry: () =>
      send(socket, {
        method: '_mainframe.dev/retry_status',
        params: { sessionId, attempt: 2, maxAttempts: 5, reason: 'Reconnect fixture' },
      }),
    permission: (toolName = 'Edit', input: object = { file_path: '/garden/inventory.txt' }) =>
      send(socket, permissionFrame(sessionId, toolName, input)),
    question: (questions: Question[]) => send(socket, questionFrame(sessionId, questions)),
  };
}

function latestLoad(events: Record<string, unknown>[]) {
  return events.filter((event) => event.type === 'chat-state').at(-1)?.load;
}

async function startBackend() {
  const replies: Record<string, unknown>[] = [];
  const bootLog: string[] = [];
  let acp: WebSocket | undefined;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', `http://${host}`);
    const method = request.method ?? 'GET';
    response.on('finish', () => bootLog.push(`${method} ${url.pathname} → ${response.statusCode}`));
    void serve(method, url, response).catch((error: NodeJS.ErrnoException) => {
      bootLog.push(`Serving ${url.pathname} failed: ${error.code ?? error.name}`);
      response.writeHead(500).end();
    });
  });
  const sockets = new WebSocketServer({ server });
  sockets.on('connection', (socket, request) => {
    const { pathname } = new URL(request.url ?? '/', `http://${host}`);
    bootLog.push(`WebSocket ${pathname} connected`);
    if (pathname === `/acp/${chat.adapterId}`) {
      mockAcp(socket, replies, bootLog, () => {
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
    bootLog,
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

async function serve(method: string, url: URL, response: ServerResponse) {
  const { pathname } = url;
  if (method === 'GET' && (pathname === '/transcript.html' || /^\/assets\/[\w.-]+$/.test(pathname))) {
    const body = await readFile(resolve(dist, `.${pathname}`));
    const type = contentTypes.get(extname(pathname)) ?? 'application/octet-stream';
    response.writeHead(200, { 'Content-Type': type }).end(body);
    return;
  }
  const chatPath = `/api/chats/${sessionId}`;
  if (
    method === 'POST' &&
    pathname === `${chatPath}/resume` &&
    url.searchParams.get('waitFor') === 'transcript' &&
    url.searchParams.get('initialWindow') === 'true'
  ) {
    writeJson(response, 200, { success: true });
    return;
  }
  const reads = new Map<string, unknown>([
    [chatPath, chat],
    ['/api/chats', [chat]],
    ['/api/projects', [project]],
    ['/api/adapters', []],
    ['/api/commands', []],
    [`${chatPath}/workflow-runs`, []],
  ]);
  const data = method === 'GET' ? reads.get(pathname) : undefined;
  if (data === undefined) {
    writeJson(response, 404, { success: false, error: 'Endpoint not mocked' });
    return;
  }
  writeJson(response, 200, { success: true, data });
}

function writeJson(response: ServerResponse, status: number, body: object) {
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

function mockAcp(socket: WebSocket, replies: Record<string, unknown>[], bootLog: string[], attached: () => void) {
  socket.on('message', (message) => {
    const frame = JSON.parse(message.toString());
    if (isGateReply(frame)) replies.push(frame);
    if (!frame.method || frame.id === undefined) return;
    if (frame.method === 'initialize') {
      bootLog.push('ACP initialize');
      send(socket, { id: frame.id, result: { protocolVersion: 2, info: { name: 'phone-fixture', version: '1.0.0' } } });
    } else if (frame.method === 'session/resume' && frame.params?.sessionId === sessionId) {
      resume(socket, frame, bootLog, attached);
    } else {
      bootLog.push(`ACP rejected ${frame.method}`);
      send(socket, { id: frame.id, error: { code: -32601, message: 'Unexpected fixture request' } });
    }
  });
}

/** As the daemon answers: a cwd other than the chat's is refused, and a replay closes before the reply. */
function resume(
  socket: WebSocket,
  frame: { id: unknown; params: { cwd?: string; replayFrom?: unknown } },
  bootLog: string[],
  attached: () => void,
) {
  if (frame.params.cwd !== project.path) {
    bootLog.push(`ACP session/resume refused cwd ${frame.params.cwd}`);
    send(socket, { id: frame.id, error: { code: -32602, message: 'cwd is not the session working directory' } });
    return;
  }
  bootLog.push('ACP session/resume accepted');
  const update = (update: object) => send(socket, { method: 'session/update', params: { sessionId, update } });
  if (frame.params.replayFrom != null) update({ sessionUpdate: 'replay_complete' });
  update({ sessionUpdate: 'state_update', state: 'idle' });
  send(socket, { id: frame.id, result: {} });
  attached();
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
    sessionUpdate: 'tool_call_update',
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
