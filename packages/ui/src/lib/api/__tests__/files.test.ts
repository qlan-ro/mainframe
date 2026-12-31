import { describe, it, expect } from 'vitest';
import * as files from '../files';
import { setActiveDaemon } from '../../daemon/active-daemon';
import { BASE, GET, PORT, calledUrl, fetchMock, send, itSendsRoutes, withLocalDaemon } from './route-harness';

withLocalDaemon();

const ID = 'my project/1';
const P = '/api/projects/my%20project%2F1';
const ENTRIES = [
  { name: 'Documents', path: '/Users/me/Documents', type: 'directory' },
  { name: 'notes.txt', path: '/Users/me/notes.txt', type: 'file' },
];
const RESULTS = [{ file: 'src/a.ts', line: 10, column: 4, text: 'const foo = 1;' }];
const RESOLVED = { relative: 'a.ts', absolute: '/r/a.ts', baseKind: 'project', basePath: '/r', contained: true };
const content = (c: string) => ({ path: 'x', content: c });
const projectFile = (c: string, contained = true) => ({ ...content(c), contained });

describe('file routes', () => {
  itSendsRoutes([
    {
      name: 'getProjectFile with a chat',
      call: () => files.getProjectFile(PORT, ID, 'src/a.ts', 'chat-abc'),
      url: `${P}/files?path=src%2Fa.ts&chatId=chat-abc`,
      init: GET,
      data: projectFile('x = 1'),
      result: 'x = 1',
    },
    {
      name: 'getProjectFile passes an absolute path through',
      call: () => files.getProjectFile(PORT, ID, '/repo/a.ts'),
      url: `${P}/files?path=%2Frepo%2Fa.ts`,
      init: GET,
      data: projectFile('abs'),
      result: 'abs',
    },
    {
      name: 'getProjectFileBase64',
      call: () => files.getProjectFileBase64(PORT, ID, 'logo.png', 'chat-abc'),
      url: `${P}/files?path=logo.png&encoding=base64&chatId=chat-abc`,
      init: GET,
      data: projectFile('aGVsbG8='),
      result: 'aGVsbG8=',
    },
    {
      name: 'getExternalFile',
      call: () => files.getExternalFile(PORT, '/tmp/notes.txt'),
      url: '/api/files/external?path=%2Ftmp%2Fnotes.txt',
      init: GET,
      data: content('hello'),
      result: 'hello',
    },
    {
      name: 'getExternalFile as base64',
      call: () => files.getExternalFile(PORT, '/tmp/img.png', 'base64'),
      url: '/api/files/external?path=%2Ftmp%2Fimg.png&encoding=base64',
      init: GET,
      data: content('aGVsbG8='),
      result: 'aGVsbG8=',
    },
    {
      name: 'getExternalFile from the folder of a chat',
      call: () => files.getExternalFile(PORT, 'notes.txt', undefined, 'chat-abc'),
      url: '/api/files/external?path=notes.txt&chatId=chat-abc',
      init: GET,
      data: content('hello'),
      result: 'hello',
    },
    {
      name: 'saveProjectFile without a chat',
      call: () => files.saveProjectFile(PORT, ID, 'src/a.ts', 'x'),
      url: `${P}/files`,
      init: send('PUT', { path: 'src/a.ts', content: 'x' }),
      data: { path: 'src/a.ts' },
      result: undefined,
    },
    {
      name: "saveProjectFile into the chat's worktree",
      call: () => files.saveProjectFile(PORT, ID, 'src/a.ts', 'x', 'chat-abc'),
      url: `${P}/files`,
      init: send('PUT', { path: 'src/a.ts', content: 'x', chatId: 'chat-abc' }),
      data: { path: 'src/a.ts' },
      result: undefined,
    },
    {
      name: 'searchFiles',
      call: () => files.searchFiles(PORT, ID, 'index'),
      url: `${P}/search/files?q=index&limit=30`,
      init: GET,
      data: [],
    },
    {
      name: 'searchFiles with a chat',
      call: () => files.searchFiles(PORT, ID, 'utils', 'chat-abc'),
      url: `${P}/search/files?q=utils&limit=30&chatId=chat-abc`,
      init: GET,
      data: [],
    },
    {
      name: 'searchFiles in a folder, pictures included',
      call: () => files.searchFiles(PORT, ID, 'cart', undefined, { path: 'src', viewable: true, limit: 5 }),
      url: `${P}/search/files?q=cart&limit=5&path=src&viewable=true`,
      init: GET,
      data: [],
    },
    {
      name: 'getFileTree at the root',
      call: () => files.getFileTree(PORT, ID),
      url: `${P}/tree?path=.`,
      init: GET,
      data: [],
    },
    {
      name: 'getFileTree in a dir with a chat',
      call: () => files.getFileTree(PORT, ID, 'src/components', 'chat-xyz'),
      url: `${P}/tree?path=src%2Fcomponents&chatId=chat-xyz`,
      init: GET,
      data: [],
    },
    {
      name: 'browseFilesystem unwraps the entries',
      call: () => files.browseFilesystem(PORT, '/Users/me'),
      url: '/api/filesystem/browse?path=%2FUsers%2Fme',
      init: GET,
      data: { path: '/Users/me', entries: ENTRIES },
      result: ENTRIES,
    },
    {
      name: 'browseFilesystem with file and hidden flags',
      call: () => files.browseFilesystem(PORT, '/Users/me', { includeFiles: true, includeHidden: false }),
      url: '/api/filesystem/browse?path=%2FUsers%2Fme&includeFiles=true&includeHidden=false',
      init: GET,
      data: { path: '/Users/me', entries: ENTRIES },
      result: ENTRIES,
    },
    {
      name: 'resolvePath',
      call: () => files.resolvePath(PORT, ID, 'src/index.ts'),
      url: `${P}/paths/resolve?path=src%2Findex.ts`,
      init: GET,
      data: RESOLVED,
    },
    {
      name: 'resolvePath with a chat',
      call: () => files.resolvePath(PORT, ID, 'src/index.ts', 'chat-abc'),
      url: `${P}/paths/resolve?path=src%2Findex.ts&chatId=chat-abc`,
      init: GET,
      data: RESOLVED,
    },
    {
      name: 'searchContent unwraps the results',
      call: () => files.searchContent(PORT, ID, 'foo', 'src'),
      url: `${P}/search/content?q=foo&path=src`,
      init: GET,
      data: { results: RESULTS },
      result: RESULTS,
    },
    {
      name: 'searchContent including ignored files in a chat',
      call: () => files.searchContent(PORT, ID, 'foo', 'src', { includeIgnored: true, chatId: 'chat-9' }),
      url: `${P}/search/content?q=foo&path=src&includeIgnored=true&chatId=chat-9`,
      init: GET,
      data: { results: RESULTS },
      result: RESULTS,
    },
  ]);
});

const ok = (data: unknown) => ({ ok: true, json: () => Promise.resolve({ success: true, data }) });
const refused = (error: string) => ({ ok: true, json: () => Promise.resolve({ success: false, error }) });
const OUTSIDE = 'Path outside project';

describe('getFileForView', () => {
  it('serves a contained file from the project route', async () => {
    fetchMock().mockResolvedValue(ok(projectFile('inside')));
    expect(await files.getFileForView(PORT, 'p1', 'src/a.ts', 'chat-1')).toEqual({
      content: 'inside',
      external: false,
    });
    expect(fetchMock()).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('keeps global symlinks read-only for base64=%s', async (base64) => {
    fetchMock().mockResolvedValue(ok(projectFile('release', false)));
    const file = await files.getFileForView(PORT, 'p1', 'link.txt', 'chat-1', { base64 });
    expect(file).toEqual({ content: 'release', external: true });
    expect(fetchMock()).toHaveBeenCalledTimes(1);
  });

  it('says where the copy of a file from a deleted worktree is', async () => {
    const absolutePath = '/data/kept-files/chat-1/qa/a.md';
    fetchMock().mockResolvedValue(ok({ ...content('12 cases'), kept: true, absolutePath }));
    const file = await files.getFileForView(PORT, 'p1', 'qa/a.md', 'chat-1');
    expect(file).toEqual({ content: '12 cases', external: true, keptAt: absolutePath });
  });

  it.each([
    { id: 'local', baseUrl: 'https://another.test' },
    { id: 'next', baseUrl: BASE },
  ])('never retries the previous path after switching to $id at $baseUrl', async ({ id, baseUrl }) => {
    let finish!: (response: ReturnType<typeof refused>) => void;
    fetchMock()
      .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
      .mockResolvedValueOnce(ok(content('other')));
    const read = files.getFileForView(PORT, 'p1', '/reports/old.txt');
    setActiveDaemon({ id, kind: 'remote', label: 'Next', baseUrl, token: null });
    finish(refused(OUTSIDE));
    await expect(read).rejects.toThrow(OUTSIDE);
    expect(fetchMock()).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a POSIX absolute path', '/tmp/out.txt', false, 'path=%2Ftmp%2Fout.txt'],
    ['a base64 read', '/tmp/img.png', true, 'path=%2Ftmp%2Fimg.png&encoding=base64'],
    ['a Windows drive-letter path', 'C:\\Users\\u\\shot.png', false, 'path=C%3A%5CUsers%5Cu%5Cshot.png'],
    ['a UNC path', '\\\\server\\share\\doc.txt', false, 'path=%5C%5Cserver%5Cshare%5Cdoc.txt'],
  ])('falls back to the external endpoint for %s outside the project', async (_what, path, base64, query) => {
    fetchMock()
      .mockResolvedValueOnce(refused(OUTSIDE))
      .mockResolvedValueOnce(ok(content('outside')));
    expect(await files.getFileForView(PORT, 'p1', path, undefined, { base64 })).toEqual({
      content: 'outside',
      external: true,
    });
    expect(calledUrl(0)).toBe(`${BASE}/api/projects/p1/files?${query}`);
    expect(calledUrl(1)).toBe(`${BASE}/api/files/external?${query}`);
  });

  it.each([
    ['a POSIX relative escape', '../../etc/passwd', OUTSIDE],
    ['a Windows relative escape', '..\\..\\secrets.txt', OUTSIDE],
    ['any other error on an absolute path', '/tmp/missing.txt', 'File not found'],
  ])('rethrows without a fallback for %s', async (_what, path, error) => {
    fetchMock().mockResolvedValue(refused(error));
    await expect(files.getFileForView(PORT, 'p1', path)).rejects.toThrow(error);
    expect(fetchMock()).toHaveBeenCalledTimes(1);
  });
});
