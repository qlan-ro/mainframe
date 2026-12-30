/**
 * Minimal HTTP helpers for the daemon REST API.
 *
 * `apiBase` returns the active daemon's baseUrl. The `port` argument is
 * accepted for call-site compatibility but ignored — the active daemon
 * target owns the base URL (local or remote tunnel).
 */
import type { ApiResponse, ApiResponseEmpty } from '@qlan-ro/mainframe-types';
import type { ClientEndpoint } from '../endpoint';
import type { ClientFetch, ClientRequestInit, ClientResponse, ClientAbortSignal } from './http-port';
import { describeHttpFailure } from './http-failure';

/** One entry of a route's `errors[]` — `stepId` is the automations engine's; other routes may key their own. */
export interface ApiErrorDetail {
  stepId: string | null;
  /** The automations engine's too, for a problem with a trigger. */
  triggerId?: string;
  message: string;
}

/**
 * The daemon's error body, kept whole. Routes that reject a document rather
 * than a request (automations' `engine_error`) send `errors[]` alongside the
 * joined `error` string; a bare `Error` would drop it and the caller could
 * only ever show one flat sentence.
 */
export class ApiRequestError extends Error {
  readonly details: ApiErrorDetail[];
  readonly status: number;

  constructor(
    message: string,
    details: ApiErrorDetail[] = [],
    status = 0,
    readonly code?: string,
    /** Sent back as `acknowledged` to accept exactly the losses a 409 named. */
    readonly confirmToken?: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.details = details;
    this.status = status;
  }
}

/** Malformed entries are dropped, not thrown on — a broken error body must not replace the error it describes. */
function errorDetails(raw: unknown): ApiErrorDetail[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (entry === null || typeof entry !== 'object') return [];
    const { stepId, triggerId, message } = entry as { stepId?: unknown; triggerId?: unknown; message?: unknown };
    if (typeof message !== 'string') return [];
    const step = { stepId: typeof stepId === 'string' ? stepId : null, message };
    return [typeof triggerId === 'string' ? { ...step, triggerId } : step];
  });
}

/**
 * Extracts a named field from a plugin response body.
 * Throws a clear error if the field is absent or undefined, so callers
 * never silently get `undefined.filter(...)` downstream.
 */
export function expectField<T>(body: unknown, key: string): T {
  if (
    body === null ||
    typeof body !== 'object' ||
    !(key in (body as object)) ||
    (body as Record<string, unknown>)[key] === undefined
  ) {
    throw new Error(`Plugin response missing field "${key}"`);
  }
  return (body as Record<string, unknown>)[key] as T;
}

export function createHttpClient(endpoint: Pick<ClientEndpoint, 'getBaseUrl' | 'getToken'>, fetchChecked: ClientFetch) {
  function apiBase(_port?: number): string {
    return endpoint.getBaseUrl();
  }

  /**
   * Bearer auth header for the active daemon. Empty for a local (loopback-trusted)
   * target; `{ Authorization: 'Bearer <token>' }` for a remote one. Exported so
   * raw-`fetch` call sites that can't use the `request*` wrappers (e.g.
   * `createProject`, which treats 409 as success) still carry auth.
   */
  function authHeaders(): Record<string, string> {
    const token = endpoint.getToken();
    return token !== null ? { Authorization: `Bearer ${token}` } : {};
  }

  /**
   * Build the fetch init. The `headers` key is attached ONLY when there is a
   * header to send (auth token and/or Content-Type), so a local no-body request
   * stays byte-for-byte identical to the loopback-trusted call (no empty headers
   * object). Remote adds Authorization; a JSON body adds Content-Type.
   */
  function fetchInit(method: string, body?: unknown, signal?: ClientAbortSignal): ClientRequestInit {
    const headers = { ...authHeaders(), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) };
    const init: ClientRequestInit = { method };
    if (Object.keys(headers).length > 0) init.headers = headers;
    if (body !== undefined) init.body = JSON.stringify(body);
    if (signal !== undefined) init.signal = signal;
    return init;
  }

  return {
    apiBase,
    authHeaders,
    ...envelopeRequests(fetchChecked, fetchInit),
    ...pluginRequests(fetchChecked, fetchInit, authHeaders),
  };
}

async function extractError(res: ClientResponse): Promise<ApiRequestError> {
  try {
    const data = (await res.json()) as {
      error?: unknown;
      message?: unknown;
      errors?: unknown;
      code?: unknown;
      confirmToken?: unknown;
    };
    const text =
      typeof data.error === 'string'
        ? data.error
        : typeof data.message === 'string'
          ? data.message
          : describeHttpFailure(res.status);
    return new ApiRequestError(
      text,
      errorDetails(data.errors),
      res.status,
      typeof data.code === 'string' ? data.code : undefined,
      typeof data.confirmToken === 'string' ? data.confirmToken : undefined,
    );
  } catch {
    /* not JSON */
  }
  return new ApiRequestError(describeHttpFailure(res.status), [], res.status);
}

function envelopeRequests(
  fetchChecked: ClientFetch,
  fetchInit: (method: string, body?: unknown, signal?: ClientAbortSignal) => ClientRequestInit,
) {
  /** Fetch, unwrap the `ApiResponse<T>` envelope, and return `data`. Throws on HTTP or API error. */
  async function request<T>(method: string, url: string, body?: unknown, signal?: ClientAbortSignal): Promise<T> {
    const res = await fetchChecked(url, fetchInit(method, body, signal));
    if (!res.ok) throw await extractError(res);
    const json = (await res.json()) as ApiResponse<T>;
    if (!json.success) throw new Error(json.error);
    return json.data;
  }

  /** Like `request` but for routes that return `okEmpty` (no `data`). */
  async function requestEmpty(method: string, url: string, body?: unknown): Promise<void> {
    const res = await fetchChecked(url, fetchInit(method, body));
    if (!res.ok) throw await extractError(res);
    const json = (await res.json()) as ApiResponseEmpty;
    if (!json.success) throw new Error(json.error);
  }

  /** For routes that return HTTP 204 with no body (e.g. DELETE /api/tags/:name). */
  async function requestNoContent(method: string, url: string): Promise<void> {
    const res = await fetchChecked(url, fetchInit(method));
    if (!res.ok) throw await extractError(res);
  }

  /** POSTs JSON to a route that answers with raw bytes. */
  async function requestBytes(url: string, body: unknown): Promise<ArrayBuffer> {
    const res = await fetchChecked(url, fetchInit('POST', body));
    if (!res.ok) throw await extractError(res);
    if (!res.arrayBuffer) throw new Error('This client can’t receive files.');
    return res.arrayBuffer();
  }

  /** Sends raw bytes and unwraps the envelope of the answer. */
  async function sendBytes<T>(method: string, url: string, type: string, bytes: ArrayBuffer): Promise<T> {
    const headers = { ...fetchInit(method).headers, 'Content-Type': type };
    const res = await fetchChecked(url, { method, headers, body: bytes });
    if (!res.ok) throw await extractError(res);
    const json = (await res.json()) as ApiResponse<T>;
    if (!json.success) throw new Error(json.error);
    return json.data;
  }

  return { request, requestEmpty, requestNoContent, requestBytes, sendBytes };
}

function pluginRequests(
  fetchChecked: ClientFetch,
  fetchInit: (method: string, body?: unknown, signal?: ClientAbortSignal) => ClientRequestInit,
  authHeaders: () => Record<string, string>,
) {
  /**
   * For builtin-plugin routes that return RAW JSON bodies (e.g. `{ todos }`),
   * NOT the `ApiResponse<T>` envelope. Throws on HTTP error; returns the parsed
   * body typed as T (the caller extracts the named field).
   */
  async function requestPlugin<T>(method: string, url: string, body?: unknown): Promise<T> {
    const res = await fetchChecked(url, fetchInit(method, body));
    if (!res.ok) throw await extractError(res);
    return (await res.json()) as T;
  }

  /** For plugin routes that return HTTP 204 with no body (DELETE). */
  async function requestPluginNoContent(method: string, url: string): Promise<void> {
    const res = await fetchChecked(url, { method, headers: authHeaders() });
    if (!res.ok) throw await extractError(res);
  }

  return { requestPlugin, requestPluginNoContent };
}
