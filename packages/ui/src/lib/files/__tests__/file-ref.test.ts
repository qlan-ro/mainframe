import { expect, it } from 'vitest';
import { pathWithin, toFileRef, type FileBases } from '../file-ref';

const PROJECT = '/dev/app';
const WORKTREE = '/dev/app/.worktrees/feat';
const bases = { worktreePath: WORKTREE, projectPath: PROJECT };

// `relative` is the key tabs and buffers share, so one file has to give one key in every flavour.
it.each<[string, string, FileBases, string, string | undefined]>([
  ['absolute, in the worktree', `${WORKTREE}/src/a.ts`, bases, 'src/a.ts', `${WORKTREE}/src/a.ts`],
  ['relative, worktree first', 'src/a.ts', bases, 'src/a.ts', `${WORKTREE}/src/a.ts`],
  ['file:// in the worktree', `file://${WORKTREE}/src/a.ts`, bases, 'src/a.ts', `${WORKTREE}/src/a.ts`],
  ['backslashes', `${WORKTREE}\\src\\a.ts`, bases, 'src/a.ts', `${WORKTREE}/src/a.ts`],
  ['the worktree root', WORKTREE, bases, '', WORKTREE],
  ['absolute, in the project only', `${PROJECT}/README.md`, bases, 'README.md', `${PROJECT}/README.md`],
  ['absolute, without a worktree', `${PROJECT}/a.ts`, { projectPath: PROJECT }, 'a.ts', `${PROJECT}/a.ts`],
  ['relative, without a worktree', 'a.ts', { projectPath: PROJECT }, 'a.ts', `${PROJECT}/a.ts`],
  ['relative, without any base', 'src/a.ts', {}, 'src/a.ts', undefined],
  ['a leading ./', './src/a.ts', bases, 'src/a.ts', `${WORKTREE}/src/a.ts`],
  ['a base with a trailing slash', 'src/a.ts', { worktreePath: '/w/' }, 'src/a.ts', '/w/src/a.ts'],
  ['an encoded space', 'file:///dev/my%20app/a.ts', { projectPath: '/dev/my app' }, 'a.ts', '/dev/my app/a.ts'],
  [
    'a literal # and a stray %',
    'file:///dev/C#/100%/a.cs',
    { projectPath: '/dev' },
    'C#/100%/a.cs',
    '/dev/C#/100%/a.cs',
  ],
])('keys a file inside the workspace by its relative path: %s', (_name, path, from, relative, absolute) => {
  expect(toFileRef(path, from)).toEqual({ relative, absolute, isExternal: false });
});

it.each<[string, string, FileBases]>([
  ['outside every base', '/usr/lib/node.ts', bases],
  ['absolute without any base', '/usr/lib/node.ts', {}],
  ['file:// outside every base', 'file:///usr/lib/node.ts', bases],
])('keys an external file by its absolute path: %s', (_name, path, from) => {
  expect(toFileRef(path, from)).toEqual({
    relative: '/usr/lib/node.ts',
    absolute: '/usr/lib/node.ts',
    isExternal: true,
  });
});

it.each([
  ['a file in the folder', `${WORKTREE}/src/a.ts`, 'src/a.ts'],
  ['a file in the folder above', `${PROJECT}/src/a.ts`, `${PROJECT}/src/a.ts`],
  ['a folder whose name only starts the same', `${WORKTREE}-2/a.ts`, `${WORKTREE}-2/a.ts`],
  ['the folder itself', WORKTREE, WORKTREE],
  ['a backslash in a name', `${WORKTREE}/a\\b.ts`, 'a\\b.ts'],
  ['a rest that would read as another absolute path', `${WORKTREE}//etc/hosts`, `${WORKTREE}//etc/hosts`],
  ['a rest that would read as the home folder', `${WORKTREE}/~/.zshrc`, `${WORKTREE}/~/.zshrc`],
  ['a rest that leaves the folder', `${WORKTREE}/../a.ts`, `${WORKTREE}/../a.ts`],
  ['a rest that would read as a drive', `${WORKTREE}/C:/a.ts`, `${WORKTREE}/C:/a.ts`],
  ['a name that starts with two dots', `${WORKTREE}/..a`, '..a'],
  ['a path from a folder not said', 'src/a.ts', './src/a.ts'],
  ['a path from the folder the agent is in', '../a.ts', '../a.ts'],
])('shortens only what lies in the folder: %s', (_name, path, shown) => {
  expect(pathWithin(WORKTREE, path)).toBe(shown);
});
