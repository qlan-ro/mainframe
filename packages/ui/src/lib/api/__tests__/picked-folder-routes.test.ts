/** How the routes name the folder picked for a session that has no chat yet. */
import { describe } from 'vitest';
import { getCliDefaults } from '../adapters';
import * as files from '../files';
import { startLaunchConfig, stopLaunchConfig } from '../launch';
import { GET, PORT, POST, itSendsRoutes, send, withLocalDaemon } from './route-harness';

withLocalDaemon();

const P = '/api/projects/p1';
const IN = { folder: '/src/my api' };
const RESULTS = [{ file: 'src/a.ts', line: 10, column: 4, text: 'const foo = 1;' }];

describe('routes in a picked folder', () => {
  itSendsRoutes([
    {
      name: 'saveProjectFile',
      call: () => files.saveProjectFile(PORT, 'p1', 'src/a.ts', 'x', IN),
      url: `${P}/files`,
      init: send('PUT', { path: 'src/a.ts', content: 'x', ...IN }),
      data: { path: 'src/a.ts' },
      result: undefined,
    },
    {
      name: 'searchContent',
      call: () => files.searchContent(PORT, 'p1', 'foo', '.', IN),
      url: `${P}/search/content?q=foo&path=.&folder=%2Fsrc%2Fmy+api`,
      init: GET,
      data: { results: RESULTS },
      result: RESULTS,
    },
    {
      name: 'resolvePath',
      call: () => files.resolvePath(PORT, 'p1', 'a.ts', IN),
      url: `${P}/paths/resolve?path=a.ts&folder=%2Fsrc%2Fmy+api`,
      init: GET,
      data: { relative: 'a.ts', absolute: '/r/a.ts', baseKind: 'project', basePath: '/r', contained: true },
    },
    {
      name: 'startLaunchConfig, which also says no saved chat asks',
      call: () => startLaunchConfig(PORT, 'p1', 'dev', IN),
      url: `${P}/launch/dev/start?unsentSession=true&folder=%2Fsrc%2Fmy%20api`,
      init: POST,
    },
    {
      name: 'stopLaunchConfig',
      call: () => stopLaunchConfig(PORT, 'p1', 'dev', IN),
      url: `${P}/launch/dev/stop?folder=%2Fsrc%2Fmy%20api`,
      init: POST,
    },
    {
      name: 'getCliDefaults',
      call: () => getCliDefaults(PORT, 'codex', 'p1', IN),
      url: '/api/adapters/codex/cli-defaults?projectId=p1&folder=%2Fsrc%2Fmy+api',
      init: GET,
      data: { model: null, effort: null },
    },
  ]);
});
