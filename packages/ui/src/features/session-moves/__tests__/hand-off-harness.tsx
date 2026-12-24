/** Signs the fixture account in and mounts a part of the hand-off over the fake network. */
import type { ReactNode } from 'react';
import { act, render } from '@testing-library/react';
import { vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useProjectsStore } from '@/store/projects';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { useCloudAccount } from '../../cloud/account';
import { reloadKnownWorkspaces } from '../../project-workers/known-workspaces';
import { bindLocalProject, refreshCloud } from '../../cloud/workspace';
import { acceptedOffers } from '../accepted-offers';
import { forgetHeld } from '../held-handoffs';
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

export const show = (node: ReactNode) =>
  render(
    <DaemonPortProvider port={0}>
      <TooltipProvider>{node}</TooltipProvider>
    </DaemonPortProvider>,
  );
