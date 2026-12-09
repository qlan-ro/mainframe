/**
 * The pure helpers the session-tab keyboard shortcuts sit on: the strip's
 * DISPLAYED order (the same order `SessionTabs.tsx` renders), index/next/prev
 * navigation over it (AC 10, AC 11), and the search for the next tab to open in
 * the workspace, which shares `canOpenBeside` with the tab strip's ⌘-click and
 * the context menu (AC 12).
 */
import { describe, expect, it } from 'vitest';
import { nextBesideId, nextTabId, tabHintIndex } from '../tabs-model';

describe('nextTabId — AC 11', () => {
  it('returns the same id with only one tab open', () => {
    expect(nextTabId(['a'], 'a', 1)).toBe('a');
    expect(nextTabId(['a'], 'a', -1)).toBe('a');
  });
});

describe('nextBesideId — AC 12, shares canOpenBeside', () => {
  it('skips one that is in the workspace already, and wraps past the end', () => {
    expect(nextBesideId(['a', 'b', 'c'], 'b', (id) => id === 'c')).toBe('a');
  });

  it('skips a draft', () => {
    expect(nextBesideId(['a', '__LOCALID_x', 'c'], 'a')).toBe('c');
  });
});

describe('tabHintIndex', () => {
  it('returns null for a session that is not an open tab', () => {
    expect(tabHintIndex(['a', 'b'], 'zzz')).toBeNull();
  });

  it('returns null past the ninth tab, which no chord reaches', () => {
    const displayed = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 't10'];

    expect(tabHintIndex(displayed, 't9')).toBe(9);
    expect(tabHintIndex(displayed, 't10')).toBeNull();
  });
});
