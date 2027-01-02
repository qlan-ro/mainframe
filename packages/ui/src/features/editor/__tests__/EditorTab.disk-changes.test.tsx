import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const disk = { content: 'v1' };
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
  onSave?: (value: string) => void;
}
let editor: EditorProps;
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
const listeners = new Set<() => void>();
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

import { getProjectFile, getFileForView, saveProjectFile } from '@/lib/api/files';
import { useTreeSignals } from '@/features/review/use-tree-signals';
import { useEditorStore } from '@/store/editor';
import { EditorTab } from '../EditorTab';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function open(path = '/project/a.ts') {
  const tab = render(<EditorTab tabId="t" path={path} />);
  await screen.findByTestId('editor-value');
  await act(async () => {});
  return tab;
}
const type = (value: string) => act(() => editor.onChange?.(value));
const save = (value: string) => act(async () => editor.onSave?.(value));
const click = (testId: string) => act(async () => fireEvent.click(screen.getByTestId(testId)));
async function agentWrites(content: string) {
  disk.content = content;
  await act(async () => listeners.forEach((listener) => listener()));
}
const conflict = () => screen.queryByTestId('editor-tab-disk-conflict');
beforeEach(() => {
  disk.content = 'v1';
  listeners.clear();
  useEditorStore.setState({ buffers: new Map() });
});

describe('while the file is open', () => {
  it('shows the new content when there are no unsaved edits', async () => {
    await open();
    await agentWrites('v2');
    expect(screen.getByTestId('editor-value')).toHaveTextContent('v2');
    expect(conflict()).toBeNull();
  });

  it.each(['/project/a.ts', '/project/a.md'])(
    'asks about unsaved edits in %s, and Reload takes the file',
    async (path) => {
      await open(path);
      type('mine');
      await agentWrites('v2');
      expect(conflict()).toBeVisible();
      await click('editor-tab-reload');
      expect(screen.getByTestId('editor-value')).toHaveTextContent('v2');
      expect(conflict()).toBeNull();
    },
  );

  it('does not take its own save for a change by someone else', async () => {
    await open();
    type('mine');
    await save('mine');
    type('mine, more');
    await agentWrites('mine');
    expect(conflict()).toBeNull();
  });

  it('has the comments and the list of changes read again after a save', async () => {
    const seen: string[] = [];
    const refetch = () => void seen.push(disk.content);
    renderHook(() => useTreeSignals({ active: true, reading: false, chatId: 'chat-1', refetch }));
    await open();
    type('mine');
    expect(seen).toEqual([]);
    await save('mine');
    expect(seen).toEqual(['mine']);
  });

  it('says the file was deleted, keeps the unsaved edit, and a save creates it again', async () => {
    const deleted = () => screen.queryByTestId('editor-tab-deleted-on-disk');
    await open();
    type('mine');
    vi.mocked(getProjectFile).mockRejectedValueOnce(new Error('File not found'));
    await act(async () => listeners.forEach((listener) => listener()));
    expect(deleted()).toHaveTextContent('File deleted on disk');
    expect([...useEditorStore.getState().buffers.values()]).toMatchObject([{ value: 'mine', dirty: true }]);
    await save('mine');
    expect(disk.content).toBe('mine');
    expect(deleted()).toBeNull();
  });
});

describe('when the file changed while its tab was hidden or closed', () => {
  async function leaveWithEdit() {
    const tab = await open();
    type('mine');
    tab.unmount();
  }

  it('warns on return and keeps the unsaved edit', async () => {
    await leaveWithEdit();
    disk.content = 'v2';
    await open();
    expect(conflict()).toBeVisible();
    expect(screen.getByTestId('editor-value')).toHaveTextContent('mine');
  });

  it('says nothing when the file is as the edit left it', async () => {
    await leaveWithEdit();
    await open();
    expect(conflict()).toBeNull();
  });

  it('asks once per change: Keep mine holds until the file changes again', async () => {
    await leaveWithEdit();
    disk.content = 'v2';
    const tab = await open();
    await click('editor-tab-keep-mine');
    tab.unmount();
    await open();
    expect(conflict()).toBeNull();
    await agentWrites('v3');
    expect(conflict()).toBeVisible();
  });
});

it('reads fresh text after a save finished while away', async () => {
  const tab = await open();
  type('mine');
  const pending = deferred<void>();
  vi.mocked(saveProjectFile).mockReturnValueOnce(pending.promise);
  const writing = editor.onSave?.('mine');
  tab.unmount();
  pending.resolve();
  await writing;
  disk.content = 'newer';
  await open();
  expect(screen.getByTestId('editor-value')).toHaveTextContent('newer');
});

it('finishes saves in order even when the first is slow', async () => {
  await open();
  const pending = deferred<void>();
  vi.mocked(saveProjectFile).mockImplementationOnce(async () => {
    await pending.promise;
    disk.content = 'first';
  });
  type('first');
  const first = editor.onSave?.('first');
  type('last');
  const last = editor.onSave?.('last');
  await act(async () => {
    pending.resolve();
    await Promise.all([first, last]);
  });
  expect(disk.content).toBe('last');
  expect(saveProjectFile).toHaveBeenLastCalledWith(
    expect.any(Number),
    'proj-1',
    '/project/a.ts',
    'last',
    'chat-1',
    'first',
  );
});

it('ignores a late response to an earlier change', async () => {
  await open();
  const pending = deferred<string>();
  vi.mocked(getProjectFile).mockReturnValueOnce(pending.promise);
  await agentWrites('old');
  await agentWrites('latest');
  await act(async () => pending.resolve('old'));
  expect(screen.getByTestId('editor-value')).toHaveTextContent('latest');
});

it('holds saves until a failed read is retried and the conflict is resolved', async () => {
  await open();
  type('mine');
  vi.mocked(getProjectFile).mockRejectedValueOnce(new Error('File too large'));
  await agentWrites('new');
  await save('mine');
  expect(disk.content).toBe('new');
  await click('editor-tab-retry-read');
  expect(conflict()).toBeVisible();
  await save('mine');
  expect(disk.content).toBe('new');
  await click('editor-tab-keep-mine');
  await save('mine');
  expect(disk.content).toBe('mine');
});

it('shows legacy text read only and refuses keyboard saves', async () => {
  const legacy = { content: 'caf�', external: false, invalidUtf8: true };
  vi.mocked(getFileForView).mockResolvedValueOnce(legacy);
  await open();
  expect(screen.getByTestId('editor-tab-readonly')).toHaveTextContent('UTF-8');
  expect(editor.readOnly).toBe(true);
  await save('caf�!');
  expect(disk.content).toBe('v1');
});

it('offers the current disk text when a save beats the watch notification', async () => {
  await open();
  type('mine');
  disk.content = 'newer';
  vi.mocked(saveProjectFile).mockRejectedValueOnce(new Error('File changed on disk'));
  await save('mine');
  expect(conflict()).toBeVisible();
  await click('editor-tab-reload');
  expect(screen.getByTestId('editor-value')).toHaveTextContent('newer');
  expect(screen.queryByTestId('editor-tab-save-error')).toBeNull();
});

it.each([false, true])('rechecks changes before the save reply with further edits = %s', async (edited) => {
  await open();
  type('mine');
  const pending = deferred<void>();
  vi.mocked(saveProjectFile).mockReturnValueOnce(pending.promise);
  const writing = editor.onSave?.('mine');
  if (edited) type('more');
  await agentWrites('v3');
  await act(async () => {
    pending.resolve();
    await writing;
  });
  const buffers = [...useEditorStore.getState().buffers.values()];
  expect(buffers).toMatchObject([{ value: edited ? 'more' : 'v3', dirty: edited }]);
  expect(Boolean(conflict())).toBe(edited);
});

it('lets the user shorten a rejected save and try again', async () => {
  await open();
  type('long');
  vi.mocked(saveProjectFile).mockRejectedValueOnce(new Error('File too large'));
  await save('long');
  expect([...useEditorStore.getState().buffers.values()]).toMatchObject([{ value: 'long', dirty: true }]);
  type('ok');
  await save('ok');
  expect(disk.content).toBe('ok');
});
