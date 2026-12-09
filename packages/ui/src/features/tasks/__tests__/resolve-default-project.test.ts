import { describe, it, expect } from 'vitest';
import { resolveDefaultTaskProject } from '../resolve-default-project';

describe('resolveDefaultTaskProject', () => {
  it.each([
    ['the active project when in the set', ['proj-1', 'proj-2'], 'proj-2', 'proj-2'],
    ['the first id when the active project is not in the set', ['proj-1', 'proj-2'], 'proj-9', 'proj-1'],
    ['null with no projects', [], 'proj-1', null],
    ['null with no projects and no active one', [], null, null],
  ])('returns %s', (_name, ids, active, expected) => {
    expect(resolveDefaultTaskProject(ids, active)).toBe(expected);
  });
});
