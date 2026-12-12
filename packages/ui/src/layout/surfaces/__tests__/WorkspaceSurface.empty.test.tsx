import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useLayoutStore } from '@/store/layout';
import { WorkspaceSurface } from '../WorkspaceSurface';

vi.mock('@/features/terminal/TerminalInstance', () => ({ TerminalInstance: () => null }));
vi.mock('@/features/preview/PreviewInstance', () => ({ PreviewInstance: () => null }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({}) }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/run/use-launch-actions', () => ({
  useLaunchActions: () => ({ configs: [], scopeStatuses: {}, selectedConfigName: null }),
}));

it('shows the empty-state card and no tab strip while the workspace has no tabs', () => {
  useLayoutStore.setState({ run: null });
  render(<WorkspaceSurface />, { wrapper: TooltipProvider });
  expect(screen.getByTestId('workspace-empty-state')).toBeInTheDocument();
  expect(screen.queryByRole('tablist')).toBeNull();
});
