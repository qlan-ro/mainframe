import { describe, it, expect } from 'vitest';
import { arrangeSessions } from '@qlan-ro/mainframe-client-core/sessions/view-model/group-sessions';
import { item } from './fork-lineage-fixtures';

describe('nestForks integrated through arrangeSessions (every sort mode)', () => {
  // Fixed reference clock, matching group-sessions.test.ts's convention — a
  // real Date.now() would make the cross-bucket cases' day-bucketing flaky.
  const NOW = new Date(2026, 5, 7, 12, 0, 0).getTime();
  const TODAY = new Date(2026, 5, 7, 9, 0, 0).getTime();
  const EARLIER = new Date(2026, 5, 1, 8, 0, 0).getTime();

  it('nests a fresh fork under a locally created parent in Recent', () => {
    const parent = { ...item('__LOCALID_x', { updatedAt: TODAY }), remoteId: 'P' };
    const fork = item('fork', { parentChatId: 'P', updatedAt: NOW });

    expect(arrangeSessions([fork, parent], 'recent', NOW)).toEqual([
      { label: 'Today', items: [parent, fork], depths: { fork: 1 } },
    ]);
  });

  it.each([
    { mode: 'recent', pinned: true, label: 'Pinned' },
    { mode: 'project', pinned: false, label: 'Alpha' },
  ] as const)('groups a fresh fork with its local parent in $label', ({ mode, pinned, label }) => {
    const parent = { ...item('__LOCALID_x', { pinned, updatedAt: EARLIER }), remoteId: 'P' };
    const fork = item('fork', { parentChatId: 'P', projectId: 'proj-b', updatedAt: NOW });

    expect(arrangeSessions([fork, parent], mode, NOW, [{ id: 'proj-a', name: 'Alpha' }])).toEqual([
      { label, items: [parent, fork], depths: { fork: 1 } },
    ]);
  });

  it("nests in mode 'recent', at the parent's own position", () => {
    const items = [
      item('parent', { updatedAt: TODAY }),
      item('unrelated', { updatedAt: NOW }),
      item('fork', { parentChatId: 'parent', updatedAt: NOW }),
    ];
    const groups = arrangeSessions(items, 'recent', NOW);
    const today = groups.find((g) => g.label === 'Today')!;
    // Sorted by recency first (unrelated, fork, parent) — nesting then moves
    // fork's block to sit right after parent, without moving parent itself.
    expect(today.items.map((i) => i.id)).toEqual(['unrelated', 'parent', 'fork']);
    expect(today.depths.fork).toBe(1);
  });

  it("nests in mode 'name', at the parent's own position", () => {
    const items = [item('parent', { title: 'Zulu' }), item('fork', { parentChatId: 'parent', title: 'Alpha' })];
    const groups = arrangeSessions(items, 'name', NOW);
    const az = groups.find((g) => g.label === 'A–Z')!;
    expect(az.items.map((i) => i.id)).toEqual(['parent', 'fork']);
    expect(az.depths.fork).toBe(1);
  });

  it("nests in mode 'status', at the parent's own position", () => {
    const items = [
      item('parent', { displayStatus: 'idle' }),
      item('fork', { parentChatId: 'parent', displayStatus: 'working' }),
    ];
    const groups = arrangeSessions(items, 'status', NOW);
    const byStatus = groups.find((g) => g.label === 'By status')!;
    expect(byStatus.items.map((i) => i.id)).toEqual(['parent', 'fork']);
  });

  it("nests in mode 'project', at the parent's own position", () => {
    const items = [
      item('parent', { projectId: 'proj-a' }),
      item('fork', { parentChatId: 'parent', projectId: 'proj-a' }),
    ];
    const groups = arrangeSessions(items, 'project', NOW, [{ id: 'proj-a', name: 'Alpha' }]);
    const alpha = groups.find((g) => g.label === 'Alpha')!;
    expect(alpha.items.map((i) => i.id)).toEqual(['parent', 'fork']);
  });

  it('applies nesting inside the Pinned group too', () => {
    const items = [
      item('parent', { pinned: true, updatedAt: EARLIER }),
      item('fork', { parentChatId: 'parent', pinned: true, updatedAt: NOW }),
    ];
    const groups = arrangeSessions(items, 'recent', NOW);
    const pinned = groups.find((g) => g.label === 'Pinned')!;
    // Sorted by recency first (fork, parent) — nesting keeps parent's own
    // sorted position and moves fork's block right after it.
    expect(pinned.items.map((i) => i.id)).toEqual(['parent', 'fork']);
    expect(pinned.depths.fork).toBe(1);
  });

  it("lifts an idle parent into its active fork's day bucket so the fork still nests (todo #395)", () => {
    const items = [
      item('parent', { updatedAt: EARLIER }),
      item('unrelated', { updatedAt: TODAY }),
      item('fork', { parentChatId: 'parent', updatedAt: NOW }),
    ];
    const groups = arrangeSessions(items, 'recent', NOW);
    expect(groups.map((g) => g.label)).toEqual(['Today']);
    // The lineage sorts by its freshest member (the fork, NOW), ahead of
    // 'unrelated' (TODAY), and the parent heads its own block.
    expect(groups[0]!.items.map((i) => i.id)).toEqual(['parent', 'fork', 'unrelated']);
    expect(groups[0]!.depths.fork).toBe(1);
  });

  it('keeps a whole fork-of-fork chain together across day buckets', () => {
    const items = [
      item('root', { updatedAt: EARLIER }),
      item('mid', { parentChatId: 'root', updatedAt: EARLIER }),
      item('leaf', { parentChatId: 'mid', updatedAt: NOW }),
    ];
    const groups = arrangeSessions(items, 'recent', NOW);
    expect(groups.map((g) => g.label)).toEqual(['Today']);
    expect(groups[0]!.items.map((i) => i.id)).toEqual(['root', 'mid', 'leaf']);
    expect(groups[0]!.depths).toEqual({ mid: 1, leaf: 2 });
  });

  it('nests an unpinned fork under its pinned parent inside Pinned', () => {
    const items = [item('parent', { pinned: true, updatedAt: EARLIER }), item('fork', { parentChatId: 'parent' })];
    const groups = arrangeSessions(items, 'recent', NOW);
    expect(groups.map((g) => g.label)).toEqual(['Pinned']);
    expect(groups[0]!.items.map((i) => i.id)).toEqual(['parent', 'fork']);
    expect(groups[0]!.depths.fork).toBe(1);
  });

  it('leaves a pinned fork of an unpinned parent in Pinned, unnested at depth 0', () => {
    const items = [item('parent', { updatedAt: EARLIER }), item('fork', { parentChatId: 'parent', pinned: true })];
    const groups = arrangeSessions(items, 'recent', NOW);
    const pinned = groups.find((g) => g.label === 'Pinned')!;
    expect(pinned.items.map((i) => i.id)).toEqual(['fork']);
    expect(pinned.depths.fork ?? 0).toBe(0);
    expect(groups.find((g) => g.label === 'Earlier')!.items.map((i) => i.id)).toEqual(['parent']);
  });

  it("nests a fork under its parent's project section in mode 'project'", () => {
    const items = [
      item('parent', { projectId: 'proj-a' }),
      item('fork', { parentChatId: 'parent', projectId: 'proj-b' }),
    ];
    const groups = arrangeSessions(items, 'project', NOW, [
      { id: 'proj-a', name: 'Alpha' },
      { id: 'proj-b', name: 'Beta' },
    ]);
    expect(groups.map((g) => g.label)).toEqual(['Alpha']);
    expect(groups[0]!.items.map((i) => i.id)).toEqual(['parent', 'fork']);
  });
});
