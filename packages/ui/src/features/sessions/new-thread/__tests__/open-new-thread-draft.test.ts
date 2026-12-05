/**
 * openNewThreadDraft — pure, dependency-injected sequence (spec §2.4 steps 1-5).
 *
 * Every dependency is a fake so the order-sensitive sequence (filter clear →
 * rememberReturn → reset → switch → re-read → initialize → prefill) is pinned
 * without touching zustand stores, assistant-ui, or the daemon. Mirrors the
 * behaviors SessionsNewButton.test.tsx already pins for the picker's `pick()`,
 * plus the new project-filter and prefill behaviors the second call site needs.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { openNewThreadDraft } from '../open-new-thread-draft';
import { isNewThreadSwitchPending, useNewThreadSwitchPending } from '../new-thread-switch-pending';

import { makeDeps } from './open-new-thread-draft-deps';

beforeEach(() => {
  useNewThreadSwitchPending.setState({ count: 0 });
});

describe('openNewThreadDraft — new-thread-switch-pending claim (todo #375)', () => {
  it('holds the claim through switchToNewThread + the activation poll, and releases it before initializeDraft runs', async () => {
    const pendingDuringSwitch: boolean[] = [];
    const pendingDuringInitialize: boolean[] = [];
    const deps = makeDeps({
      runtimeThreads: {
        getState: vi.fn(() => ({ newThreadId: '__LOCALID_1', mainThreadId: '__LOCALID_1' })),
        switchToNewThread: vi.fn(async () => {
          pendingDuringSwitch.push(isNewThreadSwitchPending());
        }),
      },
      initializeDraft: vi.fn(async () => {
        pendingDuringInitialize.push(isNewThreadSwitchPending());
        return {};
      }),
    });

    expect(isNewThreadSwitchPending()).toBe(false);
    await openNewThreadDraft({ projectId: 'proj-a' }, deps);

    expect(pendingDuringSwitch).toEqual([true]);
    expect(pendingDuringInitialize).toEqual([false]);
    expect(isNewThreadSwitchPending()).toBe(false);
  });

  it('releases the claim when the switched draft never settles (bounded failure still toasts)', async () => {
    vi.useFakeTimers();
    try {
      const deps = makeDeps({
        runtimeThreads: {
          getState: vi.fn(() => ({ newThreadId: null, mainThreadId: null })),
          switchToNewThread: vi.fn(async () => {}),
        },
      });

      const promise = openNewThreadDraft({ projectId: 'proj-a' }, deps);
      expect(isNewThreadSwitchPending()).toBe(true);
      await vi.advanceTimersByTimeAsync(1100);
      await promise;

      expect(isNewThreadSwitchPending()).toBe(false);
      expect(deps.mfToastError).toHaveBeenCalledWith('Couldn’t open a new session', {
        description: 'The new session never became active. Try again.',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('releases the claim even when switchToNewThread itself rejects', async () => {
    const deps = makeDeps({
      runtimeThreads: {
        getState: vi.fn(() => ({ newThreadId: '__LOCALID_1', mainThreadId: '__LOCALID_1' })),
        switchToNewThread: vi.fn(async () => {
          throw new Error('switch blew up');
        }),
      },
    });

    await expect(openNewThreadDraft({ projectId: 'proj-a' }, deps)).rejects.toThrow('switch blew up');
    expect(isNewThreadSwitchPending()).toBe(false);
  });
});

describe('openNewThreadDraft — project filter clearing', () => {
  it('clears the filter when the scope is set and does not contain the target project', async () => {
    const deps = makeDeps({
      filterProjectIds: new Set(['proj-old']),
      runtimeThreads: {
        getState: vi.fn(() => ({ newThreadId: 'id-1', mainThreadId: 'id-1' })),
        switchToNewThread: vi.fn(async () => {}),
      },
    });

    await openNewThreadDraft({ projectId: 'proj-new' }, deps);

    expect(deps.clearProjectFilter).toHaveBeenCalledTimes(1);
  });

  it('does not clear the filter when the scope is empty', async () => {
    const deps = makeDeps({ filterProjectIds: new Set() });
    await openNewThreadDraft({ projectId: 'proj-new' }, deps);
    expect(deps.clearProjectFilter).not.toHaveBeenCalled();
  });

  it('does not clear the filter when the scope already contains the target project', async () => {
    const deps = makeDeps({ filterProjectIds: new Set(['proj-new']) });
    await openNewThreadDraft({ projectId: 'proj-new' }, deps);
    expect(deps.clearProjectFilter).not.toHaveBeenCalled();
  });

  it('does not clear the filter when the target project is among several scoped projects', async () => {
    const deps = makeDeps({ filterProjectIds: new Set(['proj-other', 'proj-new']) });
    await openNewThreadDraft({ projectId: 'proj-new' }, deps);
    expect(deps.clearProjectFilter).not.toHaveBeenCalled();
  });

  it('clears the filter when the scope names several projects, none of them the target', async () => {
    const deps = makeDeps({ filterProjectIds: new Set(['proj-other', 'proj-another']) });
    await openNewThreadDraft({ projectId: 'proj-new' }, deps);
    expect(deps.clearProjectFilter).toHaveBeenCalledTimes(1);
  });
});

describe('openNewThreadDraft — rememberReturn timing', () => {
  it('keeps the existing return target when triggered from the draft itself (pre-switch mainThreadId === newThreadId)', async () => {
    const deps = makeDeps({
      runtimeThreads: {
        getState: vi.fn(() => ({ newThreadId: '__LOCALID_1', mainThreadId: '__LOCALID_1' })),
        switchToNewThread: vi.fn(async () => {}),
      },
    });

    await openNewThreadDraft({ projectId: 'proj-a' }, deps);

    expect(deps.setReturnTarget).not.toHaveBeenCalled();
  });

  it('snapshots mainThreadId as it was BEFORE the switch', async () => {
    let switched = false;
    const deps = makeDeps({
      runtimeThreads: {
        getState: vi.fn(() => ({
          newThreadId: switched ? '__LOCALID_1' : undefined,
          mainThreadId: switched ? '__LOCALID_1' : 'chat-existing',
        })),
        switchToNewThread: vi.fn(async () => {
          switched = true;
        }),
      },
    });

    await openNewThreadDraft({ projectId: 'proj-a' }, deps);

    expect(deps.setReturnTarget).toHaveBeenCalledWith('chat-existing');
  });
});

describe('openNewThreadDraft — reset + switch + re-read ordering', () => {
  it('resets the pre-switch slot id, then switches, then re-reads newThreadId', async () => {
    const calls: string[] = [];
    let switched = false;
    const deps = makeDeps({
      runtimeThreads: {
        getState: vi.fn(() => {
          calls.push('getState');
          // Pre-switch the slot holds an abandoned draft (id-1), settled
          // (mainThreadId already equals it) — the post-switch draft (id-2)
          // is what resetNewThreadDraft below cleared then re-created.
          return switched
            ? { newThreadId: '__LOCALID_2', mainThreadId: '__LOCALID_2' }
            : { newThreadId: '__LOCALID_1', mainThreadId: '__LOCALID_1' };
        }),
        switchToNewThread: vi.fn(async () => {
          calls.push('switchToNewThread');
          switched = true;
        }),
      },
      resetNewThreadDraft: vi.fn((id: string | null | undefined) => {
        calls.push(`reset:${id}`);
      }),
      initializeDraft: vi.fn(async (args: { localId: string }) => {
        calls.push(`initialize:${args.localId}`);
        return {};
      }),
    });

    await openNewThreadDraft({ projectId: 'proj-a' }, deps);

    // Two pre-switch reads: rememberReturn's mainThreadId snapshot, then the
    // slot id resetNewThreadDraft clears — both must land before the switch.
    expect(calls).toEqual([
      'getState',
      'getState',
      'reset:__LOCALID_1',
      'switchToNewThread',
      'getState',
      'initialize:__LOCALID_2',
      'getState',
    ]);
  });

  it('a fake returning undefined before the switch and a settled id after still initializes the post-switch id', async () => {
    let switched = false;
    const deps = makeDeps({
      runtimeThreads: {
        getState: vi.fn(() =>
          switched
            ? { newThreadId: '__LOCALID_9', mainThreadId: '__LOCALID_9' }
            : { newThreadId: undefined, mainThreadId: null },
        ),
        switchToNewThread: vi.fn(async () => {
          switched = true;
        }),
      },
    });

    await openNewThreadDraft({ projectId: 'proj-a' }, deps);

    expect(deps.initializeDraft).toHaveBeenCalledWith(expect.objectContaining({ localId: '__LOCALID_9' }));
  });
});
