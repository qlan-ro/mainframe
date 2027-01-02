import { describe, it, expect } from 'vitest';
import { filterRunByScope } from '../run-scope-filter';
import type { RunPane, RunState, RunTab } from '../run-pane';

const A = 'proj-A:/ws/a';
const B = 'proj-B:/ws/b';

const tab = (id: string, scopeKey?: string): RunTab => ({ id, kind: 'preview', title: id, config: 'dev', scopeKey });
const pane = (id: string, active: string, tabs: RunTab[]): RunPane => ({ id, active, tabs });
const run = (flex: number[], ...panes: RunPane[]): RunState => ({ dir: 'v', flex, panes });

const mixed = run([1, 1], pane('p', 't2', [tab('t1', A), tab('t2', B), { id: 't3', kind: 'terminal', title: 'sh' }]));
const twoPanes = run([0.3, 0.7], pane('p1', 'a', [tab('a', A)]), pane('p2', 'b', [tab('b', B)]));
const shell = (id: string, scopeKey: string): RunTab => ({ id, kind: 'terminal', title: id, scopeKey });
const moved = run([1, 1], pane('p', 's1', [shell('s1', A), tab('t1', A), shell('s2', B)]));
const bothInA = run([0.4, 0.6], pane('p1', 'a2', [tab('a1', A), tab('a2', A)]), pane('p2', 'c', [tab('c', A)]));

describe('filterRunByScope keeps only the tabs of the active scope', () => {
  it.each([
    [
      'scoped tabs of another scope and unscoped tabs drop; active moves to the survivor',
      mixed,
      A,
      [{ active: 't1', tabs: ['t1'] }],
      [1, 1],
    ],
    ['a null scope keeps only unscoped tabs', mixed, null, [{ active: 't3', tabs: ['t3'] }], [1, 1]],
    [
      'an emptied pane drops and the survivor takes the full width',
      twoPanes,
      A,
      [{ active: 'a', tabs: ['a'] }],
      [1, 1],
    ],
    [
      'panes wholly in scope keep their tabs, active tabs and widths',
      bothInA,
      A,
      [
        { active: 'a2', tabs: ['a1', 'a2'] },
        { active: 'c', tabs: ['c'] },
      ],
      [0.4, 0.6],
    ],
    [
      'a terminal stays when its session moves to a worktree of the project',
      moved,
      'proj-A:/ws/a/.worktrees/x',
      [{ active: 's1', tabs: ['s1'] }],
      [1, 1],
    ],
    ['nothing in scope leaves nothing', mixed, 'proj-C:/x', null, null],
    ['no workspace leaves nothing', null, A, null, null],
  ])('%s', (_name, input, scope, expected, flex) => {
    const out = filterRunByScope(input, scope);
    expect(out?.panes.map((p) => ({ active: p.active, tabs: p.tabs.map((t) => t.id) })) ?? null).toEqual(expected);
    expect(out ? [out.dir, out.flex] : null).toEqual(flex && ['v', flex]);
  });
});
