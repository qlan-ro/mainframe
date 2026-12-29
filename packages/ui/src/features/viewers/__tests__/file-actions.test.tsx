/**
 * The actions a file view offers on its file. `UnsupportedViewer` sits in the
 * shell every viewer shares, so one render holds both native actions (Reveal in
 * Finder, Open externally) and both ways to reveal the file in the tree.
 */
import { render as rtlRender, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { HostProvider } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { onSurfaceIntent } from '@/store/surface-intents';
import { UnsupportedViewer } from '../UnsupportedViewer';

let daemonIsLocal = true;
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => daemonIsLocal }));

vi.mock('@/features/workspace-tab/CommentsButton', () => ({ CommentsButton: () => null }));

const openPath = vi.fn();
const showItemInFolder = vi.fn();

function render(path: string) {
  const host = new FakeHostBridge();
  Object.assign(host.fs, { openPath, showItemInFolder });
  rtlRender(
    <HostProvider host={host}>
      <UnsupportedViewer path={path} />
    </HostProvider>,
    { wrapper: TooltipProvider },
  );
}

beforeEach(() => {
  openPath.mockReset().mockResolvedValue(undefined);
  showItemInFolder.mockReset().mockResolvedValue(undefined);
});

const PROJECT = { projectPath: '/home/proj' };
const WORKTREE = { ...PROJECT, worktreePath: '/home/proj/.wt/a' };
it.each([
  ['an absolute path as it is', true, PROJECT, '/elsewhere/a.zip', '/elsewhere/a.zip'],
  ['a literal backslash', true, PROJECT, 'a\\b.zip', '/home/proj/a\\b.zip'],
  ['a relative path against the project', true, PROJECT, 'src/a.zip', '/home/proj/src/a.zip'],
  ['a relative path against the worktree first', true, WORKTREE, 'src/a.zip', '/home/proj/.wt/a/src/a.zip'],
  ['nothing for a relative path with no known base', true, {}, 'src/a.zip', null],
  ['nothing on a remote daemon', false, PROJECT, '/home/proj/a.zip', null],
])('opens and reveals natively %s', async (_name, local, bases, path, absolute) => {
  daemonIsLocal = local;
  useActiveBasesStore.setState({ bases });
  render(path);
  for (const [testId, action] of [
    ['viewer-unsupported-open', openPath],
    ['viewer-shell-reveal-finder', showItemInFolder],
  ] as const) {
    if (testId === 'viewer-shell-reveal-finder') await userEvent.click(screen.getByTestId('viewer-menu'));
    const button = screen.getByTestId(testId);
    expect(button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true', testId).toBe(
      absolute === null,
    );
    await userEvent.click(button);
    expect(action.mock.calls, testId).toEqual(absolute === null ? [] : [[absolute]]);
  }
});

it('names the file it cannot preview, and reveals it in the tree from the card and from the header', async () => {
  const intents = vi.fn();
  const unsubscribe = onSurfaceIntent(intents);
  render('/a/archive.zip');
  expect(screen.getByText('No preview available')).toBeInTheDocument();
  expect(screen.getByText(/can't render/i)).toHaveTextContent('archive.zip');

  await userEvent.click(screen.getByTestId('viewer-unsupported-reveal'));
  await userEvent.click(screen.getByTestId('viewer-menu'));
  await userEvent.click(screen.getByTestId('viewer-shell-reveal'));
  unsubscribe();
  const reveal = { type: 'reveal-file', resolved: true, path: '/a/archive.zip' };
  expect(intents.mock.calls).toEqual([[reveal], [reveal]]);
});
