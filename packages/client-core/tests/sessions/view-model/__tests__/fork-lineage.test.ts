import { describe, it, expect } from 'vitest';
import {
  classifyParent,
  forkCount,
  lineageAnchors,
  nestForks,
  parentLineageInteractive,
  parentLineageText,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/fork-lineage';
import { item, ids, depths } from './fork-lineage-fixtures';

describe('nestForks', () => {
  it('leaves a parentless list in its incoming order, all at depth 0', () => {
    const items = [item('a'), item('b'), item('c')];
    const rows = nestForks(items);
    expect(ids(rows)).toEqual(['a', 'b', 'c']);
    expect(depths(rows)).toEqual({ a: 0, b: 0, c: 0 });
  });

  it("nests a fork directly after its parent at the parent's own position, even when the fork itself sorted earlier", () => {
    const items = [item('fork', { parentChatId: 'parent' }), item('other'), item('parent')];
    const rows = nestForks(items);
    // 'other' is the only other root, so it keeps its own position; 'parent'
    // (a root) is followed immediately by its child 'fork', regardless of
    // where 'fork' sorted in the input.
    expect(ids(rows)).toEqual(['other', 'parent', 'fork']);
    expect(depths(rows)).toEqual({ other: 0, parent: 0, fork: 1 });
  });

  const parent = item('P');
  const stale = { ...item('__LOCALID_x'), remoteId: 'P' };
  const fork = item('fork', { parentChatId: 'P' });

  it.each([
    { order: 'exact id first', items: [parent, stale, fork], expected: ['P', 'fork', '__LOCALID_x'] },
    { order: 'stale local id first', items: [stale, parent, fork], expected: ['__LOCALID_x', 'P', 'fork'] },
  ])('nests the fork under the exact parent id when a remoteId also matches ($order)', ({ items, expected }) => {
    const rows = nestForks(items);
    expect(ids(rows)).toEqual(expected);
    expect(depths(rows)).toEqual({ P: 0, __LOCALID_x: 0, fork: 1 });
  });

  it("places a root's whole descendant block at the root's own position", () => {
    const items = [
      item('parent'),
      item('sibling'),
      item('fork1', { parentChatId: 'parent' }),
      item('fork2', { parentChatId: 'parent' }),
    ];
    const rows = nestForks(items);
    expect(ids(rows)).toEqual(['parent', 'fork1', 'fork2', 'sibling']);
    expect(depths(rows)).toEqual({ parent: 0, fork1: 1, fork2: 1, sibling: 0 });
  });

  it('keeps descendant siblings in the group order they arrived in', () => {
    const items = [
      item('parent'),
      item('fork-b', { parentChatId: 'parent' }),
      item('fork-a', { parentChatId: 'parent' }),
    ];
    const rows = nestForks(items);
    expect(ids(rows)).toEqual(['parent', 'fork-b', 'fork-a']);
  });

  it('caps indentation at two levels for a fork-of-a-fork-of-a-fork', () => {
    const items = [
      item('root'),
      item('gen1', { parentChatId: 'root' }),
      item('gen2', { parentChatId: 'gen1' }),
      item('gen3', { parentChatId: 'gen2' }),
    ];
    const rows = nestForks(items);
    expect(ids(rows)).toEqual(['root', 'gen1', 'gen2', 'gen3']);
    expect(depths(rows)).toEqual({ root: 0, gen1: 1, gen2: 2, gen3: 2 });
  });

  it('leaves a fork whose parent is not in this array flat at depth 0', () => {
    const items = [item('fork', { parentChatId: 'not-here' }), item('other')];
    const rows = nestForks(items);
    expect(ids(rows)).toEqual(['fork', 'other']);
    expect(depths(rows)).toEqual({ fork: 0, other: 0 });
  });

  it('renders a self-referencing chat flat and terminates', () => {
    const items = [item('self', { parentChatId: 'self' }), item('other')];
    const rows = nestForks(items);
    expect(ids(rows)).toEqual(['self', 'other']);
    expect(depths(rows).self).toBe(0);
  });

  it('renders a two-chat cycle flat and terminates', () => {
    const items = [item('a', { parentChatId: 'b' }), item('b', { parentChatId: 'a' })];
    const rows = nestForks(items);
    expect(ids(rows).sort()).toEqual(['a', 'b']);
    expect(rows).toHaveLength(2);
  });
});

describe('lineageAnchors', () => {
  it('anchors a chain at its topmost listed ancestor', () => {
    const items = [item('root'), item('mid', { parentChatId: 'root' }), item('leaf', { parentChatId: 'mid' })];
    const anchors = lineageAnchors(items);
    expect(['root', 'mid', 'leaf'].map((id) => anchors.get(id)!.id)).toEqual(['root', 'root', 'root']);
  });

  it('stops at the nearest pinned chat, itself included', () => {
    const items = [
      item('root'),
      item('pinned-mid', { parentChatId: 'root', pinned: true }),
      item('leaf', { parentChatId: 'pinned-mid' }),
    ];
    const anchors = lineageAnchors(items);
    expect(['root', 'pinned-mid', 'leaf'].map((id) => anchors.get(id)!.id)).toEqual([
      'root',
      'pinned-mid',
      'pinned-mid',
    ]);
  });

  it('anchors a fork whose parent is not listed at the fork itself', () => {
    expect(lineageAnchors([item('fork', { parentChatId: 'gone' })]).get('fork')!.id).toBe('fork');
  });

  it('terminates on a cycle', () => {
    const items = [item('a', { parentChatId: 'b' }), item('b', { parentChatId: 'a' })];
    const anchors = lineageAnchors(items);
    expect(anchors.get('a')!.id).toBe('b');
    expect(anchors.get('b')!.id).toBe('a');
  });
});

describe('forkCount', () => {
  it('counts listed, non-archived direct forks and excludes self', () => {
    const items = [
      item('parent'),
      item('fork1', { parentChatId: 'parent' }),
      item('fork2', { parentChatId: 'parent' }),
      item('archived-fork', { parentChatId: 'parent', status: 'archived' }),
      item('unrelated'),
    ];
    expect(forkCount(items, 'parent')).toBe(2);
  });

  it('returns 0 for a chat with no forks', () => {
    expect(forkCount([item('solo')], 'solo')).toBe(0);
  });

  it('does not count a self-referencing chat as its own fork', () => {
    const items = [item('self', { parentChatId: 'self' })];
    expect(forkCount(items, 'self')).toBe(0);
  });
});

describe('classifyParent', () => {
  it('returns none when the item has no parentChatId', () => {
    expect(classifyParent(undefined, new Set(), new Set())).toBe('none');
    expect(classifyParent(null, new Set(), new Set())).toBe('none');
  });

  it('returns different-group when the parent is listed elsewhere', () => {
    expect(classifyParent('p1', new Set(['p1']), new Set(['p1']))).toBe('different-group');
  });

  it('returns filtered-out when the parent is loaded but not listed in any group', () => {
    expect(classifyParent('p1', new Set(), new Set(['p1']))).toBe('filtered-out');
  });

  it('returns unresolved when the parent is not in the loaded set at all', () => {
    expect(classifyParent('p1', new Set(), new Set())).toBe('unresolved');
  });
});

describe('parentLineageText', () => {
  it('matches the Sidebar section for a parent listed in a different group', () => {
    expect(parentLineageText({ kind: 'different-group', title: 'My Chat' })).toBe(
      `Forked from "My Chat" — in a different group, so it can't nest here`,
    );
  });

  it('matches the Sidebar section for a filtered-out parent', () => {
    expect(parentLineageText({ kind: 'filtered-out', title: 'My Chat' })).toBe('Forked from "My Chat"');
  });

  it('matches the header wording for a directly-linked parent (same as filtered-out)', () => {
    expect(parentLineageText({ kind: 'linked', title: 'My Chat' })).toBe('Forked from "My Chat"');
  });

  it('matches the Sidebar section for an archived parent', () => {
    expect(parentLineageText({ kind: 'archived', title: 'My Chat' })).toBe('Forked from "My Chat" (archived)');
  });

  it('matches the Sidebar section for a deleted parent', () => {
    expect(parentLineageText({ kind: 'deleted' })).toBe('Forked from a deleted session');
  });
});

describe('parentLineageInteractive', () => {
  it('is interactive for different-group, filtered-out and linked', () => {
    expect(parentLineageInteractive({ kind: 'different-group', title: 'x' })).toBe(true);
    expect(parentLineageInteractive({ kind: 'filtered-out', title: 'x' })).toBe(true);
    expect(parentLineageInteractive({ kind: 'linked', title: 'x' })).toBe(true);
  });

  it('is not interactive for archived or deleted', () => {
    expect(parentLineageInteractive({ kind: 'archived', title: 'x' })).toBe(false);
    expect(parentLineageInteractive({ kind: 'deleted' })).toBe(false);
  });
});
