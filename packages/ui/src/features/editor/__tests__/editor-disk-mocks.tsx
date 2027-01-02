import type { ReactNode } from 'react';
import { vi } from 'vitest';

export const disk = { content: 'v1' };
vi.mock('@/lib/api/files', () => ({
  getProjectFile: vi.fn(async () => disk.content),
  getFileForView: vi.fn(async () => ({ content: disk.content, external: false })),
  saveProjectFile: vi.fn(async (_port: number, _project: string, _path: string, value: string) => {
    disk.content = value;
  }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 43191 }));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'proj-1', chatId: 'chat-1', projectPath: '/project' }),
}));
vi.mock('@/store/layout', () => {
  const layout = { keepTab: vi.fn(), resolveHtmlTab: () => true };
  return { useLayoutStore: (select: (s: typeof layout) => unknown) => select(layout) };
});
vi.mock('@/features/viewers/viewer-router', () => ({
  ViewerRouter: ({ renderCode }: { renderCode: () => ReactNode }) => <>{renderCode()}</>,
}));
vi.mock('@/features/viewers/ViewerShell', async () => ({
  ViewerShell: (await import('@/features/workspace-tab/TabFrame')).TabFrame,
}));
vi.mock('../context-menu/EditorContextMenu', () => ({
  EditorContextMenu: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('../use-lsp-document', () => ({ useLspDocument: () => ({ lspReady: false, extraExtensions: [] }) }));

export const listeners = new Set<() => void>();
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    subscribeFile: () => undefined,
    unsubscribeFile: () => undefined,
    onEvent: () => () => undefined,
    onFileChange: (_path: string, listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  },
}));
