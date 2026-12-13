import { z } from 'zod';
import {
  MAX_WORKSPACE_HTML_BYTES,
  WorkspaceHtmlGrantSchema,
  WorkspaceHtmlPreviewSchema,
  WorkspaceHtmlRedemptionSchema,
  WorkspaceHtmlRequestSchema,
  WorkspaceHtmlSourceSchema,
  type WorkspaceHtmlTarget,
} from '@qlan-ro/mainframe-types';
import { ApiRequestError, createHttpClient } from './http';
import { describeHttpFailure } from './http-failure';
import type { ClientAbortSignal, ClientFetch, ClientResponse } from './http-port';

type Endpoint = Parameters<typeof createHttpClient>[0];
const failure = z.strictObject({ success: z.literal(false), error: z.string() });
const success = z.strictObject({ success: z.literal(true), data: z.unknown() });

function checkAbort(signal?: ClientAbortSignal) {
  if (signal?.aborted) throw Object.assign(new Error('HTML request cancelled.'), { name: 'AbortError' });
}

function validated<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error('Invalid HTML response.');
  return result.data;
}

async function unpack(response: ClientResponse, signal?: ClientAbortSignal) {
  const value: unknown = await response.json().catch(() => undefined);
  checkAbort(signal);
  const error = failure.safeParse(value);
  if (error.success) throw new ApiRequestError(error.data.error, [], response.status);
  if (!response.ok) throw new ApiRequestError(describeHttpFailure(response.status), [], response.status);
  return validated(success, value).data;
}

function capture(endpoint: Endpoint, fetch: ClientFetch, signal?: ClientAbortSignal) {
  const http = createHttpClient(endpoint, fetch);
  const url = http.apiBase() + '/api/workspace-html';
  const headers = { ...http.authHeaders(), 'Content-Type': 'application/json' };
  return async (body: unknown, suffix = '') => {
    checkAbort(signal);
    const response = await fetch(url + suffix, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    checkAbort(signal);
    if (!response.ok) await unpack(response, signal);
    return response;
  };
}

export function createWorkspaceHtmlApi(endpoint: Endpoint, fetch: ClientFetch) {
  return {
    async getWorkspaceHtmlSource(target: WorkspaceHtmlTarget, signal?: ClientAbortSignal) {
      const post = capture(endpoint, fetch, signal);
      const request = WorkspaceHtmlRequestSchema.parse({ ...target, purpose: 'source' });
      return validated(WorkspaceHtmlSourceSchema, await unpack(await post(request), signal));
    },

    async getWorkspaceHtmlPreview(target: WorkspaceHtmlTarget, signal?: ClientAbortSignal) {
      const post = capture(endpoint, fetch, signal);
      const request = WorkspaceHtmlRequestSchema.parse({ ...target, purpose: 'preview' });
      const grant = validated(WorkspaceHtmlGrantSchema, await unpack(await post(request), signal));
      const body = WorkspaceHtmlRedemptionSchema.parse({ ticket: grant.ticket });
      const response = await post(body, '/' + grant.documentId);
      const mime = response.headers.get('Content-Type');
      if (!mime || !/^text\/html;\s*charset=utf-8$/i.test(mime)) throw new Error('Expected an HTML document.');
      if (Number(response.headers.get('Content-Length')) > MAX_WORKSPACE_HTML_BYTES)
        throw new Error('HTML preview exceeds 32 MiB.');
      const srcDoc = await response.text();
      checkAbort(signal);
      return validated(WorkspaceHtmlPreviewSchema, { absolutePath: grant.absolutePath, access: grant.access, srcDoc });
    },
  };
}
