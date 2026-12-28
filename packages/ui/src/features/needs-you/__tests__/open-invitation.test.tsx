import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useCloudAccount } from '../../cloud/account';
import { bindLocalProject } from '../../cloud/workspace';
import { ownerProject, pendingLink } from '../../cloud-team/__tests__/fixtures';
import { fake, share } from '../../my-work/__tests__/home-overview-harness';
import { useProjectSettings } from '../../projects/project-settings-store';
import { sentInvitations } from '../needs-you';
import { NeedsYouSection } from '../NeedsYouSection';

afterEach(() => useProjectSettings.getState().close());

it('opens the project before its Members page, which would not show over another project', async () => {
  await share({});
  bindLocalProject(useCloudAccount.getState().account!, ownerProject, 'desk');
  fake.openPage.mockResolvedValueOnce(true);
  render(
    <DaemonPortProvider port={42231}>
      <TooltipProvider>
        <NeedsYouSection items={sentInvitations(ownerProject, [pendingLink], 0)} acrossProjects />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: /invitation link is unused/ }));
  expect(fake.openPage).toHaveBeenCalledExactlyOnceWith('desk', expect.any(Function));
  await waitFor(() => expect(useProjectSettings.getState()).toMatchObject({ projectId: 'desk', tab: 'members' }));
});
