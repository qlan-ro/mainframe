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
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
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
vi.mock('@/features/viewers/ViewerShell', () => ({
  ViewerShell: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('../context-menu/EditorContextMenu', () => ({
  EditorContextMenu: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('../use-lsp-document', () => ({ useLspDocument: () => ({ lspReady: false, extraExtensions: [] }) }));

interface EditorProps {
  readOnly?: boolean;
  value: string;
  onChange?: (value: string) => void;
  onSave?: (value: string) => Promise<void>;
}
export let editor: EditorProps;
vi.mock('../inline-comments/CmEditorWithComments', () => ({
  CmEditorWithComments: (props: EditorProps) => {
    editor = props;
    return <div data-testid="editor-value">{props.value}</div>;
  },
}));
vi.mock('../MarkdownEditorTab', () => ({
  MarkdownEditorTab: (props: EditorProps) => {
    editor = props;
    return <div data-testid="editor-value">{props.value}</div>;
  },
}));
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
