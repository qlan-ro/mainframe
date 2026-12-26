/** Signs the fixture account in and mounts a part of the hand-off over the fake network. */
import type { ReactNode } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useProjectsStore } from '@/store/projects';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { useCloudAccount } from '../../cloud/account';
import { reloadKnownWorkspaces } from '../../project-workers/known-workspaces';
import { bindLocalProject, refreshCloud } from '../../cloud/workspace';
import { acceptedOffers } from '../accepted-offers';
import { forgetHeld } from '../held-handoffs';
import { useMoves } from '../moves';
import { clearOffers, refreshOffers } from '../offers';
import { refusedDevices } from '../refused-devices';
import { fakeCloud } from './fake-cloud';
import { workerFetch, workerRoutes, type Routes } from './hand-off-fixtures';

type Cloud = ReturnType<typeof fakeCloud>;

export async function signIn(cloud: Cloud, routes: Routes = {}) {
  localStorage.clear();
  reloadKnownWorkspaces();
  clearOffers();
  forgetHeld();
  refusedDevices.clear();
  acceptedOffers.clear();
  useMoves.setState({ byChat: {} });
  const worker = workerFetch({ ...workerRoutes(), ...routes }, cloud.log);
  vi.stubGlobal('fetch', worker.fetch);
  const north = { id: 'p1', name: 'North', path: '~/projects/north' };
  useProjectsStore.setState({ projects: [north] as never, loading: false, listed: true });
  useCloudAccount.setState({ account: cloud.account });
  bindLocalProject(cloud.account, cloud.project, 'p1');
  await act(async () => {
    await refreshCloud();
    await refreshOffers(cloud.account, cloud.project.id);
  });
  return worker;
}

/** What goes along with the choice, once the one button can be pressed. */
export async function ready(to: string) {
  await waitFor(() => expect(screen.getByRole('button', { name: `Hand off to ${to}` })).toBeEnabled());
  return screen.getByTestId('hand-off-contents');
}

export const show = (node: ReactNode) =>
  render(
    <DaemonPortProvider port={0}>
      <TooltipProvider>{node}</TooltipProvider>
    </DaemonPortProvider>,
  );
