import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
export function session(id: string, status = 'active') {
  return { id, remoteId: id, title: id, status: 'regular', custom: { status, hasPending: true } };
}

export function request(id: string, askedAt = 1): ChatPermissionEntry {
  return {
    requestId: id,
    askedAt,
    request: { requestId: id, toolUseId: id, suggestions: [], toolName: 'Read', input: { file_path: 'README.md' } },
    options: [{ optionId: 'yes', kind: 'allow_once', name: 'Allow once' }],
  };
}

export function makeControllerFixture(source: { controllers: Map<string, unknown> }) {
  return function controller(id: string, ...entries: ChatPermissionEntry[]) {
    const listeners = new Set<() => void>();
    const state = {
      interactions: { permissions: Object.fromEntries(entries.map((entry) => [entry.requestId, entry])) },
      worktreeOffers: {},
      switching: null,
    };
    source.controllers.set(id, {
      subscribeLive: () => () => {},
      holdActive: () => () => {},
      subscribeState(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      getState: () => state,
    });
    return (...next: ChatPermissionEntry[]) => {
      state.interactions.permissions = Object.fromEntries(next.map((entry) => [entry.requestId, entry]));
      listeners.forEach((listener) => listener());
    };
  };
}
