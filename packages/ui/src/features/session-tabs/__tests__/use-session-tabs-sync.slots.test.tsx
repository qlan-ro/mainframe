/**
 * useSessionTabsSync — which slot an activation lands in. A peek fills the
 * preview; the user's unsent draft fills the protected draft slot until its
 * first send demotes it; the runtime's boot draft (active before list() ever
 * returned) only peeks, so auto-select replaces it.
 */
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useSessionTabsStore } from '../store';
import { aui, persist, readPersisted, resetTabs, settledList } from './harness';

vi.mock('@assistant-ui/react', async (orig) => (await import('./aui-mock')).mockAui(await orig()));

import { useSessionTabsSync } from '../use-session-tabs-sync';

const SESSION_A = { id: 'chat-a', status: 'regular', custom: {} };
const SESSION_B = { id: 'chat-b', status: 'regular', custom: {} };
const SESSION_C = { id: 'chat-c', status: 'regular', custom: {} };
const DRAFT = { id: '__LOCALID_1', status: 'new' };
/** First send + chat.created reload: the draft is remoteId-stamped and its session lands. */
const SENT = [
  { id: '__LOCALID_1', status: 'regular', remoteId: 'chat-new' },
  { id: 'chat-new', status: 'regular', custom: {} },
];

const state = () => useSessionTabsStore.getState();

/** Mounts the hook on a settled list with `active` on screen; returns a re-activator. */
function mount(items: typeof aui.items, active: string) {
  settledList(items);
  aui.mainThreadId = active;
  const { rerender } = renderHook(() => useSessionTabsSync());
  return (next: string, list = aui.items) => {
    aui.items = list;
    aui.mainThreadId = next;
    rerender();
  };
}

beforeEach(resetTabs);

it('opens an activated session as the preview, and the next one replaces it', () => {
  const activate = mount([SESSION_A, SESSION_B, SESSION_C], 'chat-b');
  expect(state()).toMatchObject({ tabIds: [], previewId: 'chat-b' });

  activate('chat-c');

  expect(state()).toMatchObject({ tabIds: [], previewId: 'chat-c' });
});

it('leaves the preview alone when a pinned session is re-activated', () => {
  persist({ v: 2, ids: ['chat-a'], preview: null });
  const activate = mount([SESSION_A, SESSION_B], 'chat-b');

  activate('chat-a');

  expect(state()).toMatchObject({ tabIds: ['chat-a'], previewId: 'chat-b' });
});

it('previews a session re-opened by the local id it kept after its first send', () => {
  const activate = mount(
    [SESSION_A, { id: '__LOCALID_5', status: 'regular', remoteId: 'chat-b', custom: {} }],
    'chat-a',
  );

  activate('__LOCALID_5');

  expect(state()).toMatchObject({ tabIds: [], previewId: '__LOCALID_5' });
});

it('keeps an unsent draft in its own slot beside the peek, and through the next peek', () => {
  const activate = mount([SESSION_A, SESSION_B], 'chat-b');

  activate(DRAFT.id, [SESSION_A, SESSION_B, DRAFT]);
  expect(state()).toMatchObject({ tabIds: [], previewId: 'chat-b', draftId: DRAFT.id });

  activate('chat-a');
  expect(state()).toMatchObject({ tabIds: [], previewId: 'chat-a', draftId: DRAFT.id });
});

it('demotes the sent draft to the preview, which the next session then replaces', () => {
  const activate = mount([SESSION_A, SESSION_B, DRAFT], DRAFT.id);

  activate('chat-new', [SESSION_A, SESSION_B, ...SENT]);
  expect(state()).toMatchObject({ tabIds: [], previewId: 'chat-new', draftId: null });

  activate('chat-a');
  expect(state()).toMatchObject({ tabIds: [], previewId: 'chat-a', draftId: null });
});

it('leaves a draft the user kept open pinned once sent, with the slots free', () => {
  const activate = mount([SESSION_A, DRAFT], DRAFT.id);
  state().pinTab(DRAFT.id);

  activate('chat-new', [SESSION_A, ...SENT]);

  expect(state()).toMatchObject({ tabIds: ['chat-new'], previewId: null, draftId: null });
});

it('leaves no tab for the boot draft once the list settles and a session is auto-selected', () => {
  aui.items = [DRAFT];
  aui.mainThreadId = DRAFT.id;
  const { rerender } = renderHook(() => useSessionTabsSync());
  expect(state().draftId).toBeNull();

  settledList([SESSION_A, SESSION_B]);
  aui.mainThreadId = 'chat-a';
  rerender();

  expect(state()).toMatchObject({ tabIds: [], previewId: 'chat-a', draftId: null });
});

it('collapses each first send onto ONE canonical tab before and after the router hands over', () => {
  useSessionTabsStore.setState({ tabIds: ['chat-a'] });
  const draft9 = { id: '__LOCALID_9', status: 'new' };
  const sent9 = [
    { id: '__LOCALID_9', status: 'regular', remoteId: 'chat-new' },
    { id: 'chat-new', status: 'regular', custom: {} },
  ];
  const activate = mount([SESSION_A, draft9], draft9.id);
  expect(state().draftId).toBe(draft9.id);

  // The reload lands before the router's handover: the draft demotes onto the canonical id, once.
  activate(draft9.id, [SESSION_A, ...sent9]);
  expect(state()).toMatchObject({ tabIds: ['chat-a'], previewId: 'chat-new', draftId: null });
  activate('chat-new');
  expect(state()).toMatchObject({ tabIds: ['chat-a'], previewId: 'chat-new' });

  // Kept open; a second session runs the same dance: N sessions leave N tabs, not 2N.
  state().pinTab('chat-new');
  activate('__LOCALID_10', [...aui.items, { id: '__LOCALID_10', status: 'new' }]);
  expect(state()).toMatchObject({ tabIds: ['chat-a', 'chat-new'], draftId: '__LOCALID_10' });

  activate('chat-two', [
    SESSION_A,
    ...sent9,
    { id: '__LOCALID_10', status: 'regular', remoteId: 'chat-two' },
    { id: 'chat-two', status: 'regular', custom: {} },
  ]);
  expect(state()).toMatchObject({ tabIds: ['chat-a', 'chat-new'], previewId: 'chat-two', draftId: null });
  expect(readPersisted()).toEqual({ v: 4, ids: ['chat-a', 'chat-new'], preview: 'chat-two' });
});
