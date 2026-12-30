import { expect, it } from 'vitest';
import { newSessionRequest, sessionCwd, type ChatHome, type SessionDraft } from '../../src/sessions/session-cwd';

const ROOTS = { projectPath: '/garden', scratchRoot: '/data/scratch' };
const chat = (overrides: Partial<ChatHome> = {}) => ({
  noProject: false,
  ...overrides,
});

it.each<[string, ReturnType<typeof chat>, string | undefined, string | null]>([
  ['a project chat runs in its project root', chat(), '/garden', '/garden'],
  ['a sent chat keeps its original folder', chat({ boundProjectPath: '/first' }), '/garden', '/first'],
  ['an explicit worktree wins', chat({ boundProjectPath: '/first', worktreePath: '/wt' }), '/garden', '/wt'],
  ['a worktree chat runs in its worktree', chat({ worktreePath: '/garden-wt/feat' }), '/garden', '/garden-wt/feat'],
  [
    'a scratch chat, or its side chat, runs in the directory its record names',
    chat({ noProject: true, scratchPath: '/data/scratch/seedlings' }),
    undefined,
    '/data/scratch/seedlings',
  ],
  ['a scratch chat has none before its record names one', chat({ noProject: true }), '/garden', null],
  ['a project chat has none before its project is known', chat(), undefined, null],
])('%s', (_name, home, projectPath, expected) => {
  expect(sessionCwd(home, projectPath)).toBe(expected);
});

const meta = (request: ReturnType<typeof newSessionRequest>) => request._meta?.['_mainframe.dev'];

it.each<[string, SessionDraft, { cwd: string; meta: object }]>([
  ['a project root', { projectId: 'garden' }, { cwd: '/garden', meta: { projectId: 'garden' } }],
  [
    'a selected linked folder of a named project',
    { projectId: 'garden', boundProjectPath: '/brochures' },
    { cwd: '/brochures', meta: { projectId: 'garden' } },
  ],
  [
    'a linked folder with the additional folders picked beside it',
    { projectId: 'garden', boundProjectPath: '/site', inputFolders: ['/brochures'] },
    { cwd: '/site', meta: { projectId: 'garden', inputFolders: ['/brochures'] } },
  ],
  [
    'a worktree, with its branch, its linked folder and the chat settings',
    {
      projectId: 'garden',
      boundProjectPath: '/brochures',
      worktree: { path: '/garden-wt/feat', branchName: 'feat' },
      model: 'opus',
      permissionMode: 'plan',
      requestId: 'start-1',
    },
    {
      cwd: '/garden-wt/feat',
      meta: {
        projectId: 'garden',
        worktreePath: '/garden-wt/feat',
        branchName: 'feat',
        boundProjectPath: '/brochures',
        model: 'opus',
        permissionMode: 'plan',
        requestId: 'start-1',
      },
    },
  ],
  [
    'a scratch chat at the scratch root',
    { temporary: true },
    { cwd: '/data/scratch', meta: { noProject: true, temporary: true } },
  ],
  [
    'a scratch chat, never with a worktree or bound folder',
    { boundProjectPath: '/brochures', worktree: { path: '/wt', branchName: 'b' } },
    { cwd: '/data/scratch', meta: { noProject: true } },
  ],
])('creates in %s', (_name, draft, expected) => {
  const request = newSessionRequest(draft, ROOTS);
  expect({ cwd: request.cwd, meta: meta(request) }).toStrictEqual(expected);
  expect(request.mcpServers).toEqual([]);
});

it.each<[string, SessionDraft, Partial<typeof ROOTS>, RegExp]>([
  [
    'a project the client has not listed',
    { projectId: 'garden' },
    { projectPath: undefined },
    /Unknown project garden/,
  ],
  [
    'a scratch chat on a daemon that advertised no scratch root',
    {},
    { scratchRoot: undefined },
    /no folder for sessions/,
  ],
])('refuses to guess a cwd for %s', (_name, draft, roots, message) => {
  expect(() => newSessionRequest(draft, { ...ROOTS, ...roots })).toThrow(message);
});
