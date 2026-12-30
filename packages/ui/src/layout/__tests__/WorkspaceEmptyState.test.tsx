import { fireEvent, render, screen, within } from '@testing-library/react';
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
  configsFailure: undefined as string | undefined,
  refetch: vi.fn(),
}));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'proj-1', chatId: 'chat-1' }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
  useKnownDaemonPort: () => 31415,
}));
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
  Object.assign(project, {
    configs: [],
    configsState: 'ready',
    configsFailure: undefined,
    scopeStatuses: {},
    recent: [],
  });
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
  expect(screen.queryByText(/^From /)).toBeNull();
  expect(screen.getByText('2 changed files')).toBeInTheDocument();
  for (const [name, intent] of [
    ['open-url', { type: 'open-url-tab' }],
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

it('names the files the launches were found in', () => {
  project.configs = [
    { name: 'dev', source: { file: 'package.json', title: 'dev', start: true } },
    { name: 'postgres', source: { file: 'compose.yaml', title: 'postgres', start: true } },
  ] as LaunchConfiguration[];
  render(<WorkspaceEmptyState />);
  expect(screen.getByText('From package.json and compose.yaml')).toBeInTheDocument();
});

it('marks a live launch config and stops it from its own button', () => {
  project.configs = [{ name: 'dev', preview: true }, { name: 'worker' }] as LaunchConfiguration[];
  project.scopeStatuses = { dev: 'failed', worker: 'running' };
  render(<WorkspaceEmptyState />, { wrapper: TooltipProvider });
  expect(row('launch-dev')).toHaveTextContent('devFailed');
  expect(within(row('launch-worker')).getByLabelText('Working')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /^Stop / }));
  expect(project.handleStop).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'worker' }));
  expect(project.handleActivate).not.toHaveBeenCalled();
});

it('drops the changed files section with no changed files, and offers to set up launch configs once it knows there are none', () => {
  project.configsState = 'loading';
  const app = render(<WorkspaceEmptyState />);
  expect(screen.queryByText(/changed files/)).toBeNull();
  expect(screen.queryByText('Set up launch configurations')).toBeNull();
  project.configsState = 'ready';
  app.unmount();
  render(<WorkspaceEmptyState />);
  fireEvent.click(screen.getByRole('button', { name: 'Set up launch configurations' }));
  expect(setUp).toHaveBeenCalledOnce();
});

it.each([
  ['alone', []],
  ['under one that still runs', [{ name: 'dev' }] as LaunchConfiguration[]],
])('says why the launch configs could not be loaded, %s, and tries again', (_name, configs) => {
  Object.assign(project, { configs, configsState: 'failed', configsFailure: 'launch.json is not valid JSON' });
  render(<WorkspaceEmptyState />);
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load · launch.json is not valid JSON');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(project.refetch).toHaveBeenCalledOnce();
});
