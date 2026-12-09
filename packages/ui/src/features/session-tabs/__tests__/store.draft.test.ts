/**
 * session-tabs store — the DRAFT slot, the third one: a temporary tab that
 * activating another session does NOT replace, so an unsent draft survives a
 * peek at history. (The pinned set and the preview slot live in store.test.ts,
 * which is at its size limit.)
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useSessionTabsStore } from '../store';

const pinned = () => useSessionTabsStore.getState().tabIds;
const preview = () => useSessionTabsStore.getState().previewId;
const draft = () => useSessionTabsStore.getState().draftId;

beforeEach(() => {
  useSessionTabsStore.setState({ tabIds: [], previewId: null, draftId: null, hydrated: false });
});

describe('ensureTab', () => {
  it('is idempotent for the draft that is already open', () => {
    useSessionTabsStore.setState({ draftId: '__LOCALID_1' });
    const before = useSessionTabsStore.getState();

    useSessionTabsStore.getState().ensureTab('__LOCALID_1', 'draft');

    expect(useSessionTabsStore.getState()).toBe(before);
  });
});

describe('pinTab', () => {
  it('promotes the draft into the pinned set and empties the slot', () => {
    // "Keep open" on a draft survives its first send: nothing demotes a pin.
    useSessionTabsStore.setState({ tabIds: ['a'], draftId: '__LOCALID_1' });

    useSessionTabsStore.getState().pinTab('__LOCALID_1');

    expect(pinned()).toEqual(['a', '__LOCALID_1']);
    expect(draft()).toBeNull();
  });
});

describe('closeTab', () => {
  it('clears only the draft slot when the draft is closed', () => {
    useSessionTabsStore.setState({ tabIds: ['a'], previewId: 'p', draftId: '__LOCALID_1' });

    useSessionTabsStore.getState().closeTab('__LOCALID_1');

    expect(draft()).toBeNull();
    expect(preview()).toBe('p');
    expect(pinned()).toEqual(['a']);
  });
});

describe('reconcile', () => {
  it('writes new state when only the draft slot changed', () => {
    useSessionTabsStore.setState({ tabIds: ['a'], previewId: 'p', draftId: '__LOCALID_1' });

    useSessionTabsStore.getState().reconcile((s) => ({ ...s, draftId: null }));

    expect(draft()).toBeNull();
    expect(pinned()).toEqual(['a']);
    expect(preview()).toBe('p');
  });
});
