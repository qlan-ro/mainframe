/**
 * useSessionTabsSync — restore and persistence. Hydration waits for a list that
 * actually loaded, has settled and carries a real session; until then the
 * persisted payload must survive untouched (#312). Storage is versioned: v1
 * carries `ids` only, v2+ adds the preview, and the hook writes v4.
 */
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useSessionListLoadState } from '@/features/sessions/runtime/list-load-state';
import { useSessionTabsStore } from '../store';
import { aui, persist, readPersisted, resetTabs, settledList, type Item } from './harness';

vi.mock('@assistant-ui/react', async (orig) => (await import('./aui-mock')).mockAui(await orig()));

import { useSessionTabsSync } from '../use-session-tabs-sync';

const SESSION_A = { id: 'chat-a', status: 'regular', custom: {} };
const SESSION_B = { id: 'chat-b', status: 'regular', custom: {} };
const SESSION_C = { id: 'chat-c', status: 'regular', custom: {} };
/** Session b, created THIS run: it answers to a local id but has a remote one. */
const LOCAL_B = { id: '__LOCALID_5', status: 'regular', remoteId: 'chat-b', custom: {} };
const DRAFT = { id: '__LOCALID_1', status: 'new' };
const V1 = { v: 1, ids: ['chat-a', 'chat-b'] };

const state = () => useSessionTabsStore.getState();
const render = () => renderHook(() => useSessionTabsSync());

/** The boot: the runtime's draft is active while list() is in flight. */
function bootWith(payload: unknown, loading = true): void {
  persist(payload);
  aui.isLoading = loading;
  aui.items = [DRAFT];
  aui.mainThreadId = DRAFT.id;
}

beforeEach(resetTabs);

it('waits for a settled list with real sessions, then restores in persisted order', () => {
  bootWith(V1);
  const { rerender } = render();

  expect(state().hydrated).toBe(false);
  expect(readPersisted()).toEqual(V1);

  settledList([SESSION_B, { id: '__LOCALID_9', status: 'regular', remoteId: 'chat-a', custom: {} }]);
  aui.mainThreadId = 'chat-b';
  rerender();

  expect(state().hydrated).toBe(true);
  expect(state().tabIds.slice(0, 2)).toEqual(['__LOCALID_9', 'chat-b']);
});

it('does not clobber the payload with a settled draft-only list, and restores once sessions arrive', () => {
  bootWith(V1, false);
  useSessionListLoadState.setState({ loaded: true });
  const { rerender } = render();

  expect(state().hydrated).toBe(false);
  expect(readPersisted()).toEqual(V1);

  aui.items = [SESSION_A, SESSION_B];
  aui.mainThreadId = 'chat-a';
  rerender();

  expect(state()).toMatchObject({ hydrated: true, tabIds: ['chat-a', 'chat-b'] });
});

it('keeps the payload through a failed load, a first send, and a deep-link fetch', () => {
  bootWith(V1, false); // list() rejected: settled, but nothing was ever listed
  const { rerender } = render();

  // adapter.initialize() stamps the draft; the list itself is still the failed one.
  const sent = { id: '__LOCALID_1', status: 'regular', remoteId: 'chat-new' };
  aui.items = [sent];
  rerender();
  expect(state().hydrated).toBe(false);
  expect(readPersisted()).toEqual(V1);

  // A deep-link switchToThread injects ONE custom-carrying entry via adapter.fetch().
  aui.items = [sent, SESSION_A];
  aui.mainThreadId = 'chat-a';
  rerender();
  expect(state().hydrated).toBe(false);
  expect(readPersisted()).toEqual(V1);

  // The chat.created reload succeeds; the unprotected sent draft left no tab.
  settledList([sent, SESSION_A, SESSION_B]);
  rerender();
  expect(state()).toMatchObject({ hydrated: true, tabIds: ['chat-a', 'chat-b'] });
});

it('boots clean on a session-less install: the draft is protected and nothing persists', () => {
  settledList([DRAFT]);
  aui.mainThreadId = DRAFT.id;

  render();

  expect(state()).toMatchObject({ draftId: DRAFT.id, tabIds: [], hydrated: false });
  expect(readPersisted()).toBeNull();
});

it('collapses an already-open ghost without waiting for hydration', () => {
  aui.items = [
    { id: '__LOCALID_9', status: 'regular', remoteId: 'chat-new' },
    { id: 'chat-new', status: 'regular', custom: {} },
  ];
  aui.mainThreadId = '__LOCALID_9';
  useSessionTabsStore.setState({ tabIds: ['__LOCALID_9'] });

  render();

  expect(state()).toMatchObject({ tabIds: ['chat-new'], hydrated: false });
});

const v2 = (ids: string[], preview: string | null) => ({ v: 2, ids, preview });
const AB = [SESSION_A, SESSION_B];
const PIN_A = ['chat-a'];
it.each<[string, unknown, Item[], string, string | null, string[], string | null, string | null]>([
  // name, payload, list, active, live preview → pins, preview, stored preview (stored ids = pins)
  ['restores v1 as all pinned', V1, AB, 'chat-a', null, ['chat-a', 'chat-b'], null, null],
  ['restores the preview into its slot', v2(PIN_A, 'chat-b'), AB, 'chat-a', null, PIN_A, 'chat-b', 'chat-b'],
  [
    'maps the preview onto this boot id',
    v2(PIN_A, 'chat-b'),
    [SESSION_A, LOCAL_B],
    'chat-a',
    null,
    PIN_A,
    LOCAL_B.id,
    'chat-b',
  ],
  ['empties the slot for a deleted preview', v2(PIN_A, 'chat-gone'), [SESSION_A], 'chat-a', null, PIN_A, null, null],
  ['writes the activated peek as the preview', v2(PIN_A, null), AB, 'chat-b', null, PIN_A, 'chat-b', 'chat-b'],
  [
    'stores a local preview as its remoteId',
    v2(PIN_A, null),
    [SESSION_A, LOCAL_B],
    'chat-a',
    LOCAL_B.id,
    PIN_A,
    LOCAL_B.id,
    'chat-b',
  ],
  ['never stores the unsent draft', v2(PIN_A, 'chat-b'), [...AB, DRAFT], DRAFT.id, null, PIN_A, 'chat-b', 'chat-b'],
])('%s', (_, payload, items, active, livePreview, tabIds, previewId, storedPreview) => {
  persist(payload);
  settledList(items);
  aui.mainThreadId = active;
  useSessionTabsStore.setState({ previewId: livePreview });

  render();

  expect(state()).toMatchObject({ tabIds, previewId });
  expect(readPersisted()).toEqual({ v: 4, ids: tabIds, preview: storedPreview });
});

it('clears the stored preview once the user closes it', () => {
  persist(v2(PIN_A, 'chat-b'));
  settledList(AB);
  aui.mainThreadId = 'chat-a';
  const { rerender } = render();

  state().closeTab('chat-b');
  rerender();

  expect(readPersisted()).toEqual({ v: 4, ids: ['chat-a'], preview: null });
});

it('keeps a deep-link peek opened this boot over the persisted preview', () => {
  bootWith(v2(PIN_A, 'chat-b'));
  aui.mainThreadId = 'chat-c';
  const { rerender } = render();

  settledList([SESSION_A, SESSION_B, SESSION_C]);
  rerender();

  expect(state()).toMatchObject({ hydrated: true, tabIds: ['chat-a'], previewId: 'chat-c' });
  expect(readPersisted()).toEqual({ v: 4, ids: ['chat-a'], preview: 'chat-c' });
});

it('does not let the boot draft eat the persisted preview', () => {
  bootWith({ v: 3, ids: ['chat-a'], preview: 'chat-b' });
  const { rerender } = render();

  settledList([SESSION_A, SESSION_B, DRAFT]);
  rerender();

  expect(state()).toMatchObject({ tabIds: ['chat-a'], previewId: 'chat-b' });
});
