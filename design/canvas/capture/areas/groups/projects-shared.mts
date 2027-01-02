import { openChats, openView } from '../../../../../packages/e2e/helpers/tauri/navigation.js';
import { openProjectPage } from '../../../../../packages/e2e/helpers/tauri/pages.js';
import { useMockByDefault } from '../../../../../packages/e2e/helpers/tauri/setup.js';
import { signInWithSharedProject } from '../../cloud-seed.mts';
import { parkPointer, seedWorkbench, stubUsage } from '../../seed.mts';
import type { CaptureArea } from '../../types.mts';

const shares = '**/v1/projects/*/shares';

export function addShared(area: CaptureArea) {
  area.boards.push({
    file: 'Projects-Shared',
    title: 'A shared project',
    subtitle: 'Signing in, the project’s page with a teammate’s work, its members, and team tasks.',
    width: 3072,
  });
  area.groups.push({
    board: 'Projects-Shared',
    before: stubUsage,
    seed: async ({ page, vars }) => {
      await useMockByDefault();
      vars.ledger = (await seedWorkbench(page)).ledger;
      await signInWithSharedProject(page, vars.ledger, 'ledger-api');
      await page.route(shares, (route) =>
        route.fulfill({
          status: 503,
          json: { error: 'Service unavailable' },
          headers: { 'access-control-allow-origin': '*' },
        }),
      );
      await page.getByText('BRXK-7MTP').waitFor();
    },
    states: [
      { id: 'sign-in', caption: '**Sign in.** The browser confirms a short code.', wait: 300 },
      {
        id: 'shares-failed',
        caption: '**Shared sessions.** Retry a failed load in the section where the list belongs.',
        setup: async ({ page, vars }) => {
          await page.getByTestId('cloud-sign-out').waitFor();
          await openChats(page);
          await openProjectPage(page, vars.ledger!);
          await page.getByTestId('shared-sessions-retry').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'overview',
        caption: '**Overview of a shared project.** Team tasks, sessions you share and what teammates did.',
        setup: async ({ page }) => {
          await page.unroute(shares);
          await page.getByTestId('shared-sessions-retry').click();
          await page.getByTestId('shared-session-row-release').waitFor();
          await page.getByText('Agree on the refund wording').first().waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'members',
        caption: '**Members.** The owner invites people and manages who stays.',
        setup: async ({ page }) => {
          await page.getByTestId('chat-header-project-settings').click();
          await page.getByTestId('project-settings-members').click();
          await page.getByTestId('cloud-team-member-mem-olivia').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'leave',
        caption: '**Leave a project.** Choose the next owner and check which drafts you will lose.',
        setup: async ({ page }) => {
          await page.getByTestId('cloud-team-self').click();
          await page.getByTestId('cloud-team-leave').click();
          await page.getByTestId('cloud-team-action-dialog').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'delete',
        caption: '**Delete a shared project.** What everyone loses and what stays on disk.',
        setup: async ({ page }) => {
          await page.getByTestId('cloud-team-action-cancel').click();
          await page.getByTestId('project-settings-general').click();
          await page.getByTestId('cloud-team-delete-project').click();
          await page.getByTestId('cloud-team-action-dialog').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'tasks',
        caption: '**Team tasks.** They stand beside your own on the Tasks board.',
        setup: async ({ page }) => {
          await page.getByTestId('cloud-team-action-cancel').click();
          await page.getByTestId('project-settings-back').click();
          await openView(page, 'tasks');
          await page.getByTestId('tasks-board').getByText('Agree on the refund wording').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'task',
        caption: '**A team task.** Status, assignee and comments, saved for everyone.',
        setup: async ({ page }) => {
          await page.getByTestId('tasks-board').getByText('Test transfers with').click();
          await page.getByTestId('cloud-issues-comments').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
    ],
  });
}
