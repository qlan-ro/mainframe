import { expect, it } from 'vitest';
import { createWorkspaceHtmlApi } from '../../src/api/workspace-html';
import type { ClientFetch } from '../../src/api/http-port';

const location = { absolutePath: '/project/report.HTM', access: 'worktree' };
const grant = { ...location, documentId: 'd'.repeat(22), ticket: 't'.repeat(43) };
const target = { path: 'report.HTM', projectId: 'project', chatId: 'chat' };
const endpoint = { getBaseUrl: () => 'https://one.test', getToken: () => null };
const ok = (data: unknown) => Response.json({ success: true, data });
const html = (body: string) => new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

it('redeems once on the original daemon without returning the ticket', async () => {
  let active = 'one';
  const calls: Parameters<ClientFetch>[] = [];
  const api = createWorkspaceHtmlApi(
    { getBaseUrl: () => 'https://' + active + '.test', getToken: () => active },
    async (...args) => {
      calls.push(args);
      active = 'two';
      return calls.length === 1 ? ok(grant) : html('<p>report');
    },
  );
  const signal = new AbortController().signal;
  expect(await api.getWorkspaceHtmlPreview(target, signal)).toEqual({ ...location, srcDoc: '<p>report' });
  const init = {
    method: 'POST',
    headers: { Authorization: 'Bearer one', 'Content-Type': 'application/json' },
    signal,
    redirect: 'error',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  };
  const url = 'https://one.test/api/workspace-html';
  expect(calls).toEqual([
    [url, { ...init, body: JSON.stringify({ ...target, purpose: 'report' }) }],
    [url + '/' + grant.documentId, { ...init, body: JSON.stringify({ ticket: grant.ticket }) }],
  ]);
});

it('reads external source verbatim without a grant', async () => {
  const source = { ...location, access: 'external', content: '<script>ok</script>' };
  const api = createWorkspaceHtmlApi(endpoint, async (_, init) => {
    expect(JSON.parse(init.body as string)).toEqual({ purpose: 'source', path: location.absolutePath });
    return ok(source);
  });
  expect(await api.getWorkspaceHtmlSource({ path: location.absolutePath })).toEqual(source);
});

it.each([
  ['wrong MIME', () => new Response('body')],
  ['oversized UTF-8 body', () => html('é'.repeat(16 * 1024 * 1024 + 1))],
  ['missing body', () => html('')],
  ['JSON failure', () => Response.json({ success: false, error: 'File not found' }, { status: 404 })],
] as const)('rejects %s at redemption', async (_, response) => {
  const api = createWorkspaceHtmlApi(endpoint, async (url) =>
    url.endsWith(grant.documentId) ? response() : ok(grant),
  );
  await expect(api.getWorkspaceHtmlPreview(target)).rejects.toThrow(_ === 'JSON failure' ? 'File not found' : /HTML/);
});

it('rejects unsafe document IDs without exposing the payload', async () => {
  const api = createWorkspaceHtmlApi(endpoint, async () => ok({ ...grant, documentId: '../other' }));
  await expect(api.getWorkspaceHtmlPreview(target)).rejects.toThrow(/^Invalid HTML response\.$/);
});

it('stops before redemption on abort', async () => {
  const controller = new AbortController();
  const api = createWorkspaceHtmlApi(endpoint, async () => {
    controller.abort();
    return ok(grant);
  });
  await expect(api.getWorkspaceHtmlPreview(target, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
});

it('keeps interactive reports out of srcdoc and binds the host to the granting daemon', async () => {
  let active = 'one';
  const report = { html: '<button>Next</button>', images: {}, styles: {}, scripts: { 'app.js': 'draw()' } };
  const api = createWorkspaceHtmlApi(
    { getBaseUrl: () => 'https://' + active + '.test', getToken: () => null },
    async (url) => {
      active = 'two';
      return url.endsWith(grant.documentId) ? Response.json(report) : ok(grant);
    },
  );
  expect(await api.getWorkspaceHtmlPreview(target)).toEqual({
    ...location,
    report,
    hostUrl: 'https://one.test/api/html-preview-document/workspace/host',
  });
});

it.each(['getWorkspaceHtmlPreview', 'getWorkspaceHtmlSource'] as const)(
  '%s says in a sentence that a path without a folder leads nowhere, and asks no daemon',
  async (read) => {
    const api = createWorkspaceHtmlApi(endpoint, () => Promise.reject(new Error('asked')));
    await expect(api[read]({ path: 'report.html' })).rejects.toThrow(/^Mainframe can’t tell where this page is\.$/);
  },
);
