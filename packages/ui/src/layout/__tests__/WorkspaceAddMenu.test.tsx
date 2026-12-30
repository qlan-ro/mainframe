import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { LaunchConfiguration } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';

vi.mock('@/features/run/use-set-up-launch-configs', async (original) => ({
  ...(await original<object>()),
  useSetUpLaunchConfigs: () => vi.fn(),
}));
vi.mock('../use-reopen-workspace-tab', () => ({ useReopenWorkspaceTab: () => null }));

import { WorkspaceAddMenu } from '../WorkspaceAddMenu';

const config = (title: string, file: string) =>
  ({ name: title, source: { file, title, start: true } }) as LaunchConfiguration;

it('names the files the launches were found in', () => {
  const configs = [config('dev', 'package.json'), config('postgres', 'compose.yaml')];
  render(
    <WorkspaceAddMenu
      projectId="p1"
      configs={configs}
      configsState="ready"
      refetch={vi.fn()}
      scopeStatuses={{}}
      onLaunch={vi.fn()}
    />,
    { wrapper: TooltipProvider },
  );
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Open in workspace' }), { button: 0 });
  expect(screen.getByText('From package.json and compose.yaml')).toBeInTheDocument();
});
