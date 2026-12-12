import { expect, it } from 'vitest';
import { draftRowVisible } from '../draft-row';

it.each<[boolean, string, string | null | undefined, string[]]>([
  [false, 'no draft', undefined, []],
  [false, 'no draft, in a scope', undefined, ['proj-a']],
  [true, 'a draft with every project in view', 'proj-a', []],
  [true, 'a draft of a project in scope', 'proj-a', ['proj-a']],
  [false, 'a draft of a project outside the scope', 'proj-a', ['proj-b']],
  [true, 'a "No project" draft with every project in view', null, []],
  [true, 'a "No project" draft in any scope (todo #346)', null, ['proj-a']],
])('is %s for %s', (visible, _draft, projectId, scope) => {
  const model = projectId === undefined ? null : { newThreadId: '__LOCALID_1', projectId };
  expect(draftRowVisible(model, new Set(scope))).toBe(visible);
});
