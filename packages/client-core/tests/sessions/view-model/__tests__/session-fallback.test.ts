/**
 * pickArchiveFallback — pure selection of the session to land on after an archive.
 */
import { describe, it, expect } from 'vitest';
import type { SessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { pickArchiveFallback, pickNextNew } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-fallback';

function item(
  id: string,
  updatedAt: number,
  projectId: string,
  status: 'regular' | 'archived' = 'regular',
): SessionItem {
  return {
    id,
    remoteId: id,
    status,
    custom: {
      projectId,
      adapterId: 'claude',
      tags: [],
      pinned: false,
      status: 'active',
      displayStatus: 'idle',
      hasPending: false,
      detectedPrs: [],
      worktreeMissing: false,
      updatedAt,
    },
  } as unknown as SessionItem;
}

describe('pickArchiveFallback', () => {
  it('picks the most-recently-updated non-archived session', () => {
    const items = [item('a', 3000, 'p1', 'archived'), item('b', 1000, 'p1'), item('c', 2000, 'p1')];
    expect(pickArchiveFallback(items, new Set(), null)).toBe('c');
  });

  it('prefers the last-used session when it is still live', () => {
    const items = [item('b', 1000, 'p1'), item('c', 2000, 'p1')];
    // preferred matches remoteId 'b' even though 'c' is newer.
    expect(pickArchiveFallback(items, new Set(), 'b')).toBe('b');
  });

  it('stays within the active project scope, widening only when it has none left', () => {
    const items = [item('a', 4000, 'p1', 'archived'), item('b', 1000, 'p1'), item('other', 9000, 'p2')];
    expect(pickArchiveFallback(items, new Set(['p1']), null)).toBe('b');
    // p3 has no sessions → widen to the newest overall non-archived.
    expect(pickArchiveFallback(items, new Set(['p3']), null)).toBe('other');
  });

  it('stays within a two-project scope, widening only when both have none left', () => {
    const items = [item('a', 4000, 'p1', 'archived'), item('b', 1000, 'p2'), item('other', 9000, 'p3')];
    expect(pickArchiveFallback(items, new Set(['p1', 'p2']), null)).toBe('b');
    // Neither p4 nor p5 has sessions → widen to the newest overall non-archived.
    expect(pickArchiveFallback(items, new Set(['p4', 'p5']), null)).toBe('other');
  });

  it('prefers a visible No project chat over a newer chat outside the selected projects', () => {
    const noProject = item('unassigned', 1000, 'mainframe-no-project');
    noProject.custom.noProject = true;
    const items = [item('archived', 4000, 'orchard', 'archived'), noProject, item('other', 9000, 'other')];

    expect(pickArchiveFallback(items, new Set(['orchard']), null)).toBe('unassigned');
  });

  it('returns null when nothing non-archived remains', () => {
    const items = [item('a', 4000, 'p1', 'archived')];
    expect(pickArchiveFallback(items, new Set(), null)).toBeNull();
  });
});

describe('pickNextNew', () => {
  const waiting = item('waiting', 1000, 'p1');
  waiting.custom.hasPending = true;
  const working = item('working', 9000, 'p1');
  working.custom.displayStatus = 'working';
  const all = [
    item('read', 8000, 'p1'),
    working,
    item('finished', 7000, 'p1'),
    item('finished-before', 6000, 'p1'),
    item('failed', 2000, 'p1'),
    waiting,
  ];
  const news = {
    failed: ({ id }: SessionItem) => id === 'failed',
    unread: ({ id }: SessionItem) => id !== 'read',
  };
  const without = (...ids: string[]) => all.filter(({ id }) => !ids.includes(id));

  it.each([
    ['one that waits', [], 'waiting'],
    ['then one that failed', ['waiting'], 'failed'],
    ['then the last one that finished', ['waiting', 'failed'], 'finished'],
    ['none that is only working or read', ['waiting', 'failed', 'finished', 'finished-before'], null],
  ])('picks %s', (_what, gone, next) => {
    expect(pickNextNew(without(...gone), news)).toBe(next);
  });
});
