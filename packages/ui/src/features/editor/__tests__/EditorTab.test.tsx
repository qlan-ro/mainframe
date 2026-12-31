import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import { Toaster } from '@/components/ui/sonner';
import type { ComponentProps } from 'react';

vi.mock('@/lib/api/files', () => ({
  getExternalFile: vi.fn(),
  getFileForView: vi.fn(),
  saveProjectFile: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
}));
const identity = {
  projectId: 'proj-1' as string | undefined,
  chatId: 'chat-1',
  projectPath: '/project',
  noProject: false,
};
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => identity,
}));
vi.mock('@/lib/editor/file-types', () => ({
  inferLanguage: (path: string) => (path.endsWith('.md') ? 'markdown' : path.endsWith('.html') ? 'html' : 'javascript'),
}));

vi.mock('@/store/layout', () => {
  const layout = { keepTab: vi.fn(), resolveHtmlTab: () => true };
  return { useLayoutStore: (select: (s: typeof layout) => unknown) => select(layout) };
});
vi.mock('@/features/viewers/viewer-router', () => ({
  ViewerRouter: ({ renderCode }: { renderCode: () => React.ReactNode }) => <>{renderCode()}</>,
}));
vi.mock('@/features/viewers/ViewerShell', () => ({
  ViewerShell: ({ facts, children }: { facts: React.ReactNode[]; children: React.ReactNode }) => (
    <>
      <span data-testid="tab-facts">{facts}</span>
      {children}
    </>
  ),
}));
vi.mock('../context-menu/EditorContextMenu', () => ({
  EditorContextMenu: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

type CmProps = ComponentProps<typeof import('../inline-comments/CmEditorWithComments').CmEditorWithComments>;
type MdProps = ComponentProps<typeof import('../MarkdownEditorTab').MarkdownEditorTab>;
const cmProps: CmProps[] = [];
const mdProps: MdProps[] = [];

vi.mock('../inline-comments/CmEditorWithComments', () => ({
  CmEditorWithComments: (props: CmProps) => {
    cmProps.push(props);
    return <div data-testid="cm-editor-mock" />;
  },
}));
vi.mock('../MarkdownEditorTab', () => ({
  MarkdownEditorTab: (props: MdProps) => {
    mdProps.push(props);
    return <div data-testid="markdown-editor-mock" />;
  },
}));
const watchedPaths = new Set<string>();
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    subscribeFile: () => undefined,
    unsubscribeFile: () => undefined,
    onFileChange: (path: string) => {
      watchedPaths.add(path);
      return () => watchedPaths.delete(path);
    },
  },
}));

const lspCallOrder: string[] = [];
let mockConnected = false;
let closeSocket = () => {};
vi.mock('@/lib/lsp', () => ({
  lspClientManager: {
    hasClient: () => mockConnected,
    holdFolder: () => () => {},
    ensureClient: vi.fn(async () => {
      lspCallOrder.push('ensureClient');
      mockConnected = true;
    }),
    whenClosed: () =>
      mockConnected
        ? new Promise<void>((resolve) => {
            closeSocket = () => {
              mockConnected = false;
              resolve();
            };
          })
        : undefined,
    ensureDocumentOpen: vi.fn(),
  },
  getLspLanguage: (filePath: string) => (filePath.endsWith('.ts') ? 'typescript' : null),
  initLspPort: vi.fn(async () => {
    lspCallOrder.push('initLspPort');
  }),
}));
vi.mock('../lsp/cm-lsp-extensions', () => ({
  createLspExtensions: vi.fn(() => [{ _fakeLspMarker: true }]),
}));

import { editorBufferKey, useEditorStore } from '@/store/editor';
import { EditorTab } from '../EditorTab';
import { saveProjectFile, getExternalFile, getFileForView } from '@/lib/api/files';
import { lspClientManager } from '@/lib/lsp';

const lastCm = () => cmProps[cmProps.length - 1]!;

beforeEach(() => {
  cmProps.length = 0;
  mdProps.length = 0;
  lspCallOrder.length = 0;
  mockConnected = false;
  identity.projectId = 'proj-1';
  identity.noProject = false;
  useEditorStore.setState({ buffers: new Map() });
  watchedPaths.clear();
  vi.clearAllMocks();
  vi.mocked(getFileForView).mockResolvedValue({ content: 'content', external: false });
});

it('names the failed file and explains the error in a toast as well as the tab', async () => {
  vi.mocked(getFileForView).mockRejectedValueOnce(new Error('Access denied'));
  render(<Toaster />);
  render(<EditorTab tabId="t" path="/r/docs/a.md" />);
  await waitFor(() => expect(screen.getByTestId('editor-tab')).toHaveTextContent('Access denied'));
  expect(await screen.findByText(/\/r\/docs\/a\.md/)).toBeVisible();
  expect(screen.getByTestId('toast-description')).toHaveTextContent('Access denied');
});

const lastMd = () => mdProps[mdProps.length - 1]!;

it('marks a file unsaved from its first edit until it is saved', async () => {
  render(<EditorTab tabId="t" path="/project/a.js" />);
  await screen.findByTestId('cm-editor-mock');
  const chip = () => screen.queryByTestId('editor-save-status');
  expect(chip()).toBeNull();
  act(() => lastCm().onChange?.('mine'));
  expect(chip()).toHaveTextContent('unsaved');
  await act(async () => lastCm().onSave?.('mine'));
  expect(chip()).toBeNull();
});

it('tells the Markdown tab about unsaved edits', async () => {
  render(<EditorTab tabId="t" path="/project/a.md" />);
  await screen.findByTestId('markdown-editor-mock');
  expect(lastMd().dirty).toBe(false);
  act(() => lastMd().onChange('mine'));
  expect(lastMd().dirty).toBe(true);
});

describe('EditorTab — read-only', () => {
  it('saves a project file through a canonical alias until readOnly turns on', async () => {
    const { rerender } = render(<EditorTab tabId="t" path="/alias/src/app.js" />);
    await screen.findByTestId('cm-editor-mock');
    expect(lastCm().readOnly).toBe(false);
    expect(screen.queryByTestId('editor-tab-readonly')).toBeNull();
    expect(screen.getByTestId('tab-facts').textContent).toMatch(/^Ln \d+, Col \d+$/);
    expect(useEditorStore.getState().getBuffer(editorBufferKey('/alias/src/app.js', identity))).toMatchObject({
      value: 'content',
      dirty: false,
    });
    await act(async () => lastCm().onSave?.('mine'));
    expect(saveProjectFile).toHaveBeenCalledTimes(1);

    vi.mocked(saveProjectFile).mockClear();
    rerender(<EditorTab tabId="t" path="/alias/src/app.js" readOnly />);
    expect(lastCm().readOnly).toBe(true);
    expect(screen.getByTestId('editor-tab-readonly')).toBeTruthy();
    await act(async () => lastCm().onSave?.('attempted save'));
    expect(saveProjectFile).not.toHaveBeenCalled();
  });

  it.each(['/tmp/outside/notes.txt', '/studio/.claude/plans/release.txt', 'link.txt'])(
    'keeps %s outside the project read-only, unsaved and uncached',
    async (path) => {
      vi.mocked(getFileForView).mockResolvedValue({ content: 'external content', external: true });
      render(<EditorTab tabId="t" path={path} />);
      await screen.findByTestId('cm-editor-mock');
      expect(lastCm().readOnly).toBe(true);
      expect(screen.getByTestId('editor-tab-readonly').textContent).toContain('outside the project');
      await act(async () => lastCm().onSave?.('attempted save'));
      expect(saveProjectFile).not.toHaveBeenCalled();
      expect(useEditorStore.getState().buffers.size).toBe(0);
      expect(watchedPaths.has(path)).toBe(false);
    },
  );

  it('keeps an external markdown file read-only, and says so', async () => {
    vi.mocked(getFileForView).mockResolvedValue({ content: 'external content', external: true });
    render(<EditorTab tabId="t" path="/tmp/outside/README.md" />);
    expect(await screen.findByTestId('editor-tab-readonly')).toHaveTextContent('outside the project');
    expect(lastMd().readOnly).toBe(true);
  });

  it.each(['/scratch/chat-1/notes.txt', 'notes.txt'])(
    'reads %s of a chat without a project from its folder, and says it is read-only',
    async (path) => {
      identity.projectId = undefined;
      identity.noProject = true;
      vi.mocked(getExternalFile).mockResolvedValue('agent notes');
      render(<EditorTab tabId="t" path={path} />);
      await screen.findByTestId('cm-editor-mock');
      expect(getExternalFile).toHaveBeenCalledExactlyOnceWith(31415, path, undefined, 'chat-1');
      expect(lastCm()).toMatchObject({ value: 'agent notes', readOnly: true });
      expect(screen.getByTestId('editor-tab-readonly')).toHaveTextContent(/^Read-only$/);
    },
  );
});

describe('EditorTab — routing and LSP', () => {
  it('reads HTML outside a project through the daemon without a chat or writable buffer', async () => {
    identity.projectId = undefined;
    const path = '/studio/notes.htm';
    const content = '<h1>External</h1>';
    const response = Response.json({ success: true, data: { absolutePath: path, access: 'external', content } });
    const read = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response);
    try {
      render(<EditorTab tabId="t" path={path} />);
      await screen.findByTestId('cm-editor-mock');
      expect(lastCm()).toMatchObject({ value: content, readOnly: true });
      expect(JSON.parse(String(read.mock.calls[0]?.[1]?.body))).toEqual({ purpose: 'source', path });
      expect(watchedPaths.has(path)).toBe(false);
      expect(useEditorStore.getState().buffers.size).toBe(0);
    } finally {
      read.mockRestore();
    }
  });

  it.each([
    { connected: false, calls: ['initLspPort', 'ensureClient'] },
    { connected: true, calls: [] },
  ])(
    'connected=$connected: awaits initLspPort before ensureClient only when needed, then opens the document',
    async ({ connected, calls }) => {
      mockConnected = connected;
      render(<EditorTab tabId="t" path="/project/src/index.ts" />);
      await screen.findByTestId('cm-editor-mock');
      await waitFor(() => {
        const doc = { filePath: '/project/src/index.ts', languageId: 'typescript', version: 1, text: 'content' };
        expect(lspClientManager.ensureDocumentOpen).toHaveBeenCalledWith('proj-1', 'typescript', doc, undefined);
      });
      expect(lspCallOrder).toEqual(calls);
      expect(lastCm().extraExtensions).toEqual([{ _fakeLspMarker: true }]);
    },
  );
  it('connects again after the socket closes, waiting longer each time, and stops once the file is closed', async () => {
    const { unmount } = render(<EditorTab tabId="t" path="/project/src/index.ts" />);
    await screen.findByTestId('cm-editor-mock');
    const { ensureClient, ensureDocumentOpen } = lspClientManager;
    await waitFor(() => expect(ensureDocumentOpen).toHaveBeenCalledTimes(1));
    vi.useFakeTimers();
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    try {
      await act(async () => closeSocket());
      vi.mocked(ensureClient).mockRejectedValueOnce(new Error('still away'));
      await wait(999);
      expect(ensureClient).toHaveBeenCalledTimes(1);
      await wait(1);
      expect(ensureClient).toHaveBeenCalledTimes(2);
      expect(ensureDocumentOpen).toHaveBeenCalledTimes(1);
      await wait(2000);
      expect(ensureClient).toHaveBeenCalledTimes(3);
      expect(ensureDocumentOpen).toHaveBeenCalledTimes(2);

      await act(async () => closeSocket());
      unmount();
      await wait(60_000);
      expect(ensureClient).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    {
      name: 'there is no project',
      setup: () => {
        identity.projectId = undefined;
        vi.mocked(getExternalFile).mockResolvedValue('x');
      },
    },
    {
      name: 'the file is outside the project',
      setup: () => vi.mocked(getFileForView).mockResolvedValue({ content: 'x', external: true }),
    },
  ])('starts no LSP and opens no document when $name', async ({ setup }) => {
    mockConnected = true;
    setup();
    render(<EditorTab tabId="t" path="/project/src/index.ts" />);
    await screen.findByTestId('cm-editor-mock');
    await act(async () => {
      await Promise.resolve();
    });
    expect(lspClientManager.ensureDocumentOpen).not.toHaveBeenCalled();
    expect(lastCm().extraExtensions ?? []).toEqual([]);
  });
});
