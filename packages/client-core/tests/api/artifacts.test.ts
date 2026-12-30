import { expect, it } from 'vitest';
import { createArtifactsApi } from '../../src/api/artifacts';
import { createHttpClient } from '../../src/api/http';
import type { ClientFetch } from '../../src/api/http-port';

it('scopes draft requests to the selected worker and surfaces a stale save without retrying', async () => {
  const calls: Parameters<ClientFetch>[] = [];
  const endpoint = { getBaseUrl: () => 'https://worker.test', getToken: () => 'device' };
  const http = createHttpClient(endpoint, async (...args) => {
    calls.push(args);
    if (args[1].method === 'PATCH') {
      return Response.json({ success: false, code: 'stale_draft_revision', error: 'Draft changed' }, { status: 409 });
    }
    return Response.json({ success: true, data: { id: 'my draft', revision: 3 } });
  });
  const api = createArtifactsApi(http);
  const input = { title: 'Launch', entrypoint: 'launch.md', chatId: 'session' };
  const project = 'my project';
  const { id } = await api.createArtifactDraft(project, input);
  await api.listArtifactDrafts(project);
  const { revision } = await api.getArtifactDraft(project, id);
  const edit = { expectedRevision: revision, files: [{ path: 'launch.md', contentBase64: 'YQ==' }] };
  await expect(api.editArtifactDraft(project, id, edit)).rejects.toMatchObject({
    status: 409,
    code: 'stale_draft_revision',
  });
  const url = 'https://worker.test/api/projects/my%20project/artifact-drafts';
  const item = url + '/my%20draft';
  const headers = { Authorization: 'Bearer device' };
  const json = { ...headers, 'Content-Type': 'application/json' };
  expect(calls).toEqual([
    [url, { method: 'POST', headers: json, body: JSON.stringify(input) }],
    [url, { method: 'GET', headers }],
    [item, { method: 'GET', headers }],
    [item, { method: 'PATCH', headers: json, body: JSON.stringify(edit) }],
  ]);
});

it('sends each draft decision with only the revision or title it is about', async () => {
  const calls: [string | undefined, string, unknown][] = [];
  const http = createHttpClient({ getBaseUrl: () => '', getToken: () => null }, async (url, init) => {
    calls.push([init.method, url, init.body && JSON.parse(String(init.body))]);
    return Response.json({ success: true, data: {} });
  });
  const api = createArtifactsApi(http);
  await api.renameArtifactDraft('p', 'd', { title: 'New' });
  await api.getPreviousArtifactDraft('p', 'd');
  await api.undoAgentChange('p', 'd', { expectedRevision: 2 });
  await api.keepAgentChange('p', 'd', { expectedRevision: 2 });
  await api.deleteArtifactDraft('p', 'd');
  const item = '/api/projects/p/artifact-drafts/d';
  expect(calls).toEqual([
    ['PATCH', item, { title: 'New' }],
    ['GET', item + '/previous', undefined],
    ['POST', item + '/undo', { expectedRevision: 2 }],
    ['POST', item + '/keep', { expectedRevision: 2 }],
    ['DELETE', item, undefined],
  ]);
});
