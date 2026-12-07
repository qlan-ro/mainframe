import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, type WebSocketRoute } from '@playwright/test';

const origin = 'http://127.0.0.1:4179';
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

export async function openEmbed(page: Page) {
  const events: Record<string, unknown>[] = [];
  const replies: Record<string, unknown>[] = [];
  let acp: WebSocketRoute | undefined;

  await page.exposeFunction('captureNativeEvent', (message: string) => events.push(JSON.parse(message)));
  await page.addInitScript(
    ({ endpoint, chatId }) =>
      Object.assign(window, {
        mainframeTranscriptConfig: { version: 1, endpoint, chatId, token: 'fictional-test-token', theme: 'light' },
        ReactNativeWebView: {
          postMessage: (message: string) =>
            (window as unknown as { captureNativeEvent: (message: string) => void }).captureNativeEvent(message),
        },
      }),
    { endpoint: origin, chatId: sessionId },
  );

  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/transcript.html' || url.pathname.startsWith('/assets/')) {
      return route.fulfill({ path: resolve(dist, `.${url.pathname}`) });
    }
    const data = url.pathname === '/api/chats/garden' ? chat : url.pathname === '/api/chats' ? [chat] : [];
    return route.fulfill({ json: { data } });
  });

  await page.routeWebSocket(/.*/, (socket) => {
    if (!new URL(socket.url()).pathname.startsWith('/acp/')) return;
    socket.onMessage((message) => {
      const frame = JSON.parse(message.toString());
      if (frame.id === 'garden-gate') replies.push(frame);
      if (!frame.method || frame.id === undefined) return;
      send(socket, {
        id: frame.id,
        result:
          frame.method === 'initialize'
            ? { protocolVersion: 2, info: { name: 'phone-fixture', version: '1.0.0' } }
            : {},
      });
      if (frame.method === 'session/resume') acp = socket;
    });
  });

  await page.goto(`${origin}/transcript.html`);
  await expect.poll(() => Boolean(acp), { message: 'Embed must attach over ACP' }).toBe(true);
  await expect.poll(() => events.some((event) => event.type === 'chat-state' && event.load === 'ready')).toBe(true);
  const socket = acp!;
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
      send(socket, {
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
      }),
  };
}

function send(socket: WebSocketRoute, frame: object) {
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
    rawInput: { file_path: '/garden/inventory.txt', old_string: 'seed', new_string: longLine },
  });
  wire.update({
    sessionUpdate: 'agent_message_chunk',
    messageId: 'garden-answer',
    content: { type: 'text', text: markdown },
  });
  return wire;
}
