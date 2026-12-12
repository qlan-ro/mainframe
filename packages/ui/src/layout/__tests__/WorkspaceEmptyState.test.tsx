import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LaunchConfiguration } from '@qlan-ro/mainframe-types';
import { onSurfaceIntent } from '@/store/surface-intents';

const project = vi.hoisted(() => ({
  configs: [] as LaunchConfiguration[],
  recent: [] as { path: string; status: string }[],
  handleLaunch: vi.fn(),
}));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'proj-1', chatId: 'chat-1' }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/run/use-launch-actions', () => ({ useLaunchActions: () => project }));
vi.mock('@/features/files/use-recent-files', () => ({ useRecentFiles: () => project.recent }));

import { WorkspaceEmptyState } from '../WorkspaceEmptyState';

const receive = vi.fn();
let unsubscribe: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(project, { configs: [], recent: [] });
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
    expect(project.handleLaunch).toHaveBeenLastCalledWith(expect.objectContaining({ name }));
  }
});

it('drops the Recent section and says so when there are no changed files or launch configs', () => {
  render(<WorkspaceEmptyState />);
  expect(screen.queryByText('Recent')).toBeNull();
  expect(screen.getByText('No launch configs found.')).toBeInTheDocument();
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
