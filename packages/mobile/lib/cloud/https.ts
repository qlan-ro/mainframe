import { fetch } from 'expo/fetch';

const TIMEOUT = 15_000;

type Request = { method: string; token?: string; body?: unknown };

export function cancelled() {
  const error = new Error('Cancelled');
  error.name = 'AbortError';
  return error;
}

export function ensureLive(signal: AbortSignal) {
  if (signal.aborted) throw cancelled();
}

export function httpsOrigin(value: string | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.origin : null;
  } catch {
    return null;
  }
}

export async function requestJson(href: string, { method, token, body }: Request, signal?: AbortSignal) {
  const target = new URL(href);
  if (target.protocol !== 'https:') throw new Error('Only secure connections are allowed.');
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  const timer = setTimeout(abort, TIMEOUT);
  try {
    const response = await fetch(target.href, {
      method,
      signal: controller.signal,
      redirect: 'error',
      credentials: 'omit',
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.url && new URL(response.url).origin !== target.origin) throw new Error('Unexpected redirect.');
    const text = await response.text();
    let result: unknown = null;
    try {
      result = JSON.parse(text);
    } catch {
      result = null;
    }
    return { status: response.status, body: result };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
