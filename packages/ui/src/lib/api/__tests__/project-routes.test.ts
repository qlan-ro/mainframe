import { describe, it, expect } from 'vitest';
import {
  createNamedProject,
  createProject,
  getProjectFolders,
  getProjects,
  removeProject,
  setProjectFolders,
} from '../projects';
import { DELETE, GET, PORT, reply, send, itSendsRoutes, withLocalDaemon } from './route-harness';

withLocalDaemon();

const PROJECT = { id: 'p', name: 'gamma', path: '/home/user/gamma', createdAt: 'x', lastOpenedAt: 'x' };

describe('project routes', () => {
  itSendsRoutes([
    { name: 'getProjects', call: () => getProjects(PORT), url: '/api/projects', init: GET, data: [] },
    { name: 'removeProject', call: () => removeProject(PORT, 'proj-1'), url: '/api/projects/proj-1', init: DELETE },
    {
      name: 'createProject',
      call: () => createProject(PORT, '/home/user/gamma'),
      url: '/api/projects',
      init: send('POST', { path: '/home/user/gamma' }),
      data: PROJECT,
      result: { project: PROJECT, alreadyExists: false },
    },
    {
      name: 'createProject with a name',
      call: () => createProject(PORT, '/home/user/gamma', 'Gamma'),
      url: '/api/projects',
      init: send('POST', { path: '/home/user/gamma', name: 'Gamma' }),
      data: PROJECT,
      result: { project: PROJECT, alreadyExists: false },
    },
    {
      name: 'createNamedProject with only a name',
      call: () => createNamedProject(PORT, 'Northwind'),
      url: '/api/projects/named',
      init: send('POST', { name: 'Northwind' }),
      data: PROJECT,
    },
    {
      name: 'createNamedProject with folders',
      call: () => createNamedProject(PORT, 'Northwind', ['/a', '/b'], 'create-1'),
      url: '/api/projects/named',
      init: send('POST', { name: 'Northwind', folders: ['/a', '/b'], requestId: 'create-1' }),
      data: PROJECT,
    },
    {
      name: 'getProjectFolders',
      call: () => getProjectFolders(PORT, 'proj/one'),
      url: '/api/projects/proj%2Fone/folders',
      init: GET,
      data: ['/a'],
    },
    {
      name: 'setProjectFolders',
      call: () => setProjectFolders(PORT, 'proj-1', ['/b', '/a'], ['/a']),
      url: '/api/projects/proj-1/folders',
      init: send('PUT', { folders: ['/b', '/a'], expectedFolders: ['/a'] }),
      data: ['/b', '/a'],
    },
  ]);
});

describe('createProject outcomes', () => {
  it('reads a 409 as an already registered project', async () => {
    reply({ success: false, error: 'Project already registered', data: PROJECT }, 409);
    expect(await createProject(PORT, '/home/user/gamma')).toEqual({ project: PROJECT, alreadyExists: true });
  });

  it("surfaces the daemon's error, or a sentence when the body is not JSON", async () => {
    reply({ success: false, error: 'path must be absolute' }, 400);
    await expect(createProject(PORT, 'relative/path')).rejects.toThrow('path must be absolute');
    reply(undefined, 500).mockResolvedValue({ ok: false, status: 500, json: () => Promise.reject(new Error('x')) });
    await expect(createProject(PORT, '/p')).rejects.toThrow('The worker failed to handle this request (HTTP 500).');
  });
});
