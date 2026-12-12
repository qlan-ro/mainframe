/**
 * tabs-model — the pure layer: persisted ids ↔ this boot's runtime ids (a
 * thread created this run keeps its `__LOCALID_*` id while its remoteId is
 * stamped onto the SAME entry), the three-slot reconcile, and keyboard order.
 */
import { describe, expect, it } from 'vitest';
import type { ThreadListEntry } from '@/features/sessions/view-model/chat-to-thread-custom';
import {
  canRestoreTabs,
  canonicalTabId,
  isDraftThread,
  nextBesideId,
  nextTabId,
  persistTabIds,
  reconcileTabs,
  restoreTabIds,
  tabHintIndex,
  type TabsState,
} from '../tabs-model';

type Items = ThreadListEntry[];
const entry = (id: string, over: Partial<ThreadListEntry> = {}): ThreadListEntry => ({
  id,
  status: 'regular',
  ...over,
});
const draft = (id: string): ThreadListEntry => ({ id, status: 'new' });
const session = (id: string) => entry(id, { custom: {} });
const L1 = '__LOCALID_1';
const L9 = '__LOCALID_9';

/** First send landed: the local entry is remoteId-stamped and the canonical entry exists. */
const HANDOFF = [session('chat-a'), entry(L9, { remoteId: 'chat-new' }), session('chat-new')];
/** First send, before the canonical entry lands. */
const PRE_HANDOFF = [session('chat-a'), entry(L9, { remoteId: 'chat-new' })];
const WITH_DRAFT = [entry('chat-a'), draft(L1)];
const WITH_ARCHIVED = [entry('chat-a'), entry('chat-b', { status: 'archived' })];
const A = [entry('chat-a')];
const AB = [entry('chat-a'), entry('chat-b')];

it.each<[string, string[], Items, string[]]>([
  ['drops archived entries', ['chat-a', 'chat-b'], WITH_ARCHIVED, ['chat-a']],
  ['drops deleted ids', ['chat-a', 'chat-deleted'], A, ['chat-a']],
  ['dedupes two persisted ids of one entry', [L1, 'chat-a'], [entry(L1, { remoteId: 'chat-a' })], [L1]],
  ['returns nothing for an empty list', ['chat-a'], [], []],
])('restoreTabIds %s', (_, ids, items, out) => {
  expect(restoreTabIds(ids, items)).toEqual(out);
});

it.each<[string, string[], Items, string[]]>([
  ['stores a sent local thread as its remoteId', [L1], [entry(L1, { remoteId: 'chat-a' })], ['chat-a']],
  ['drops an unsent local id with no entry', [L1], [], []],
  ['drops an unsent local id with no remoteId', [L1], [entry(L1)], []],
  ['stores a plain id with no entry as itself', ['chat-a'], [], ['chat-a']],
  [
    'keeps order and drops only the unsent draft',
    ['chat-a', L1, '__LOCALID_2'],
    [entry('chat-a'), entry('__LOCALID_2', { remoteId: 'chat-c' })],
    ['chat-a', 'chat-c'],
  ],
])('persistTabIds %s', (_, ids, items, out) => {
  expect(persistTabIds(ids, items)).toEqual(out);
});

it.each<[string, string, Items]>([
  ['an unsent draft', L1, [draft(L1)]],
  ['a self-mapped canonical id', 'chat-a', [entry('chat-a', { remoteId: 'chat-a', custom: {} })]],
  ['an id with no entry', 'chat-gone', []],
])('canonicalTabId returns %s unchanged', (_, id, items) => {
  expect(canonicalTabId(id, items)).toBe(id);
});

it.each<[string, Items, boolean, boolean, boolean]>([
  ['false while loading', [session('chat-a')], true, true, false],
  ['false before list() ever returned', [session('chat-a')], false, false, false],
  ['false for a settled empty list', [], false, true, false],
  ['false for a remoteId-stamped draft alone', [entry(L1, { remoteId: 'chat-a' })], false, true, false],
  ['true for only archived sessions', [entry('chat-a', { status: 'archived', custom: {} })], false, true, true],
])('canRestoreTabs is %s', (_, items, loading, loaded, out) => {
  expect(canRestoreTabs(items, loading, loaded)).toBe(out);
});

it.each<[string, string, Items, boolean]>([
  ['true for a local id with no entry yet', L1, [], true],
  ['true for a status-new entry with a non-local id', 'chat-a', [draft('chat-a')], true],
  ['false for a non-local id with no entry', 'chat-a', [], false],
  ['false for an archived session', 'chat-a', [entry('chat-a', { status: 'archived' })], false],
  ['false for a remoteId hit on a draft entry', 'chat-a', [{ id: L1, status: 'new', remoteId: 'chat-a' }], false],
])('isDraftThread is %s', (_, id, items, out) => {
  expect(isDraftThread(id, items)).toBe(out);
});

const st = (tabIds: string[], previewId: string | null = null, draftId: string | null = null): TabsState => ({
  tabIds,
  previewId,
  draftId,
});

describe('reconcileTabs', () => {
  it.each<[string, TabsState, Items, string | null, TabsState]>([
    [
      'collapses the orphan pin in its slot',
      st(['chat-a', L9, 'chat-new']),
      HANDOFF,
      'chat-new',
      st(['chat-a', 'chat-new']),
    ],
    ['collapses a pin before the seam appends', st(['chat-a', L9]), HANDOFF, 'chat-new', st(['chat-a', 'chat-new'])],
    ['collapses a pin while the active id is local', st(['chat-a', L9]), HANDOFF, L9, st(['chat-a', 'chat-new'])],
    ['keeps the pre-handoff pin as itself', st(['chat-a', L9]), PRE_HANDOFF, L9, st(['chat-a', L9])],
    ['keeps the active unsent draft pin', st(['chat-a', L1]), WITH_DRAFT, L1, st(['chat-a', L1])],
    ['drops an inactive unsent draft pin', st(['chat-a', L1]), WITH_DRAFT, 'chat-a', st(['chat-a'])],
    ['drops an archived pin', st(['chat-a', 'chat-b']), WITH_ARCHIVED, 'chat-a', st(['chat-a'])],
    ['drops a vanished pin', st(['chat-a', 'chat-gone']), A, 'chat-a', st(['chat-a'])],
    ['leaves live pins alone', st(['chat-a', 'chat-b']), AB, 'chat-a', st(['chat-a', 'chat-b'])],
    ['leaves an empty preview empty', st([]), A, 'chat-a', st([])],
    ['keeps a live preview', st([], 'chat-b'), AB, 'chat-a', st([], 'chat-b')],
    ['collapses the preview onto its session', st([], L9), HANDOFF, 'chat-new', st([], 'chat-new')],
    ['keeps the pre-handoff preview as itself', st([], L9), PRE_HANDOFF, L9, st([], L9)],
    ['empties a vanished preview', st([], 'chat-gone'), A, 'chat-a', st([])],
    ['empties an archived preview', st([], 'chat-b'), WITH_ARCHIVED, 'chat-a', st([])],
    ['keeps the active unsent draft preview', st([], L1), WITH_DRAFT, L1, st([], L1)],
    ['empties an inactive unsent draft preview', st([], L1), WITH_DRAFT, 'chat-a', st([])],
    ['keeps a preview valid via the canonical active id', st([], 'chat-new'), HANDOFF, L9, st([], 'chat-new')],
    ['empties the preview on an empty list', st([], 'chat-a'), [], null, st([])],
    [
      'keeps a brand-new draft with no entry',
      st(['chat-a'], null, L1),
      [session('chat-a')],
      'chat-a',
      st(['chat-a'], null, L1),
    ],
    ['demotes a sent draft into the preview', st([], 'chat-a', L9), HANDOFF, 'chat-new', st([], 'chat-new')],
    ['drops a sent draft already pinned', st(['chat-new'], null, L9), HANDOFF, 'chat-new', st(['chat-new'])],
    ['dissolves a preview onto its pin', st(['chat-new'], L9), HANDOFF, 'chat-new', st(['chat-new'])],
    [
      'prunes pins and preview together',
      st(['chat-a', 'chat-gone'], 'chat-x'),
      [session('chat-a')],
      'chat-a',
      st(['chat-a']),
    ],
    ['leaves an empty strip empty', st([]), [], null, st([])],
  ])('%s', (_, state, items, active, out) => {
    expect(reconcileTabs(state, items, active)).toEqual(out);
  });
});

describe('keyboard order', () => {
  it('nextTabId returns the same id with one tab open', () => {
    expect(nextTabId(['a'], 'a', 1)).toBe('a');
    expect(nextTabId(['a'], 'a', -1)).toBe('a');
  });

  it('nextBesideId skips an opened tab, wraps, and skips a draft', () => {
    expect(nextBesideId(['a', 'b', 'c'], 'b', (id) => id === 'c')).toBe('a');
    expect(nextBesideId(['a', '__LOCALID_x', 'c'], 'a')).toBe('c');
  });

  it('tabHintIndex numbers the first nine open tabs only', () => {
    const displayed = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 't10'];
    expect(tabHintIndex(displayed, 't9')).toBe(9);
    expect(tabHintIndex(displayed, 't10')).toBeNull();
    expect(tabHintIndex(displayed, 'zzz')).toBeNull();
  });
});
