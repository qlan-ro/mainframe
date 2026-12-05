import { vi } from 'vitest';
import type { OpenNewThreadDraftDeps } from '../open-new-thread-draft';

export function makeDeps(overrides: Partial<OpenNewThreadDraftDeps> = {}): OpenNewThreadDraftDeps {
  return {
    filterProjectIds: new Set(),
    clearProjectFilter: vi.fn(),
    // Settled by default (mainThreadId === newThreadId) so the wait resolves on
    // its first read; only the tests in the "not yet observable" describe below
    // model the unsettled tick.
    runtimeThreads: {
      getState: vi.fn(() => ({ newThreadId: '__LOCALID_default', mainThreadId: '__LOCALID_default' })),
      switchToNewThread: vi.fn(async () => {}),
    },
    setReturnTarget: vi.fn(),
    resetNewThreadDraft: vi.fn(),
    initializeDraft: vi.fn(async () => ({})),
    setText: vi.fn(),
    mfToastError: vi.fn(),
    ...overrides,
  };
}
