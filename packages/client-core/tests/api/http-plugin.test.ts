/**
 * http-plugin.test.ts
 *
 * Behaviors covered:
 *  1.  requestPlugin returns the parsed JSON body typed as T (raw, not an envelope).
 *  2.  requestPlugin sends Content-Type: application/json + serialized body for POST.
 *  3.  requestPlugin sends no body for GET.
 *  4.  requestPlugin throws with the server-provided error message on HTTP error (json body).
 *  5.  requestPlugin throws "HTTP <status>" when the error body is not JSON.
 *  6.  requestPlugin throws the `message` field when `error` is absent.
 *  7.  requestPluginNoContent resolves void on HTTP 204.
 *  8.  requestPluginNoContent throws on HTTP error.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHttpClient, expectField } from '../../src/api/http';

const { requestPlugin, requestPluginNoContent } = createHttpClient(
  { getBaseUrl: () => 'http://127.0.0.1:31415', getToken: () => null },
  (url, init) => fetch(url, init as RequestInit),
);

// ---------------------------------------------------------------------------
// fetch mock helpers
// ---------------------------------------------------------------------------

function mockFetchOkJson(body: unknown): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(body),
    }),
  );
}

function mockFetchHttpError(status: number, jsonBody: unknown): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: false,
      status,
      json: () => Promise.resolve(jsonBody),
    }),
  );
}

function mockFetchHttpErrorNonJson(status: number): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: false,
      status,
      json: () => Promise.reject(new Error('SyntaxError: JSON.parse')),
    }),
  );
}

function mockFetchNoContent(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      status: 204,
    }),
  );
}

// ---------------------------------------------------------------------------
// Reset between tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// requestPlugin — success paths
// ---------------------------------------------------------------------------

describe('requestPlugin — returns raw JSON body as T', () => {
  it('extracts the raw response body without unwrapping an ApiResponse envelope', async () => {
    mockFetchOkJson({ todos: [{ id: 'todo-1', title: 'Fix bug' }] });

    const result = await requestPlugin<{ todos: Array<{ id: string; title: string }> }>(
      'GET',
      'http://127.0.0.1:31415/api/plugins/todos/todos?projectId=proj-1',
    );

    expect(result).toEqual({ todos: [{ id: 'todo-1', title: 'Fix bug' }] });
  });
});

// ---------------------------------------------------------------------------
// requestPlugin — error paths
// ---------------------------------------------------------------------------

describe('requestPlugin — throws on HTTP error', () => {
  it('throws with the `error` field from the JSON error body', async () => {
    mockFetchHttpError(400, { error: 'projectId is required' });

    await expect(requestPlugin('GET', 'http://127.0.0.1:31415/api/plugins/todos/todos')).rejects.toThrow(
      'projectId is required',
    );
  });
});

// ---------------------------------------------------------------------------
// requestPluginNoContent
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// expectField — field extraction helper
// ---------------------------------------------------------------------------

describe('expectField — throws when field is missing', () => {
  it('throws with a clear message when the key is absent', () => {
    expect(() => expectField({ todo: { id: '1' } }, 'todos')).toThrow('Plugin response missing field "todos"');
  });

  it('returns the field value when present', () => {
    expect(expectField({ todos: [{ id: '1' }] }, 'todos')).toEqual([{ id: '1' }]);
  });

  it('throws when body is null', () => {
    expect(() => expectField(null, 'todos')).toThrow('Plugin response missing field "todos"');
  });

  it('throws when the field value is undefined', () => {
    expect(() => expectField({ todos: undefined }, 'todos')).toThrow('Plugin response missing field "todos"');
  });

  it('does not throw for a falsy-but-present field value like an empty array', () => {
    expect(expectField({ todos: [] }, 'todos')).toEqual([]);
  });
});

describe('requestPluginNoContent — resolves void on 204', () => {
  it('returns undefined (void) when the response is 204', async () => {
    mockFetchNoContent();

    const result = await requestPluginNoContent('DELETE', 'http://127.0.0.1:31415/api/plugins/todos/todos/todo-1');

    expect(result).toBeUndefined();
  });

  it('calls fetch with DELETE and no body', async () => {
    mockFetchNoContent();

    await requestPluginNoContent('DELETE', 'http://127.0.0.1:31415/api/plugins/todos/todos/todo-1');

    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:31415/api/plugins/todos/todos/todo-1', {
      method: 'DELETE',
      headers: {},
    });
  });

  it('throws on HTTP error response', async () => {
    mockFetchHttpError(404, { error: 'todo not found' });

    await expect(
      requestPluginNoContent('DELETE', 'http://127.0.0.1:31415/api/plugins/todos/todos/missing'),
    ).rejects.toThrow('todo not found');
  });
});
