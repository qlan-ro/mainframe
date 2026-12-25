import { beforeEach, describe, expect, it } from 'vitest';
import type { RunDropEdge, RunState, RunTab } from '../run-pane';
import { addRunTab as addRunTabTo, moveTabToRun } from '../run-pane';
import { useActiveBasesStore } from '../active-bases-store';
import { isSurfaceFloor, useLayoutStore } from '../layout';

const store = () => useLayoutStore.getState();
const isActive = (surface: 'chat' | 'workspace') => store().layout.top.includes(surface);
const paneIds = () => store().run?.panes.map((p) => p.tabs.map((t) => t.id)) ?? null;
const guest = (id: string, over: Partial<RunTab> = {}): RunTab => ({ id, kind: 'code', title: id, ...over });

beforeEach(() => {
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: null,
  });
  useActiveBasesStore.setState({ bases: {}, scopeKey: null });
});

describe('surfaces', () => {
  it('never hides the last lit surface', () => {
    expect(isSurfaceFloor(store().layout, 'chat')).toBe(true);
    store().toggleSurface('chat');
    expect(isActive('chat')).toBe(true);
    store().toggleSurface('workspace');
    expect(isSurfaceFloor(store().layout, 'chat')).toBe(false);
    store().toggleSurface('chat');
    expect(store().layout.top).toEqual(['workspace']);
    expect(isSurfaceFloor(store().layout, 'workspace')).toBe(true);
    store().toggleSurface('workspace');
    expect(isActive('workspace')).toBe(true);
    store().toggleSurface('chat');
    expect(store().layout.top).toEqual(['chat', 'workspace']);
  });

  it('hiding the workspace keeps its panes for when it is shown again', () => {
    store().addRunTab({ id: 't1', kind: 'terminal', title: 'zsh' });
    store().toggleSurface('workspace');
    expect(isActive('workspace')).toBe(false);
    expect(paneIds()).toEqual([['t1']]);
    store().toggleSurface('workspace');
    expect(isActive('workspace')).toBe(true);
    expect(paneIds()).toEqual([['t1']]);
  });

  it('setTopFrac splits the two surfaces by the dragged fraction', () => {
    store().toggleSurface('workspace');
    store().setTopFrac(0.6);
    expect(store().layout.topFlex['chat']).toBeCloseTo(0.6);
    expect(store().layout.topFlex['workspace']).toBeCloseTo(0.4);
  });

  it('setTopFrac clamps below 0.18 to 0.18', () => {
    store().toggleSurface('workspace');
    store().setTopFrac(0.05);
    expect(store().layout.topFlex['chat']).toBeCloseTo(0.18);
  });
});

describe('adding tabs', () => {
  it('adds to the targeted pane, and adds nothing when that pane is gone', () => {
    expect(store().addRunTab({ id: 't1', kind: 'terminal', title: 'sh' }, 'pane-gone')).toBe(false);
    expect(store().run).toBeNull();
    expect(isActive('workspace')).toBe(false);

    expect(store().addRunTab(guest('a'))).toBe(true);
    expect(isActive('workspace')).toBe(true);
    useLayoutStore.setState({ run: moveTabToRun(store().run, guest('b'), 'right') });
    const second = store().run!.panes[1]!.id;
    expect(store().addRunTab(guest('c'), second)).toBe(true);
    expect(paneIds()).toEqual([['a'], ['b', 'c']]);
    expect(store().run!.panes[1]!.active).toBe('c');
    expect(store().addRunTab(guest('d'), 'pane-closed')).toBe(false);
    expect(paneIds()).toEqual([['a'], ['b', 'c']]);
  });

  const preview = (config: string, id: string, scopeKey?: string): RunTab => ({
    id,
    kind: 'preview',
    title: config,
    config,
    scopeKey,
  });
  it.each([
    ['the same preview config focuses the first tab', preview('dev', 'a'), preview('dev', 'b'), ['a'], 'a'],
    ['another preview config appends', preview('dev', 'a'), preview('app', 'b'), ['a', 'b'], 'b'],
    [
      'the same config in the same scope focuses the first tab',
      preview('dev', 'a', 'p:/a'),
      preview('dev', 'b', 'p:/a'),
      ['a'],
      'a',
    ],
    [
      'the same config in another scope appends',
      preview('dev', 'a', 'p:/a'),
      preview('dev', 'b', 'p:/b'),
      ['a', 'b'],
      'b',
    ],
    [
      'a console of another config never reuses the first tab',
      { ...preview('Core Daemon', 'a'), kind: 'console' as const },
      { ...preview('Worker', 'b'), kind: 'console' as const },
      ['a', 'b'],
      'b',
    ],
    [
      'a relaunched console focuses the first tab',
      { ...preview('Core Daemon', 'a'), kind: 'console' as const },
      { ...preview('Core Daemon', 'b'), kind: 'console' as const },
      ['a'],
      'a',
    ],
  ])('process tabs: %s', (_name, first, second, ids, active) => {
    store().addRunTab(first);
    store().addRunTab(second);
    expect(paneIds()).toEqual([ids]);
    expect(store().run!.panes[0]!.active).toBe(active);
  });

  it('a relaunched preview focuses its tab in the other pane instead of adding one', () => {
    const run = moveTabToRun(addRunTabTo(null, preview('dev', 'a'))!, guest('x'), 'right');
    const next = addRunTabTo(run, preview('dev', 'b'), run.panes[1]!.id)!;
    expect(next.panes.map((p) => [p.tabs.map((t) => t.id), p.active])).toEqual([
      [['a'], 'a'],
      [['x'], 'x'],
    ]);
  });

  const one = () => moveTabToRun(null, guest('a'), 'center');
  it.each<[string, () => RunState | null, RunDropEdge, string[][], RunState['dir']]>([
    ['a center drop joins the pane', one, 'center', [['a', 'b']], 'v'],
    ['an edge drop splits the workspace', one, 'right', [['a'], ['b']], 'v'],
    ['a left drop puts the new pane first', one, 'left', [['b'], ['a']], 'v'],
    ['a bottom drop stacks the panes', one, 'bottom', [['a'], ['b']], 'h'],
    [
      'an edge drop while split joins the first pane',
      () => moveTabToRun(one(), guest('x'), 'right'),
      'left',
      [['a', 'b'], ['x']],
      'v',
    ],
    ['an edge drop on an empty workspace fills one pane', () => null, 'right', [['b']], 'v'],
  ])('moveTabToRun: %s', (_name, start, edge, expected, dir) => {
    const run = moveTabToRun(start(), guest('b'), edge);
    expect(run.panes.map((p) => p.tabs.map((t) => t.id))).toEqual(expected);
    expect(run.dir).toBe(dir);
  });
});

describe('closing tabs (W5)', () => {
  beforeEach(() => useActiveBasesStore.setState({ bases: {}, scopeKey: 'proj:/a' }));
  const open = (id: string, over: Partial<RunTab> = {}) =>
    store().addRunTab(guest(id, { scopeKey: 'proj:/a', ...over }));
  const close = (id: string) => store().closeRunTab(store().run!.panes[0]!.id, id);

  it('selects the next visible neighbour when closing a middle tab', () => {
    open('a');
    open('b');
    open('hidden', { scopeKey: 'proj:/b' });
    open('c');
    open('d');
    store().activateRunTab(store().run!.panes[0]!.id, 'b');
    close('b');
    expect(store().run!.panes[0]!.active).toBe('c');
  });

  it('collapses the workspace with the last tab, and not before', () => {
    open('a');
    open('b');
    close('b');
    expect(isActive('workspace')).toBe(true);
    expect(store().run!.panes[0]!.active).toBe('a');
    close('a');
    expect(isActive('workspace')).toBe(false);
    expect(store().run).toBeNull();
    store().toggleSurface('workspace');
    expect(isActive('workspace')).toBe(true);
  });

  it('collapses with the last VISIBLE tab: one of another worktree stays, unseen', () => {
    open('other', { scopeKey: 'proj:/b' });
    open('a');
    close('a');
    expect(isActive('workspace')).toBe(false);
    expect(paneIds()).toEqual([['other']]);
  });

  it('stays open while a chat tab is left, which every scope shows', () => {
    open('chat', { kind: 'chat', chatId: 'fork-1', role: 'fork', scopeKey: undefined });
    open('a');
    close('a');
    expect(isActive('workspace')).toBe(true);
    close('chat');
    expect(isActive('workspace')).toBe(false);
  });

  it('brings chat back when the workspace was alone', () => {
    open('a');
    store().toggleSurface('chat');
    close('a');
    expect(store().layout.top).toEqual(['chat']);
  });
});

describe('per-session workspaces', () => {
  it('remembers each session layout and panes across a switch away and back', () => {
    store().setActiveSession('s1');
    store().addRunTab(guest('a'));
    store().setActiveSession('s2');
    expect(store().layout.top).toEqual(['chat']);
    expect(store().run).toBeNull();
    store().setActiveSession('s1');
    expect(isActive('workspace')).toBe(true);
    expect(paneIds()).toEqual([['a']]);
  });

  const chat: RunTab = { id: 'chat-b', kind: 'chat', title: 'B', chatId: 'b', role: 'session' };
  it('addSessionTab adds to the active session on screen', () => {
    store().setActiveSession('a');
    store().addSessionTab('a', chat);
    expect(store().layout.top).toEqual(['chat', 'workspace']);
    expect(store().run!.panes[0]!.active).toBe('chat-b');
  });

  it('addSessionTab adds to an off-screen session once, leaving the one on screen alone', () => {
    store().setActiveSession('a');
    store().addSessionTab('c', chat);
    store().addSessionTab('c', { ...chat, id: 'again' });
    expect(store().layout.top).toEqual(['chat']);
    expect(store().run).toBeNull();
    store().setActiveSession('c');
    expect(store().layout.top).toEqual(['chat', 'workspace']);
    expect(paneIds()).toEqual([['chat-b']]);
  });
});
