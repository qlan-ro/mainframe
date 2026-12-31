/** Which viewer a path opens in, and how its file gets there: through the daemon only, never from local disk. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { HostProvider } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { useActiveBasesStore } from '@/store/active-bases-store';

const getFileForView = vi.fn();
const getExternalFile = vi.fn();
let noProject = false;
let projectId: string | null = null;
vi.mock('@/lib/api/files', () => ({
  getFileForView: (...args: unknown[]) => getFileForView(...args),
  getExternalFile: (...args: unknown[]) => getExternalFile(...args),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 1 }));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId, chatId: 'c1', noProject }),
}));
vi.mock('@/features/sessions/use-active-draft-config', () => ({ useActiveDraftConfig: () => undefined }));
vi.mock('@assistant-ui/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@assistant-ui/react')>()),
  useAuiState: () => undefined,
  useAui: () => ({ threadListItem: () => ({ initialize: vi.fn() }) }),
}));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => true }));

import { pickViewerKind, type ViewerKind } from '../viewer-kind';
import { ViewerRouter } from '../viewer-router';

const open = (path: string, renderCode?: (path: string) => string) =>
  render(<ViewerRouter path={path} renderCode={renderCode} />, { wrapper: TooltipProvider });

beforeEach(() => {
  projectId = 'p1';
  noProject = false;
  getExternalFile.mockReset();
  getFileForView.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:file');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
});

it.each<[kind: ViewerKind, paths: string[]]>([
  ['image', ['/a/hero.png', '/a/photo.jpg', '/a/photo.jpeg', '/a/anim.gif', '/a/banner.webp', '/a/LOGO.PNG']],
  ['svg', ['/a/logo.svg', '/a/logo.SVG']],
  ['csv', ['/a/metrics.csv', '/a/METRICS.CSV']],
  ['pdf', ['/a/spec.pdf', '/a/SPEC.PDF']],
  ['code', ['/a/index.ts', '/a/lib.rs', '/a/README.md', '/a/notes.txt', '/usr/local/bin/Makefile', '/a/archive.zip']],
])('opens %s files in their viewer', (kind, paths) => {
  expect(paths.map((path) => [path, pickViewerKind(path)])).toEqual(paths.map((path) => [path, kind]));
});

const image = (type: string) => () =>
  expect(screen.getByTestId('viewer-image').querySelector('img')).toHaveAttribute('src', `data:${type};base64,Zm9v`);
it.each<[path: string, base64: boolean, content: string, shown: () => void]>([
  ['photo.png', true, 'Zm9v', image('image/png')],
  ['/tmp/outside-the-project.JPG', true, 'Zm9v', image('image/jpeg')],
  ['spec.pdf', true, 'Zm9v', () => expect(screen.getByLabelText('PDF viewer')).toHaveAttribute('src', 'blob:file')],
  ['icon.svg', false, '<svg/>', () => expect(screen.getByAltText('SVG preview')).toHaveAttribute('src', 'blob:file')],
  ['data.csv', false, 'a,b\n1,2', () => expect(screen.getByRole('table')).toHaveTextContent('12')],
])('reads %s through the daemon (base64: %s) and shows it', async (path, base64, content, shown) => {
  getFileForView.mockResolvedValueOnce({ content, external: path.startsWith('/') });
  open(path);
  await screen.findByTestId('viewer-shell');
  expect(getFileForView).toHaveBeenCalledExactlyOnceWith(1, 'p1', path, 'c1', { base64 });
  shown();
});

it.each([
  ['chart.png', 'base64', 'Zm9v', image('image/png')],
  ['/data/scratch/c1/data.csv', undefined, 'a,b\n1,2', () => expect(screen.getByRole('table')).toHaveTextContent('12')],
])('reads %s of a chat without a project from its own folder', async (path, encoding, content, shown) => {
  projectId = null;
  noProject = true;
  getExternalFile.mockResolvedValueOnce(content);
  open(path);
  await screen.findByTestId('viewer-shell');
  expect(getExternalFile).toHaveBeenCalledExactlyOnceWith(1, path, encoding, 'c1');
  shown();
});

it('hands a code file to the caller’s editor unread, or says there is no preview', async () => {
  open('src/a.ts', (path) => `editor for ${path}`);
  expect(await screen.findByText('editor for src/a.ts')).toBeInTheDocument();
  open('archive.zip');
  expect(await screen.findByTestId('viewer-unsupported')).toBeInTheDocument();
  expect(getFileForView).not.toHaveBeenCalled();
});

it.each([
  ['picture', 'qa/after.png', 'viewer-shell-open'],
  ['PDF', 'qa/after.pdf', 'viewer-pdf-fallback'],
])(
  'says that a %s stayed with the chat after its worktree was deleted, and opens the copy',
  async (_kind, path, id) => {
    const keptAt = `/data/kept-files/c1/${path}`;
    useActiveBasesStore.setState({ bases: { projectPath: '/p', worktreePath: '/p/.wt/gone' } });
    getFileForView.mockResolvedValueOnce({ content: 'iVBORw0KGgo=', external: true, keptAt });
    const host = new FakeHostBridge();
    const openPath = vi.spyOn(host.fs, 'openPath').mockResolvedValue();
    const showItemInFolder = vi.spyOn(host.fs, 'showItemInFolder').mockResolvedValue();
    const user = userEvent.setup();
    render(
      <HostProvider host={host}>
        <ViewerRouter path={path} />
      </HostProvider>,
      { wrapper: TooltipProvider },
    );
    expect(await screen.findByText('Kept from the worktree')).toBeVisible();
    expect(screen.queryByText('qa')).toBeNull();
    for (const item of ['viewer-shell-reveal-finder', 'viewer-shell-copy-path', id]) {
      if (item.startsWith('viewer-shell')) await user.click(screen.getByTestId('viewer-menu'));
      await user.click(screen.getByTestId(item));
    }
    expect(showItemInFolder.mock.calls).toEqual([[keptAt]]);
    expect(openPath.mock.calls).toEqual([[keptAt]]);
    expect(await navigator.clipboard.readText()).toBe(keptAt);
  },
);

it('says why a file cannot be shown, without reading anything when no project is active', async () => {
  getFileForView.mockResolvedValueOnce({ content: null }).mockRejectedValueOnce(new Error('daemon says no'));
  render(<Toaster />);
  expect(await within(open('gone.png').container).findByText(/File not found or unreadable/)).toBeVisible();
  expect(await screen.findByText(/gone\.png/)).toBeVisible();
  expect(screen.getByTestId('toast-description')).toHaveTextContent('File not found or unreadable');
  expect(await within(open('denied.png').container).findByText(/daemon says no/)).toBeVisible();
  expect(await screen.findByText(/denied\.png/)).toBeVisible();
  getFileForView.mockClear();
  projectId = null;
  expect(await within(open('/abs/photo.png').container).findByText(/No project context for this file/)).toBeVisible();
  expect(getFileForView).not.toHaveBeenCalled();
});
