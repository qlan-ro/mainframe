import { expect, it } from 'vitest';
import { activeLaunchScope } from '../launch-scope';

it.each([
  ['the worktree over the project', 'proj-1', '/wt', '/proj', 'proj-1:/wt'],
  ['the project without a worktree', 'proj-1', undefined, '/proj', 'proj-1:/proj'],
  ['nothing without a project ID', undefined, '/wt', '/proj', null],
  ['nothing without a path', 'proj-1', undefined, undefined, null],
])('scopes launches to %s', (_name, projectId, worktreePath, projectPath, scope) => {
  expect(activeLaunchScope(projectId, worktreePath, projectPath)).toBe(scope);
});
