import { posix } from 'node:path';
import { vi } from 'vitest';

export const local = {
  id: 'local',
  kind: 'local',
  label: 'Local',
  baseUrl: 'http://127.0.0.1:4321',
  token: null,
} as const;
export const remote = {
  id: 'remote',
  kind: 'remote',
  label: 'Remote',
  baseUrl: 'https://remote.test',
  token: null,
} as const;
export const main = '/repo/src/a.ts';
export const topic = '/repo/.worktrees/topic';
export const tree = topic + '/src/a.ts';
export const notes = '/Reports/notes.txt';
export const image = '/Reports/chart.png';
const file = (path: string) => ({ path, name: path.split('/').pop(), type: 'file' });
export const folder = { name: 'Reports', path: '/Reports', type: 'directory' };
export const listing = (...paths: string[]) => ({ entries: paths.map(file) });
export const ok = (data: unknown) => Response.json({ success: true, data });
const error = (reason: string) => Response.json({ success: false, error: reason });
export const request = vi.fn<typeof fetch>();

export function pendingResponse() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function daemon(name: string, png: string) {
  return new Map([
    [main, 'MAIN'],
    [tree, 'TREE'],
    [notes, name],
    [image, png],
  ]);
}

function searchFiles(disk: Map<string, string>, root: string, query: string) {
  const hits = [...disk.keys()]
    .filter((name) => name.startsWith(root + '/'))
    .map((name) => posix.relative(root, name))
    .filter((name) => name.includes(query));
  return ok(hits.map(file));
}

export function serveFiles() {
  const disks = new Map<string, Map<string, string>>([
    [local.baseUrl, daemon('Local notes', 'YWJj')],
    [remote.baseUrl, daemon('Remote notes', 'ZGVm')],
  ]);
  const aliases = new Map<string, string>();
  const reads: string[] = [];
  const denied = new Set<string>();
  request.mockImplementation(async (input, init) => {
    const { origin, pathname, searchParams } = new URL(String(input));
    const disk = disks.get(origin)!;
    const path = searchParams.get('path')!;
    if (pathname === '/api/filesystem/browse') {
      if (path !== '~' || searchParams.get('includeFiles') !== 'true') return error('Access denied');
      return ok(listing(origin === local.baseUrl ? '/Desktop.txt' : '/Server.txt', ...disk.keys(), ...aliases.keys()));
    }
    const project = pathname === '/api/projects/p/files';
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    const root = (body?.chatId ?? searchParams.get('chatId')) === 'topic' ? topic : '/repo';
    if (pathname === '/api/projects/p/search/files') {
      const query = searchParams.get('q')!;
      return searchFiles(disk, root, query);
    }
    if (pathname === '/api/projects/p/paths/resolve') {
      const absolute = aliases.get(path) ?? path;
      return ok({
        absolute,
        relative: posix.relative(root, absolute),
        basePath: root,
        baseKind: root === topic ? 'worktree' : 'project',
        contained: disk.has(absolute) && absolute.startsWith(root + '/'),
      });
    }
    if (!project && pathname !== '/api/files/external') throw new Error('Unexpected route ' + pathname);
    const target = body?.path ?? path;
    const absolute = target.startsWith('/') ? target : root + '/' + target;
    if (project && !absolute.startsWith(root + '/')) return error('Path outside project');
    if (init?.method === 'PUT') {
      disk.set(absolute, body.content);
      return ok({ path });
    }
    reads.push(absolute);
    if (denied.has(absolute)) return error('Access denied');
    if (!disk.has(absolute)) return error('File not found');
    if (absolute === image && searchParams.get('encoding') !== 'base64') return error('Expected base64');
    return ok({ content: disk.get(absolute), ...(project && { contained: true }) });
  });
  return { disks, reads, denied, aliases };
}
