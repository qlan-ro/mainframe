import { describe, expect, it } from 'vitest';
import { addRunTab, type RunState, type RunTab } from '../run-pane';
import {
  activeFileTab,
  findOpenFileTab,
  moveTabToPaneEdge,
  openFileTab,
  promoteFileTab,
  resolveHtmlTab,
  type OpenFileTarget,
} from '../run-pane-file-tabs';

const code = (path: string, extra: Partial<OpenFileTarget> = {}): OpenFileTarget => ({
  kind: 'code',
  path,
  title: path.split('/').pop()!,
  ...extra,
});

const paneTabs = (run: RunState, idx = 0): RunTab[] => run.panes[idx]!.tabs;

/** Two panes, each holding one terminal. */
function split(): RunState {
  const one = addRunTab(null, { id: 'term', kind: 'terminal', title: 'zsh' })!;
  return moveTabToPaneEdge(addRunTab(one, { id: 'term2', kind: 'terminal', title: 'zsh 2' })!, 'term2', 'right');
}

describe('openFileTab — preview slot', () => {
  it('replaces the preview in its strip position and never demotes a permanent tab', () => {
    let run = openFileTab(null, code('/pinned.ts'), 'permanent').run;
    run = openFileTab(run, code('/a.ts'), 'preview').run;
    run = openFileTab(run, code('/tail.ts'), 'permanent').run;
    run = openFileTab(run, code('/b.ts'), 'preview').run;
    expect(paneTabs(run).map((t) => t.path)).toEqual(['/pinned.ts', '/b.ts', '/tail.ts']);
    run = openFileTab(run, code('/pinned.ts'), 'preview').run;
    expect(paneTabs(run)[0]!.mode).toBe('permanent');
  });

  it('keeps one preview per pane, and focuses a file open in another pane instead of duplicating it', () => {
    const base = split();
    const [p0, p1] = base.panes.map((p) => p.id);
    const a = openFileTab(base, code('/a.ts'), 'preview', p0);
    const b = openFileTab(a.run, code('/b.ts'), 'preview', p1);
    const previews = (idx: number) =>
      paneTabs(b.run, idx)
        .filter((t) => t.mode === 'preview')
        .map((t) => t.path);
    expect(previews(0)).toEqual(['/a.ts']);
    expect(previews(1)).toEqual(['/b.ts']);

    const again = openFileTab(b.run, code('/b.ts'), 'preview', p0);
    expect(again.tabId).toBe(b.tabId);
    expect(paneTabs(again.run, 0).some((t) => t.path === '/b.ts')).toBe(false);
    expect(again.run.panes[1]!.active).toBe(b.tabId);

    expect(promoteFileTab(b.run, b.tabId).panes[1]!.tabs.find((t) => t.id === b.tabId)!.mode).toBe('permanent');
    const fallback = openFileTab(b.run, code('/c.ts'), 'permanent', 'pane-gone');
    expect(paneTabs(fallback.run, 0).map((t) => t.id)).toEqual(['term', a.tabId, fallback.tabId]);
  });

  it('focuses an HTML tab across panes and keeps same-path tabs on another daemon separate', () => {
    const base = split();
    const target = code('site/../report.html', { kind: 'html', scopeKey: 'p:/r', daemonId: 'local' });
    const first = openFileTab(base, target, 'permanent', base.panes[1]!.id);
    const second = openFileTab(first.run, { ...target, daemonId: 'other' }, 'permanent');
    const again = openFileTab(
      second.run,
      { ...target, alternatePath: target.path, path: '/r/' + target.path },
      'permanent',
    );
    expect(second.tabId).not.toBe(first.tabId);
    expect(again.run.panes[1]!.active).toBe(first.tabId);
    expect(again.tabId).toBe(first.tabId);
    expect(activeFileTab({ ...again.run, panes: [again.run.panes[1]!] })?.path).toBe('/r/site/../report.html');
    expect(paneTabs(again.run, 0).map((t) => t.id)).toEqual(['term', second.tabId]);
  });

  it('merges a late HTML alias across panes without stealing focus or removing another scope', () => {
    const location = { access: 'worktree' as const, absolutePath: '/repo/report.html' };
    const target = code('report.html', { kind: 'html', scopeKey: 'worktree', daemonId: 'local' });
    const base = split();
    const [left, right] = base.panes;
    const original = openFileTab(base, target, 'permanent', right!.id);
    const resolved = resolveHtmlTab(original.run, activeFileTab(original.run)!, location);
    const other = openFileTab(resolved.run, { ...target, scopeKey: 'other' }, 'permanent', left!.id);
    const separate = resolveHtmlTab(other.run, activeFileTab(other.run)!, location);
    const pending = openFileTab(separate.run, { ...target, path: 'docs/../report.html' }, 'permanent', left!.id);
    const alias = activeFileTab(pending.run)!;
    const latest = openFileTab(pending.run, code('other.ts'), 'permanent', left!.id);
    const merged = resolveHtmlTab(latest.run, alias, location);
    expect(merged.tabId).toBe(original.tabId);
    expect(merged.run.panes[0]?.active).toBe(latest.tabId);
    expect(paneTabs(merged.run, 0).map((t) => t.id)).toEqual(['term', other.tabId, latest.tabId]);
    expect(paneTabs(merged.run, 1).map((t) => t.id)).toEqual(['term2', original.tabId]);
  });

  it('keeps one preview per scope', () => {
    const a = openFileTab(null, code('/a.ts', { scopeKey: 'proj:/wt-a' }), 'preview');
    const b = openFileTab(a.run, code('/b.ts', { scopeKey: 'proj:/wt-b' }), 'preview');
    expect(paneTabs(b.run).map((t) => [t.path, t.scopeKey])).toEqual([
      ['/a.ts', 'proj:/wt-a'],
      ['/b.ts', 'proj:/wt-b'],
    ]);
    const c = openFileTab(b.run, code('/c.ts', { scopeKey: 'proj:/wt-a' }), 'preview');
    expect(paneTabs(c.run).map((t) => t.path)).toEqual(['/c.ts', '/b.ts']);
  });
});

describe('openFileTab — diff tabs', () => {
  it('re-opening a diff refreshes its sides, and a code tab on the same path coexists', () => {
    const diff = (original: string, modified: string): OpenFileTarget => ({
      kind: 'diff',
      path: '/a.ts',
      title: 'a.ts',
      original,
      modified,
    });
    const first = openFileTab(null, diff('v1', 'v2'), 'permanent');
    const second = openFileTab(first.run, diff('v2', 'v3'), 'permanent');
    expect(second.tabId).toBe(first.tabId);
    expect(paneTabs(second.run)).toMatchObject([{ original: 'v2', modified: 'v3' }]);
    const both = openFileTab(second.run, code('/a.ts'), 'permanent').run;
    expect(paneTabs(both).map((t) => t.kind)).toEqual(['diff', 'code']);
  });
});

it('promoteFileTab makes a preview tab permanent under the same id', () => {
  const { run, tabId } = openFileTab(null, code('/a.ts'), 'preview');
  expect(paneTabs(promoteFileTab(run, tabId))[0]).toMatchObject({ id: tabId, mode: 'permanent' });
  expect(promoteFileTab(run, 'nope')).toBe(run);
});

it('findOpenFileTab reads a closed workspace as nothing open', () => {
  expect(findOpenFileTab(null, { kind: 'code', path: '/a.ts' })).toBeNull();
});

it.each<[RunTab['kind'], boolean]>([
  ['code', true],
  ['diff', true],
  ['skill', true],
  ['viewer', true],
  ['html', true],
  ['preview', false],
  ['console', false],
  ['terminal', false],
  ['url', false],
])('activeFileTab treats a focused %s tab as a file: %s', (kind, isFile) => {
  const tab: RunTab = { id: 't', kind, title: kind };
  expect(activeFileTab(addRunTab(null, tab))).toBe(isFile ? tab : null);
});

describe('moveTabToPaneEdge', () => {
  it('an edge drop splits the workspace and keeps the tab id', () => {
    const first = openFileTab(null, code('/a.ts'), 'permanent').run;
    const moved = openFileTab(first, code('/b.ts'), 'permanent');
    const run = moveTabToPaneEdge(moved.run, moved.tabId, 'right');
    expect(run.dir).toBe('v');
    expect(run.panes.map((p) => p.tabs.map((t) => t.path))).toEqual([['/a.ts'], ['/b.ts']]);
    expect(paneTabs(run, 1)[0]!.id).toBe(moved.tabId);
    expect(moveTabToPaneEdge(first, paneTabs(first)[0]!.id, 'right')).toBe(first);
    expect(moveTabToPaneEdge(first, 'nope', 'right')).toBe(first);
  });

  it('a center drop joins the first pane', () => {
    const run = moveTabToPaneEdge(split(), 'term2', 'center');
    expect(run.panes.map((p) => p.tabs.map((t) => t.id))).toEqual([['term', 'term2']]);
  });
});
