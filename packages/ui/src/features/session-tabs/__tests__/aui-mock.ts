/**
 * The `@assistant-ui/react` mock the jsdom suites share. It imports no app code,
 * so the mock factory cannot form an import cycle back into the mocked module:
 * `vi.mock('@assistant-ui/react', async (orig) => (await import('./aui-mock')).mockAui(await orig()))`.
 */
import { vi } from 'vitest';

export interface Item {
  id: string;
  status?: string;
  custom?: unknown;
  remoteId?: string;
  title?: string;
}

export const aui = { items: [] as Item[], isLoading: true, mainThreadId: null as string | null };
export const switchToThread = vi.fn();

// ONE stable client: `aui` is an effect dependency in some consumers.
export const auiClient = {
  threads: {
    switchToThread: (id: string) => switchToThread(id),
    getState: () => ({ mainThreadId: aui.mainThreadId, threadItems: aui.items }),
  },
};

type AuiSnapshot = { threads: { threadItems: Item[]; isLoading: boolean; mainThreadId: string | null } };

export function mockAui(actual: object) {
  return {
    ...actual,
    useAui: () => auiClient,
    useAuiState: (sel: (s: AuiSnapshot) => unknown) =>
      sel({ threads: { threadItems: aui.items, isLoading: aui.isLoading, mainThreadId: aui.mainThreadId } }),
  };
}
