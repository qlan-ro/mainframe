import { expect, it } from 'vitest';
import { newSessionRequest, sessionCwd, type SessionDraft } from '../../src/sessions/session-cwd';

const ROOTS = { projectPath: '/garden', scratchRoot: '/data/scratch' };
const chat = (overrides: { noProject?: boolean; worktreePath?: string } = {}) => ({
  id: 'seedlings',
  noProject: false,
  ...overrides,
});

it.each<[string, ReturnType<typeof chat>, string | undefined, string | undefined, string | null]>([
  ['a project chat runs in its project root', chat(), '/garden', '/data/scratch', '/garden'],
  [
    'a worktree chat runs in its worktree',
    chat({ worktreePath: '/garden-wt/feat' }),
    '/garden',
    undefined,
    '/garden-wt/feat',
  ],
  [
    'a scratch chat runs in its own directory below the root',
    chat({ noProject: true }),
    undefined,
    '/data/scratch',
    '/data/scratch/seedlings',
  ],
  ['a scratch chat has none before the root is known', chat({ noProject: true }), '/garden', undefined, null],
  ['a project chat has none before its project is known', chat(), undefined, '/data/scratch', null],
])('%s', (_name, home, projectPath, scratchRoot, expected) => {
  expect(sessionCwd(home, projectPath, scratchRoot)).toBe(expected);
});

const meta = (request: ReturnType<typeof newSessionRequest>) => request._meta?.['_mainframe.dev'];

it.each<[string, SessionDraft, { cwd: string; meta: object }]>([
  ['a project root', { projectId: 'garden' }, { cwd: '/garden', meta: { projectId: 'garden' } }],
  [
    'a worktree, with its branch and the chat settings',
    {
      projectId: 'garden',
      worktree: { path: '/garden-wt/feat', branchName: 'feat' },
      model: 'opus',
      permissionMode: 'plan',
    },
    {
      cwd: '/garden-wt/feat',
      meta: {
        projectId: 'garden',
        worktreePath: '/garden-wt/feat',
        branchName: 'feat',
        model: 'opus',
        permissionMode: 'plan',
      },
    },
  ],
  [
    'a scratch chat at the scratch root',
    { temporary: true },
    { cwd: '/data/scratch', meta: { noProject: true, temporary: true } },
  ],
  [
    'a scratch chat, never with a worktree',
    { worktree: { path: '/wt', branchName: 'b' } },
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
  ['a scratch chat on a daemon that advertised no scratch root', {}, { scratchRoot: undefined }, /scratch root/],
])('refuses to guess a cwd for %s', (_name, draft, roots, message) => {
  expect(() => newSessionRequest(draft, { ...ROOTS, ...roots })).toThrow(message);
});
