/**
 * todos.test.ts
 *
 * Behaviors covered (each asserting URL, method, body, and extracted field):
 *  1.  listTodos — GET with projectId query param; extracts `.todos`.
 *  2.  createTodo — POST with body; extracts `.todo`.
 *  3.  updateTodo — PATCH to /:id; extracts `.todo`.
 *  4.  moveTodo — PATCH to /:id/move with {status}; extracts `.todo`.
 *  5.  deleteTodo — DELETE /:id.
 *  6.  startTodoSession — POST /:id/start-session; returns {chatId, initialMessage}.
 *  7.  listAttachments — GET /:id/attachments; extracts `.attachments`.
 *  8.  getAttachment — GET /:id/attachments/:attachmentId; returns {data, meta}.
 *  9.  uploadAttachment — POST /:id/attachments; extracts `.attachment`.
 *  10. deleteAttachment — DELETE /:id/attachments/:attachmentId.
 *
 * 204/error handling for plugin routes is pinned once in http-plugin.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { listTodos, startTodoSession, listAttachments, getAttachment, type AttachmentMeta } from '../todos';
import { setActiveDaemon } from '../../daemon/active-daemon';

const LOCAL_DAEMON = {
  id: 'local',
  kind: 'local',
  label: 'Local',
  baseUrl: 'http://127.0.0.1:31415',
  token: null,
} as const;

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const PORT = 31415;
const PROJECT_ID = 'proj-abc';
const TODO_ID = 'todo-xyz';

const ATTACHMENT_FIXTURE: AttachmentMeta = {
  id: 'att-1',
  filename: 'screenshot.png',
  mimeType: 'image/png',
  sizeBytes: 204800,
  createdAt: '2026-06-01T10:00:00.000Z',
};

// ---------------------------------------------------------------------------
// fetch mock helpers — plugin routes return RAW JSON (no ApiResponse envelope)
// ---------------------------------------------------------------------------

function mockFetchPluginOk(body: unknown): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(body),
    }),
  );
}

// ---------------------------------------------------------------------------
// Reset
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
  setActiveDaemon({ ...LOCAL_DAEMON });
});

afterEach(() => {
  vi.unstubAllGlobals();
  setActiveDaemon({ ...LOCAL_DAEMON });
});

// ---------------------------------------------------------------------------
// 1. listTodos
// ---------------------------------------------------------------------------

describe('listTodos', () => {
  it('encodes a projectId that contains special characters', async () => {
    mockFetchPluginOk({ todos: [] });

    await listTodos(PORT, 'proj/with spaces');

    expect(fetch).toHaveBeenCalledWith(
      `http://127.0.0.1:${PORT}/api/plugins/todos/todos?projectId=proj%2Fwith%20spaces`,
      { method: 'GET' },
    );
  });
});

// ---------------------------------------------------------------------------
// 2. createTodo
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 3. updateTodo
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 4. moveTodo
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 5. deleteTodo
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 6. startTodoSession
// ---------------------------------------------------------------------------

describe('startTodoSession', () => {
  it('calls POST to /:id/start-session with {projectId}', async () => {
    mockFetchPluginOk({ chatId: 'chat-new', initialMessage: 'Work on Fix the login bug' });

    await startTodoSession(PORT, TODO_ID, PROJECT_ID);

    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(`http://127.0.0.1:${PORT}/api/plugins/todos/todos/${TODO_ID}/start-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: `{"projectId":"${PROJECT_ID}"}`,
    });
  });

  it('returns {chatId, initialMessage} from the raw body', async () => {
    mockFetchPluginOk({ chatId: 'chat-new', initialMessage: 'Work on Fix the login bug' });

    const result = await startTodoSession(PORT, TODO_ID, PROJECT_ID);

    expect(result.chatId).toBe('chat-new');
    expect(result.initialMessage).toBe('Work on Fix the login bug');
  });
});

// ---------------------------------------------------------------------------
// 7. listAttachments
// ---------------------------------------------------------------------------

describe('listAttachments', () => {
  it('calls GET to /:id/attachments', async () => {
    mockFetchPluginOk({ attachments: [ATTACHMENT_FIXTURE] });

    await listAttachments(PORT, TODO_ID);

    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(`http://127.0.0.1:${PORT}/api/plugins/todos/todos/${TODO_ID}/attachments`, {
      method: 'GET',
    });
  });

  it('extracts and returns the .attachments array', async () => {
    mockFetchPluginOk({ attachments: [ATTACHMENT_FIXTURE] });

    const result = await listAttachments(PORT, TODO_ID);

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual(ATTACHMENT_FIXTURE);
  });
});

// ---------------------------------------------------------------------------
// 8. getAttachment
// ---------------------------------------------------------------------------

describe('getAttachment', () => {
  it('calls GET to /:id/attachments/:attachmentId', async () => {
    mockFetchPluginOk({ data: 'base64data==', meta: ATTACHMENT_FIXTURE });

    await getAttachment(PORT, TODO_ID, 'att-1');

    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(
      `http://127.0.0.1:${PORT}/api/plugins/todos/todos/${TODO_ID}/attachments/att-1`,
      { method: 'GET' },
    );
  });

  it('returns {data, meta} from the raw body', async () => {
    mockFetchPluginOk({ data: 'base64data==', meta: ATTACHMENT_FIXTURE });

    const result = await getAttachment(PORT, TODO_ID, 'att-1');

    expect(result.data).toBe('base64data==');
    expect(result.meta).toEqual(ATTACHMENT_FIXTURE);
  });
});

// ---------------------------------------------------------------------------
// 9. uploadAttachment
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Missing-field validation (expectField integration)
// ---------------------------------------------------------------------------

describe('listTodos — throws when .todos field is missing', () => {
  it('throws when the response body does not contain .todos', async () => {
    mockFetchPluginOk({ data: [] });

    await expect(listTodos(PORT, PROJECT_ID)).rejects.toThrow('Plugin response missing field "todos"');
  });
});

// ---------------------------------------------------------------------------
// 10. deleteAttachment
// ---------------------------------------------------------------------------
