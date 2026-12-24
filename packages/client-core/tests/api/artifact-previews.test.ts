import { expect, it } from 'vitest';
import { createArtifactPreviewsApi } from '../../src/api/artifact-previews';
import { createHttpClient } from '../../src/api/http';

it('names one version in every request and loads the page from the preview path', async () => {
  const calls: [string | undefined, string, unknown][] = [];
  const endpoint = { getBaseUrl: () => 'https://worker.test', getToken: () => 'device' };
  const permissions = { network: true, savedData: false, actions: false };
  const http = createHttpClient(endpoint, async (url, init) => {
    calls.push([init.method, url, init.body && JSON.parse(String(init.body))]);
    return Response.json({ success: true, data: { ticket: 'a+b', sandbox: 'allow-scripts', permissions } });
  });
  const api = createArtifactPreviewsApi(http, 'my project');
  const target = { kind: 'published', id: 'a/b', version: 2 } as const;
  const bundle = { entrypoint: 'a.html', files: [] };
  await api.getPreviewPermissions(target);
  await api.setPreviewPermissions(target, { ...permissions, projectId: 'spoof' } as typeof permissions);
  await api.savePreviewData(target, { score: '7' });
  expect(await api.openPreview(target, { bundle })).toEqual({
    sandbox: 'allow-scripts',
    permissions,
    src: 'https://worker.test/api/html-preview-document/artifact/page?ticket=a%2Bb',
  });
  const url = 'https://worker.test/api/projects/my%20project/artifact-previews/published/a%2Fb/2';
  expect(calls).toEqual([
    ['GET', url + '/permissions', undefined],
    ['PUT', url + '/permissions', permissions],
    ['PUT', url + '/data', { data: { score: '7' } }],
    ['POST', url, { bundle }],
  ]);
});
