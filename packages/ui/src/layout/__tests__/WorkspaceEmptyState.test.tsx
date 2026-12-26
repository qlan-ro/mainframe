import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LaunchConfiguration, LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { onSurfaceIntent } from '@/store/surface-intents';

const project = vi.hoisted(() => ({
  configs: [] as LaunchConfiguration[],
  recent: [] as { path: string; status: string }[],
  configsState: 'ready',
  scopeStatuses: {} as Record<string, LaunchProcessStatus>,
  handleActivate: vi.fn(),
  handleStop: vi.fn(),
}));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'proj-1', chatId: 'chat-1' }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/run/use-launch-actions', () => ({ useLaunchActions: () => project }));
vi.mock('@/features/files/use-recent-files', () => ({ useRecentFiles: () => project.recent }));

const setUp = vi.hoisted(() => vi.fn());
vi.mock('@/features/run/use-set-up-launch-configs', async (original) => ({
  ...(await original<object>()),
  useSetUpLaunchConfigs: () => setUp,
}));

import { TooltipProvider } from '@/components/ui/tooltip';
import { WorkspaceEmptyState } from '../WorkspaceEmptyState';

const receive = vi.fn();
let unsubscribe: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(project, { configs: [], configsState: 'ready', scopeStatuses: {}, recent: [] });
  unsubscribe = onSurfaceIntent(receive);
});
afterEach(() => unsubscribe());

const row = (name: string) => screen.getByTestId(`workspace-picker-${name}`);

it('opens what each row names', () => {
  project.recent = [
    { path: 'src/a.ts', status: 'M' },
    { path: 'src/b.ts', status: 'A' },
  ];
  project.configs = [{ name: 'dev', preview: true }, { name: 'worker' }] as LaunchConfiguration[];
  render(<WorkspaceEmptyState />);
  expect(screen.getByText('Recent')).toBeInTheDocument();
  for (const [name, intent] of [
    ['search-files', { type: 'open-file-picker' }],
    ['view-changes', { type: 'open-review' }],
    ['new-terminal', { type: 'new-terminal' }],
    ['recent-src/a.ts', { type: 'open-file', path: 'src/a.ts' }],
    ['recent-src/b.ts', { type: 'open-file', path: 'src/b.ts' }],
  ] as const) {
    fireEvent.click(row(name));
    expect(receive, name).toHaveBeenLastCalledWith(intent);
  }
  for (const name of ['dev', 'worker']) {
    fireEvent.click(row(`launch-${name}`));
    expect(project.handleActivate).toHaveBeenLastCalledWith(expect.objectContaining({ name }));
  }
});

it('marks a live launch config and stops it from its own button', () => {
  project.configs = [{ name: 'dev', preview: true }, { name: 'worker' }] as LaunchConfiguration[];
  project.scopeStatuses = { worker: 'running' };
  render(<WorkspaceEmptyState />, { wrapper: TooltipProvider });
  expect(row('launch-dev')).toHaveTextContent('devpreview');
  expect(row('launch-worker')).toHaveTextContent('workerrunning');
  fireEvent.click(screen.getByRole('button', { name: /^Stop / }));
  expect(project.handleStop).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'worker' }));
  expect(project.handleActivate).not.toHaveBeenCalled();
});

it('drops the Recent section with no changed files, and offers to set up launch configs once it knows there are none', () => {
  project.configsState = 'loading';
  const app = render(<WorkspaceEmptyState />);
  expect(screen.queryByText('Recent')).toBeNull();
  expect(screen.queryByText('Set up launch configurations')).toBeNull();
  project.configsState = 'ready';
  app.unmount();
  render(<WorkspaceEmptyState />);
  fireEvent.click(screen.getByRole('button', { name: 'Set up launch configurations' }));
  expect(setUp).toHaveBeenCalledOnce();
});

it('Open URL… takes a web address only, marks anything else until it is edited, and Escape leaves', () => {
  render(<WorkspaceEmptyState />);
  const openEntry = () => {
    fireEvent.click(row('open-url'));
    expect(screen.queryByTestId('workspace-picker-open-url')).toBeNull();
    return screen.getByTestId('workspace-url-entry-input');
  };
  const entry = openEntry();
  for (const draft of ['', '   ', 'not a url', 'file:///etc/passwd', 'javascript:alert(1)']) {
    fireEvent.change(entry, { target: { value: draft } });
    expect(entry, draft).toHaveAttribute('aria-invalid', 'false');
    fireEvent.keyDown(entry, { key: 'Enter' });
    expect(entry, draft).toHaveAttribute('aria-invalid', 'true');
  }
  fireEvent.change(entry, { target: { value: 'localhost:5173' } });
  fireEvent.keyDown(entry, { key: 'Escape' });
  expect(row('open-url')).toBeInTheDocument();
  expect(receive).not.toHaveBeenCalled();

  const again = openEntry();
  fireEvent.change(again, { target: { value: 'localhost:5173' } });
  fireEvent.keyDown(again, { key: 'Enter' });
  expect(receive.mock.calls).toEqual([[{ type: 'open-url-tab', url: 'http://localhost:5173/', paneId: undefined }]]);
  expect(row('open-url')).toBeInTheDocument();
});

it('Open URL… keeps its draft when the window loses the focus, and closes when the focus moves in the window', () => {
  const windowFocus = vi.spyOn(document, 'hasFocus');
  render(<WorkspaceEmptyState />);
  fireEvent.click(row('open-url'));
  const entry = screen.getByTestId('workspace-url-entry-input');
  fireEvent.change(entry, { target: { value: 'localhost:30' } });
  windowFocus.mockReturnValue(false);
  fireEvent.blur(entry);
  expect(screen.getByTestId('workspace-url-entry-input')).toHaveValue('localhost:30');
  windowFocus.mockReturnValue(true);
  fireEvent.blur(entry);
  expect(screen.queryByTestId('workspace-url-entry-input')).toBeNull();
  windowFocus.mockRestore();
});
