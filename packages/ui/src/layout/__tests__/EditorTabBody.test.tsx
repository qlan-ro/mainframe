import { EditorView } from '@codemirror/view';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SmartLink } from '@/features/chat/smart-actions/SmartLink';
import { ChatFileBasesContext } from '@/features/chat/tools/chat-file-bases';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { getFileForView, getProjectFile, saveProjectFile } from '@/lib/api/files';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useEditorStore } from '@/store/editor';
import { subscribeToFileIntents } from '@/store/intent-subscriber';
import { useLayoutStore } from '@/store/layout';
import { activeFileTab } from '@/store/run-pane-file-tabs';
import { shownToast } from '@/__tests__/shown-toast';
import { EditorTabBody } from '../surfaces/EditorTabBody';
import { useScopedRun } from '../surfaces/use-scoped-run';

vi.mock('@/lib/api/files', () => ({
  getFileForView: vi.fn(),
  getProjectFile: vi.fn(),
  saveProjectFile: vi.fn(),
}));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity() {
    const bases = useActiveBasesStore((s) => s.bases);
    return { ...bases, projectId: 'p', chatId: bases.worktreePath === '/a' ? 'chat-a' : 'chat-b' };
  },
}));
vi.mock('@assistant-ui/react', async (orig) => ({ ...(await orig<object>()), useAuiState: () => undefined }));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => true }));

let diskChange: () => void;
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    subscribeFile: vi.fn(),
    unsubscribeFile: vi.fn(),
    onFileChange: (_path: string, handler: () => void) => {
      diskChange = handler;
      return () => {};
    },
  },
}));

function ActiveFile() {
  const { run } = useScopedRun();
  const tab = activeFileTab(run);
  return tab && <EditorTabBody key={tab.id} tab={tab} />;
}

function switchTo(worktreePath: string) {
  act(() => useActiveBasesStore.getState().setActiveBases({ worktreePath }, 'p:' + worktreePath));
}

function renderLink(path: string) {
  render(
    <DaemonPortProvider port={4321}>
      <TooltipProvider>
        <SmartLink href={path}>Document</SmartLink>
        <ActiveFile />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
  return () => fireEvent.click(screen.getByRole('link', { name: 'Document' }));
}

function renderParentLinks() {
  const path = 'src/../docs/a.md';
  switchTo('/r/w');
  const main = renderLink(path);
  render(
    <TooltipProvider>
      <ChatFileBasesContext.Provider value={{ worktreePath: '/r/w' }}>
        <SmartLink href={path}>Split</SmartLink>
      </ChatFileBasesContext.Provider>
    </TooltipProvider>,
  );
  return { main, split: () => fireEvent.click(screen.getByRole('link', { name: 'Split' })) };
}

function edit(text: string) {
  fireEvent.click(screen.getByTestId('markdown-source-toggle'));
  const view = EditorView.findFromDOM(screen.getByRole('textbox'))!;
  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }));
  return view.contentDOM;
}

beforeAll(async () => {
  await Promise.all([import('@/features/editor/EditorTab'), import('@/features/viewers/viewer-router')]);
});

beforeEach(() => {
  vi.resetAllMocks();
  useEditorStore.setState({ buffers: new Map() });
  useLayoutStore.setState({ run: null });
  switchTo('/a');
  onTestFinished(subscribeToFileIntents());
});

it('keeps unsaved edits in their own worktree across opens, disk changes and saves', async () => {
  vi.mocked(getFileForView)
    .mockResolvedValueOnce({ content: 'First', external: false })
    .mockResolvedValueOnce({ content: 'Second', external: false })
    .mockResolvedValueOnce({ content: 'Saved', external: false });
  vi.mocked(getProjectFile).mockResolvedValue('First');
  const open = renderLink('docs/a.md');
  open();
  await screen.findByText('First');
  const source = edit('Unsaved');
  open();
  expect(source).toBeVisible();
  expect(source).toHaveTextContent('Unsaved');
  expect(getFileForView).toHaveBeenCalledTimes(1);

  switchTo('/b');
  open();
  expect(await screen.findByText('Second')).toBeVisible();
  vi.mocked(getProjectFile).mockResolvedValueOnce('New disk content');
  await act(async () => diskChange());
  expect(screen.getByText('New disk content')).toBeVisible();
  const second = edit('Saved');
  vi.mocked(getProjectFile).mockResolvedValueOnce('Saved');
  vi.mocked(saveProjectFile).mockResolvedValueOnce(undefined);
  await act(async () => {
    fireEvent.keyDown(second, { key: 's', ctrlKey: true });
  });
  expect(saveProjectFile).toHaveBeenCalledWith(4321, 'p', 'docs/a.md', 'Saved', 'chat-b', 'New disk content');

  switchTo('/a');
  expect(await screen.findByText('Unsaved')).toBeVisible();
  vi.mocked(getProjectFile).mockResolvedValueOnce('Changed under edits');
  await act(async () => diskChange());
  expect(screen.getByTestId('editor-tab-disk-conflict')).toBeVisible();
  expect(screen.getByText('Unsaved')).toBeVisible();
  switchTo('/b');
  expect(await screen.findByText('Saved')).toBeVisible();
  expect(getFileForView).toHaveBeenCalledTimes(3);
});

it.each([
  { first: 'main', second: 'split', path: 'src/../docs/a.md' },
  { first: 'split', second: 'main', path: '/r/w/src/../docs/a.md' },
] as const)(
  'shares a dirty file opened from $first then $second without resolving ..',
  async ({ first, second, path }) => {
    vi.mocked(getFileForView).mockResolvedValue({ content: 'Original', external: false });
    vi.mocked(getProjectFile).mockResolvedValue('Original');
    const links = renderParentLinks();
    links[first]();
    await screen.findByText('Original');
    const pane = useLayoutStore.getState().run!.panes[0]!;
    edit('Draft');
    links[second]();
    expect(useLayoutStore.getState().run!.panes[0]!.tabs.map((t) => t.id)).toEqual([pane.active]);
    expect(screen.getByRole('textbox')).toHaveTextContent('Draft');
    act(() => useLayoutStore.getState().closeRunTab(pane.id, pane.active!));
    links[second]();
    expect(await screen.findByText('Draft')).toBeVisible();
    expect(getFileForView).toHaveBeenCalledExactlyOnceWith(4321, 'p', path, 'chat-b');
  },
);

it('retries a failed parent path using only the access allowed by the clicked link', async () => {
  vi.mocked(getFileForView)
    .mockRejectedValueOnce(new Error('Denied'))
    .mockResolvedValueOnce({ content: 'External', external: true })
    .mockRejectedValueOnce(new Error('Denied'));
  const { main, split } = renderParentLinks();
  main();
  await screen.findByText('· Denied');
  const tab = activeFileTab(useLayoutStore.getState().run)!;
  split();
  expect(await screen.findByText('External')).toBeVisible();
  expect(activeFileTab(useLayoutStore.getState().run)?.id).toBe(tab.id);
  main();
  expect(await screen.findByText('· Denied')).toBeVisible();
  expect(activeFileTab(useLayoutStore.getState().run)?.id).toBe(tab.id);
  expect(vi.mocked(getFileForView).mock.calls.map((call) => call[2])).toEqual([
    'src/../docs/a.md',
    '/r/w/src/../docs/a.md',
    'src/../docs/a.md',
  ]);
});

it('preserves edits made after starting a save when the file is reopened', async () => {
  let finishSave!: () => void;
  vi.mocked(saveProjectFile).mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finishSave = resolve;
    }),
  );
  vi.mocked(getFileForView).mockResolvedValue({ content: 'Original', external: false });
  vi.mocked(getProjectFile).mockResolvedValue('Original');
  const open = renderLink('docs/a.md');
  open();
  await screen.findByText('Original');
  fireEvent.keyDown(edit('Saving'), { key: 's', ctrlKey: true });
  expect(saveProjectFile).toHaveBeenCalledWith(4321, 'p', 'docs/a.md', 'Saving', 'chat-a', 'Original');
  switchTo('/b');
  switchTo('/a');
  await screen.findByText('Saving');
  edit('Newer draft');
  vi.mocked(getProjectFile).mockResolvedValue('Saving');
  await act(async () => finishSave());
  switchTo('/b');
  switchTo('/a');
  expect(await screen.findByText('Newer draft')).toBeVisible();
  await act(async () => {});
  expect(screen.queryByTestId('editor-tab-disk-conflict')).toBeNull();
});

it.each([
  { path: 'docs/a.md', content: 'Recovered', kind: 'editor' },
  { path: 'docs/a.csv', content: 'Name\nRecovered', kind: 'viewer' },
])('reopens a failed $kind in place and leaves a successful open alone', async ({ path, content }) => {
  vi.mocked(getFileForView)
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce({ content, external: false });
  render(<Toaster />);
  const open = renderLink(path);
  open();
  expect(await screen.findByText('· Unavailable')).toBeVisible();
  const toast = await shownToast('Unavailable ' + path);
  const tab = activeFileTab(useLayoutStore.getState().run)!;
  open();
  expect(await screen.findByText('Recovered')).toBeVisible();
  await waitFor(() => expect(toast).not.toBeInTheDocument());
  open();
  expect(screen.getByText('Recovered')).toBeVisible();
  expect(getFileForView).toHaveBeenCalledTimes(2);
  expect(useLayoutStore.getState().run?.panes.flatMap((pane) => pane.tabs.map((t) => t.id))).toEqual([tab.id]);
});
