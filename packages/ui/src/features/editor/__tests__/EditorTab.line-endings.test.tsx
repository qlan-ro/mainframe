import { EditorView, runScopeHandlers } from '@codemirror/view';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { disk, listeners } from './editor-disk-mocks';
import { saveProjectFile } from '@/lib/api/files';
import { useEditorStore } from '@/store/editor';
import { EditorTab } from '../EditorTab';

vi.mock('../inline-comments/use-file-notes', () => ({ useFileTabNotes: () => ({}) }));
vi.mock('../MarkdownPreview', () => ({ MarkdownPreview: () => null }));
vi.mock('../inline-comments/CmEditorWithComments', async () => ({
  CmEditorWithComments: (await import('../CmEditor')).CmEditor,
}));

beforeEach(() => {
  listeners.clear();
  useEditorStore.setState({ buffers: new Map() });
});

async function open(path: string) {
  const tab = render(<EditorTab tabId="t" path={path} />);
  if (path.endsWith('.md')) fireEvent.click(await screen.findByTestId('markdown-source-toggle'));
  const root = await screen.findByTestId('editor-code');
  const view = EditorView.findFromDOM(root.querySelector('.cm-content')!)!;
  return { view, unmount: tab.unmount };
}

async function save(view: EditorView) {
  await act(async () => {
    runScopeHandlers(view, new KeyboardEvent('keydown', { key: 's', ctrlKey: true }), 'editor');
  });
}

it.each([
  ['/project/a.ts', 'one\r\ntwo', 'disk\ntwo', 'mine\ntwo'],
  ['/project/a.md', 'one\ntwo', 'disk\r\ntwo', 'mine\r\ntwo'],
])('clears unsaved after Keep mine and reopening %s', async (path, initial, changed, expected) => {
  disk.content = initial;
  const tab = await open(path);
  act(() => tab.view.dispatch({ changes: { from: 0, to: 3, insert: 'mine' } }));
  disk.content = changed;
  await act(async () => listeners.forEach((listener) => listener()));
  fireEvent.click(await screen.findByTestId('editor-tab-keep-mine'));
  tab.unmount();
  const { view } = await open(path);
  expect(screen.getByTestId('editor-save-status')).toBeVisible();
  await save(view);
  expect(vi.mocked(saveProjectFile).mock.lastCall?.[5]).toBe(changed);
  expect(disk.content).toBe(expected);
  expect(screen.queryByTestId('editor-save-status')).toBeNull();
});

it('clears a reopened LF draft saved against a CRLF base', async () => {
  disk.content = 'one\r\ntwo';
  const tab = await open('/project/a.ts');
  const key = [...useEditorStore.getState().buffers.keys()][0]!;
  act(() => useEditorStore.getState().setBuffer(key, 'mine\ntwo', true));
  tab.unmount();
  const { view } = await open('/project/a.ts');
  await save(view);
  expect(disk.content).toBe('mine\r\ntwo');
  expect(useEditorStore.getState().getBuffer(key)).toMatchObject({ dirty: false, value: disk.content });
});

it('keeps a final newline typed while a save is pending', async () => {
  disk.content = 'one\r\ntwo';
  const { view } = await open('/project/a.ts');
  act(() => view.dispatch({ changes: { from: 0, to: 3, insert: 'mine' } }));
  let finish!: () => void;
  vi.mocked(saveProjectFile).mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
  await save(view);
  act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\n' } }));
  await act(async () => finish());
  expect([...useEditorStore.getState().buffers.values()]).toMatchObject([
    { dirty: true, base: 'mine\r\ntwo', value: 'mine\r\ntwo\r\n' },
  ]);
});
