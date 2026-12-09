/**
 * session-tabs store — an ordered PINNED list, ONE preview slot and ONE draft
 * slot. Already-open wins over the requested slot, side chats never enter the
 * strip, restore keeps what the boot opened, and reconcile keeps state identity
 * so a streaming chat does not re-render the strip.
 */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { useSessionTabsStore } from '../store';
import type { TabsState } from '../tabs-model';
import { __resetSideChatRegistryForTests, registerSideChat } from '@/features/side-chat/side-chat-ids';

type Store = ReturnType<typeof useSessionTabsStore.getState>;
const L1 = '__LOCALID_1';
const SIDE = 'chat-side-1';
const tabs = (): TabsState => {
  const { tabIds, previewId, draftId } = useSessionTabsStore.getState();
  return { tabIds, previewId, draftId };
};
const st = (tabIds: string[], previewId: string | null = null, draftId: string | null = null): TabsState => ({
  tabIds,
  previewId,
  draftId,
});

beforeEach(() => {
  useSessionTabsStore.setState({ tabIds: [], previewId: null, draftId: null, hydrated: false });
  registerSideChat(SIDE, 'chat-parent');
});

afterEach(() => {
  __resetSideChatRegistryForTests();
});

it.each<[string, TabsState, (s: Store) => void, TabsState]>([
  [
    'ensureTab pinned appends and keeps the preview',
    st(['a'], 'p'),
    (s) => s.ensureTab('b', 'pinned'),
    st(['a', 'b'], 'p'),
  ],
  ['ensureTab never opens a side chat as preview', st([]), (s) => s.ensureTab(SIDE), st([])],
  ['ensureTab never opens a side chat as pinned', st([]), (s) => s.ensureTab(SIDE, 'pinned'), st([])],
  ['ensureTab keeps the previewed session as is', st(['a'], 'p'), (s) => s.ensureTab('p'), st(['a'], 'p')],
  ['ensureTab does not promote a preview asked for pinned', st([], L1), (s) => s.ensureTab(L1, 'pinned'), st([], L1)],
  ['pinTab ignores an id that is not open', st(['a'], 'p'), (s) => s.pinTab('zzz'), st(['a'], 'p')],
  ['pinTab refuses a previewed side chat', st(['a'], SIDE), (s) => s.pinTab(SIDE), st(['a'], SIDE)],
  ['pinTab promotes the preview, last', st(['a'], 'p'), (s) => s.pinTab('p'), st(['a', 'p'])],
  ['pinTab promotes the draft and empties its slot', st(['a'], null, L1), (s) => s.pinTab(L1), st(['a', L1])],
  ['closeTab keeps the other pins in order', st(['a', 'b', 'c'], 'p'), (s) => s.closeTab('b'), st(['a', 'c'], 'p')],
  ['closeTab ignores an id that is not open', st(['a'], 'p'), (s) => s.closeTab('zzz'), st(['a'], 'p')],
  ['closeTab on the draft clears only its slot', st(['a'], 'p', L1), (s) => s.closeTab(L1), st(['a'], 'p')],
  [
    'hydrate puts restored pins before boot pins',
    st(['boot']),
    (s) => s.hydrate(['a', 'b'], null),
    st(['a', 'b', 'boot']),
  ],
  ['hydrate dedupes a boot pin that was restored', st(['b']), (s) => s.hydrate(['a', 'b'], null), st(['a', 'b'])],
  ['hydrate drops a restored preview that is pinned', st([]), (s) => s.hydrate(['a', 'b'], 'b'), st(['a', 'b'])],
  ['hydrate keeps the live preview over the restored one', st([], 'live'), (s) => s.hydrate([], 'old'), st([], 'live')],
  [
    'reconcile applies the resolver',
    st(['a', 'gone', 'b'], 'stale'),
    (s) => s.reconcile((t) => ({ ...t, tabIds: t.tabIds.filter((id) => id !== 'gone'), previewId: 'fresh' })),
    st(['a', 'b'], 'fresh'),
  ],
  [
    'reconcile writes a preview-only change',
    st(['a'], 'p'),
    (s) => s.reconcile((t) => ({ ...t, previewId: null })),
    st(['a']),
  ],
  [
    'reconcile writes a draft-only change',
    st(['a'], 'p', L1),
    (s) => s.reconcile((t) => ({ ...t, draftId: null })),
    st(['a'], 'p'),
  ],
  [
    'reconcile reads the current state, not a snapshot',
    st(['a']),
    (s) => {
      s.ensureTab('b');
      useSessionTabsStore.getState().reconcile((t) => t);
    },
    st(['a'], 'b'),
  ],
])('%s', (_, start, act, out) => {
  useSessionTabsStore.setState(start);

  act(useSessionTabsStore.getState());

  expect(tabs()).toEqual(out);
});

it.each<[string, TabsState, (s: Store) => void]>([
  ['pinTab on a pinned session', st(['a'], 'p'), (s) => s.pinTab('a')],
  ['ensureTab on the open draft', st([], null, L1), (s) => s.ensureTab(L1, 'draft')],
  [
    'reconcile returning equal content',
    st(['a', 'b'], 'p'),
    (s) => s.reconcile((t) => ({ ...t, tabIds: [...t.tabIds] })),
  ],
])('keeps the same state object for %s', (_, start, act) => {
  useSessionTabsStore.setState(start);
  const before = useSessionTabsStore.getState();

  act(before);

  expect(useSessionTabsStore.getState()).toBe(before);
});

it('marks the store hydrated even with nothing to restore', () => {
  useSessionTabsStore.getState().hydrate([], null);

  expect(useSessionTabsStore.getState().hydrated).toBe(true);
  expect(tabs()).toEqual(st([]));
});
