import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import { Toaster } from '@/components/ui/sonner';
import type { ComponentProps } from 'react';

vi.mock('@/lib/api/files', () => ({
  getProjectFile: vi.fn(),
  getFileForView: vi.fn(),
  saveProjectFile: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
}));
const identity = { projectId: 'proj-1' as string | undefined, chatId: 'chat-1', projectPath: '/project' };
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => identity,
}));
vi.mock('@/lib/editor/file-types', () => ({
  inferLanguage: (path: string) => (path.endsWith('.md') ? 'markdown' : path.endsWith('.html') ? 'html' : 'javascript'),
}));

let mockBuffer: { value: string; dirty: boolean } | null = null;
const editorState = {
  setBuffer: vi.fn(),
  getBuffer: (_path: string) => mockBuffer,
  clearBuffer: vi.fn(),
};
function useEditorStoreMock(sel: (s: typeof editorState) => unknown) {
  return sel(editorState);
}
useEditorStoreMock.getState = () => editorState;
vi.mock('@/store/editor', () => ({ useEditorStore: useEditorStoreMock }));
vi.mock('@/store/layout', () => ({
  useLayoutStore: (sel: (s: { promoteFileTab: () => void }) => unknown) => sel({ promoteFileTab: vi.fn() }),
}));
vi.mock('@/features/viewers/viewer-router', () => ({
  ViewerRouter: ({ renderCode }: { renderCode: () => React.ReactNode }) => <>{renderCode()}</>,
}));
vi.mock('@/features/viewers/ViewerShell', () => ({
  ViewerShell: ({ status, children }: { status: string; children: React.ReactNode }) => (
    <div>
      {children}
      <span data-testid="viewer-shell-status">{status}</span>
    </div>
  ),
}));
vi.mock('../context-menu/EditorContextMenu', () => ({
  EditorContextMenu: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

type CmProps = ComponentProps<typeof import('../inline-comments/CmEditorWithComments').CmEditorWithComments>;
type MdProps = ComponentProps<typeof import('../MarkdownEditorTab').MarkdownEditorTab>;
type HtmlProps = ComponentProps<typeof import('../HtmlEditorTab').HtmlEditorTab>;
const cmProps: CmProps[] = [];
const mdProps: MdProps[] = [];
const htmlProps: HtmlProps[] = [];
const FAKE_VIEW = { fake: 'view' };

vi.mock('../inline-comments/CmEditorWithComments', () => ({
  CmEditorWithComments: (props: CmProps) => {
    cmProps.push(props);
    props.onViewReady?.(FAKE_VIEW as unknown as import('@codemirror/view').EditorView);
    return <div data-testid="cm-editor-mock" />;
  },
}));
vi.mock('../MarkdownEditorTab', () => ({
  MarkdownEditorTab: (props: MdProps) => {
    mdProps.push(props);
    return <div data-testid="markdown-editor-mock" />;
  },
}));
vi.mock('../HtmlEditorTab', () => ({
  HtmlEditorTab: (props: HtmlProps) => {
    htmlProps.push(props);
    return <div data-testid="html-editor-mock" />;
  },
}));

const fileChangeListeners = new Map<string, () => void>();
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    subscribeFile: () => undefined,
    unsubscribeFile: () => undefined,
    onFileChange: (path: string, listener: () => void) => {
      fileChangeListeners.set(path, listener);
      return () => fileChangeListeners.delete(path);
    },
  },
}));
const mockApplyValueUpdate = vi.fn();
vi.mock('@/lib/editor/apply-value-update', () => ({
  applyValueUpdate: (...args: unknown[]) => mockApplyValueUpdate(...args),
}));

const lspCallOrder: string[] = [];
let mockConnected = false;
vi.mock('@/lib/lsp', () => ({
  lspClientManager: {
    hasClient: () => mockConnected,
    ensureClient: vi.fn(async () => {
      lspCallOrder.push('ensureClient');
    }),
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

import { EditorTab } from '../EditorTab';
import { saveProjectFile, getProjectFile, getFileForView } from '@/lib/api/files';
import { lspClientManager } from '@/lib/lsp';
import { setHostForTesting, resetHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';

const lastCm = () => cmProps[cmProps.length - 1]!;

beforeEach(() => {
  cmProps.length = 0;
  mdProps.length = 0;
  htmlProps.length = 0;
  lspCallOrder.length = 0;
  mockConnected = false;
  identity.projectId = 'proj-1';
  mockBuffer = null;
  fileChangeListeners.clear();
  vi.clearAllMocks();
  vi.mocked(getProjectFile).mockResolvedValue('disk content v2');
  vi.mocked(getFileForView).mockResolvedValue({ content: 'content', external: false });
});
afterEach(() => resetHostForTesting());

it('names the failed file and explains the error in a toast as well as the tab', async () => {
  vi.mocked(getFileForView).mockRejectedValueOnce(new Error('Access denied'));
  render(<Toaster />);
  render(<EditorTab tabId="t" path="/r/docs/a.md" />);
  await waitFor(() => expect(screen.getByTestId('editor-tab')).toHaveTextContent('Access denied'));
  expect(await screen.findByText(/\/r\/docs\/a\.md/)).toBeVisible();
  expect(screen.getByTestId('toast-description')).toHaveTextContent('Access denied');
});

describe('EditorTab — read-only', () => {
  it('saves an editable project file, then blocks saves and shows the banner once readOnly turns on', async () => {
    const { rerender } = render(<EditorTab tabId="t" path="/project/src/app.js" />);
    await screen.findByTestId('cm-editor-mock');
    expect(lastCm().readOnly).toBe(false);
    expect(screen.queryByTestId('editor-tab-readonly')).toBeNull();
    expect(screen.getByTestId('viewer-shell-status').textContent).toMatch(/^Ln \d+, Col \d+$/);
    expect(editorState.setBuffer).toHaveBeenCalledWith('/project/src/app.js', 'content', false);
    await act(async () => lastCm().onSave?.('mine'));
    expect(saveProjectFile).toHaveBeenCalledTimes(1);

    vi.mocked(saveProjectFile).mockClear();
    rerender(<EditorTab tabId="t" path="/project/src/app.js" readOnly />);
    expect(lastCm().readOnly).toBe(true);
    expect(screen.getByTestId('editor-tab-readonly')).toBeTruthy();
    await act(async () => lastCm().onSave?.('attempted save'));
    expect(saveProjectFile).not.toHaveBeenCalled();
  });

  it('forces an external file read-only, never saves it and never caches it', async () => {
    vi.mocked(getFileForView).mockResolvedValue({ content: 'external content', external: true });
    render(<EditorTab tabId="t" path="/tmp/outside/notes.txt" />);
    await screen.findByTestId('cm-editor-mock');
    expect(lastCm().readOnly).toBe(true);
    expect(screen.getByTestId('editor-tab-readonly').textContent).toContain('outside the project');
    await act(async () => lastCm().onSave?.('attempted save'));
    expect(saveProjectFile).not.toHaveBeenCalled();
    // A cached buffer reopens through the cache-hit path, which renders it editable.
    expect(editorState.setBuffer).not.toHaveBeenCalled();
    expect(fileChangeListeners.has('/tmp/outside/notes.txt')).toBe(false);
  });

  it('keeps an external markdown file read-only in MarkdownEditorTab', async () => {
    vi.mocked(getFileForView).mockResolvedValue({ content: 'external content', external: true });
    render(<EditorTab tabId="t" path="/tmp/outside/README.md" />);
    await screen.findByTestId('markdown-editor-mock');
    expect(mdProps[mdProps.length - 1]?.readOnly).toBe(true);
  });
});

describe('EditorTab — routing and LSP', () => {
  it('routes an .html file to HtmlEditorTab with the live buffer value (no-project host read)', async () => {
    identity.projectId = undefined;
    setHostForTesting(new FakeHostBridge({ fs: { readFile: 'host content' } }));
    const { rerender } = render(<EditorTab tabId="t" path="/project/site/index.html" />);
    await screen.findByTestId('html-editor-mock');
    expect(htmlProps[htmlProps.length - 1]?.value).toBe('host content');

    mockBuffer = { value: '<h1>edited</h1>', dirty: true };
    rerender(<EditorTab tabId="t" path="/project/site/index.html" />);
    expect(htmlProps[htmlProps.length - 1]?.value).toBe('<h1>edited</h1>');
    expect(screen.queryByTestId('cm-editor-mock')).toBeNull();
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
        expect(lspClientManager.ensureDocumentOpen).toHaveBeenCalledWith('proj-1', 'typescript', {
          filePath: '/project/src/index.ts',
          languageId: 'typescript',
          version: 1,
          text: 'content',
        });
      });
      expect(lspCallOrder).toEqual(calls);
      expect(lastCm().extraExtensions).toEqual([{ _fakeLspMarker: true }]);
    },
  );
  it.each([
    {
      name: 'there is no project',
      setup: () => {
        identity.projectId = undefined;
        setHostForTesting(new FakeHostBridge({ fs: { readFile: 'host content' } }));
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

describe('EditorTab — live disk-change reload', () => {
  async function openAndChangeOnDisk(path: string, testId: string) {
    render(<EditorTab tabId="t" path={path} />);
    await screen.findByTestId(testId);
    await act(async () => {
      fileChangeListeners.get(path)?.();
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  it('applies the disk content silently when the buffer is clean', async () => {
    await openAndChangeOnDisk('/project/src/index.ts', 'cm-editor-mock');
    expect(screen.queryByTestId('editor-tab-disk-conflict')).toBeNull();
    expect(mockApplyValueUpdate).toHaveBeenCalledWith(FAKE_VIEW, 'disk content v2');
  });

  it.each([
    {
      name: 'Reload on a code file applies disk content',
      path: '/a/x.ts',
      testId: 'cm-editor-mock',
      button: 'editor-tab-reload',
      applied: true,
    },
    {
      name: 'Keep-mine on a markdown file keeps the buffer',
      path: '/a/n.md',
      testId: 'markdown-editor-mock',
      button: 'editor-tab-keep-mine',
      applied: false,
    },
  ])('dirty buffer shows the conflict banner; $name', async ({ path, testId, button, applied }) => {
    mockBuffer = { value: 'dirty content', dirty: true };
    await openAndChangeOnDisk(path, testId);
    expect(screen.getByTestId('editor-tab-disk-conflict')).toBeTruthy();
    expect(mockApplyValueUpdate).not.toHaveBeenCalled();

    await act(async () => fireEvent.click(screen.getByTestId(button)));
    expect(screen.queryByTestId('editor-tab-disk-conflict')).toBeNull();
    expect(mockApplyValueUpdate.mock.calls.length > 0).toBe(applied);
  });
});
