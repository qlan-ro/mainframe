import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AssistantClient } from '@assistant-ui/react';
import { openNewThreadDraft } from '../open-new-thread-draft';
import { useNewThreadSwitchPending } from '../new-thread-switch-pending';

import { makeDeps } from './open-new-thread-draft-deps';

beforeEach(() => {
  useNewThreadSwitchPending.setState({ count: 0 });
});

describe('openNewThreadDraft — the switched draft is not yet observable', () => {
  it('regression: newThreadId reads null right after the switch, then settles a tick later — still initializes and prefills', async () => {
    vi.useFakeTimers();
    try {
      let ticks = 0;
      const deps = makeDeps({
        runtimeThreads: {
          getState: vi.fn(() => {
            ticks += 1;
            // First read (pre-switch) and the first post-switch read are still
            // empty; the settled draft appears from the second post-switch read on.
            return ticks <= 2
              ? { newThreadId: null, mainThreadId: null }
              : { newThreadId: '__LOCALID_x', mainThreadId: '__LOCALID_x' };
          }),
          switchToNewThread: vi.fn(async () => {}),
        },
      });

      const promise = openNewThreadDraft({ projectId: 'proj-a', prefill: 'hello' }, deps);
      await vi.advanceTimersByTimeAsync(32);
      await promise;

      expect(deps.initializeDraft).toHaveBeenCalledWith({
        localId: '__LOCALID_x',
        projectId: 'proj-a',
        adapterId: undefined,
      });
      expect(deps.setText).toHaveBeenCalledWith('hello');
      expect(deps.mfToastError).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('bounded wait: the id never settles — shows an error toast and never initializes or sets text', async () => {
    vi.useFakeTimers();
    try {
      const deps = makeDeps({
        runtimeThreads: {
          getState: vi.fn(() => ({ newThreadId: null, mainThreadId: null })),
          switchToNewThread: vi.fn(async () => {}),
        },
      });

      const promise = openNewThreadDraft({ projectId: 'proj-a', prefill: 'hello' }, deps);
      await vi.advanceTimersByTimeAsync(1100);
      await promise;

      expect(deps.initializeDraft).not.toHaveBeenCalled();
      expect(deps.setText).not.toHaveBeenCalled();
      expect(deps.mfToastError).toHaveBeenCalledWith('Couldn’t open a new session', {
        description: 'The new session never became active. Try again.',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('forwards adapterId to initializeDraft when the switched draft is observable on the first read', async () => {
    const deps = makeDeps({
      runtimeThreads: {
        getState: vi.fn(() => ({ newThreadId: '__LOCALID_1', mainThreadId: '__LOCALID_1' })),
        switchToNewThread: vi.fn(async () => {}),
      },
    });

    await openNewThreadDraft({ projectId: 'proj-a', adapterId: 'codex' }, deps);

    expect(deps.initializeDraft).toHaveBeenCalledWith({
      localId: '__LOCALID_1',
      projectId: 'proj-a',
      adapterId: 'codex',
    });
  });
});

describe('openNewThreadDraft — initializeDraft rejects', () => {
  it('surfaces mfToast.error and never calls setText', async () => {
    const deps = makeDeps({
      runtimeThreads: {
        getState: vi.fn(() => ({ newThreadId: '__LOCALID_1', mainThreadId: '__LOCALID_1' })),
        switchToNewThread: vi.fn(async () => {}),
      },
      initializeDraft: vi.fn(async () => {
        throw new Error('boom');
      }),
    });

    await openNewThreadDraft({ projectId: 'proj-a', prefill: 'hello' }, deps);

    expect(deps.mfToastError).toHaveBeenCalledWith('Couldn’t initialize session', { description: 'boom' });
    expect(deps.setText).not.toHaveBeenCalled();
  });
});

describe('openNewThreadDraft — prefill', () => {
  it('sets text exactly once, after initializeDraft resolves, with the raw string', async () => {
    const order: string[] = [];
    const deps = makeDeps({
      runtimeThreads: {
        getState: vi.fn(() => ({ newThreadId: '__LOCALID_1', mainThreadId: '__LOCALID_1' })),
        switchToNewThread: vi.fn(async () => {}),
      },
      initializeDraft: vi.fn(async () => {
        order.push('initializeDraft');
        return {};
      }),
      setText: vi.fn((text: string) => {
        order.push(`setText:${text}`);
      }),
    });

    await openNewThreadDraft({ projectId: 'proj-a', prefill: '> not a marker' }, deps);

    expect(deps.setText).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['initializeDraft', 'setText:> not a marker']);
  });

  it('with prefill omitted, setText is never called', async () => {
    const deps = makeDeps({
      runtimeThreads: {
        getState: vi.fn(() => ({ newThreadId: '__LOCALID_1', mainThreadId: '__LOCALID_1' })),
        switchToNewThread: vi.fn(async () => {}),
      },
    });

    await openNewThreadDraft({ projectId: 'proj-a' }, deps);

    expect(deps.setText).not.toHaveBeenCalled();
  });
});

describe('openNewThreadDraft — the aui `threads` scope', () => {
  // The scope both binding hooks now inject is narrower than the legacy thread
  // list it replaces: `newThreadId` is `string | null`, `mainThreadId` is
  // `string`, and `switchToNewThread()` is declared `void`. This assignment is
  // the guard — `tsc` fails here if the injected type stops accepting it.
  const auiThreads = null as unknown as ReturnType<AssistantClient['threads']>;

  it('is accepted as the injected runtimeThreads', () => {
    expect(makeDeps({ runtimeThreads: auiThreads }).runtimeThreads).toBe(auiThreads);
  });

  it('runs the whole sequence against a scope-shaped fake', async () => {
    const calls: string[] = [];
    let switched = false;
    const deps = makeDeps({
      runtimeThreads: {
        getState: vi.fn((): { newThreadId: string | null; mainThreadId: string } => {
          calls.push('getState');
          return {
            newThreadId: switched ? '__LOCALID_7' : null,
            mainThreadId: switched ? '__LOCALID_7' : 'thread-main',
          };
        }),
        switchToNewThread: vi.fn((): void => {
          calls.push('switchToNewThread');
          switched = true;
        }),
      },
    });

    await openNewThreadDraft({ projectId: 'proj-a', prefill: 'hello' }, deps);

    expect(calls).toEqual(['getState', 'getState', 'switchToNewThread', 'getState', 'getState']);
    expect(deps.setReturnTarget).toHaveBeenCalledWith('thread-main');
    expect(deps.resetNewThreadDraft).toHaveBeenCalledWith(null);
    expect(deps.initializeDraft).toHaveBeenCalledWith({
      localId: '__LOCALID_7',
      projectId: 'proj-a',
      adapterId: undefined,
    });
    expect(deps.setText).toHaveBeenCalledWith('hello');
  });
});
