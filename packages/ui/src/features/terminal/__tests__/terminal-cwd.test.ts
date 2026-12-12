import { afterEach, expect, it } from 'vitest';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { resolveCwd } from '../terminal-cwd';

const LOCAL = getActiveDaemon();
const HOME = '/Users/me';

afterEach(() => setActiveDaemon(LOCAL));

it.each([
  ['the worktree before the project', 'local', '/wt', '/proj', '/wt'],
  ['the project without a worktree', 'local', undefined, '/proj', '/proj'],
  ['home without either', 'local', undefined, undefined, HOME],
  ['the project when the worktree is blank', 'local', '   ', '/proj', '/proj'],
  ['a trimmed path', 'local', '  /wt  ', undefined, '/wt'],
  ['home on a remote daemon, whose worktree is not on this machine', 'remote', '/srv/wt', '/srv/proj', HOME],
  ['home on a remote daemon, whose project is not on this machine', 'remote', undefined, '/srv/proj', HOME],
] as const)('opens a terminal in %s', (_name, kind, worktreePath, projectPath, cwd) => {
  setActiveDaemon({ ...LOCAL, kind });
  expect(resolveCwd({ worktreePath, projectPath, homedir: HOME })).toBe(cwd);
});
