import { expect, type Page } from '@playwright/test';
import { daemonFetch } from '../../fixtures/daemon.js';
import { closeMenus, waitForDialogScrimsGone } from './menus.js';

export interface ListedProject {
  id: string;
  name: string;
  path: string;
}

export async function listTauriProjects(): Promise<ListedProject[]> {
  const res = await daemonFetch('/api/projects');
  const body = (await res.json()) as { data?: ListedProject[] };
  return body.data ?? [];
}

export async function tauriProjectFolders(id: string): Promise<string[]> {
  const res = await daemonFetch(`/api/projects/${encodeURIComponent(id)}/folders`);
  const body = (await res.json()) as { data?: string[] };
  return body.data ?? [];
}

/** Lists a project's chats in the sidebar. A project starts folded and then lists only the ones that want attention. Without a session it has no arrow. */
export async function unfoldProject(page: Page, projectId: string): Promise<void> {
  const fold = page.getByTestId(`project-fold-${projectId}`);
  await expect(fold).toBeAttached({ timeout: 12_000 });
  // By keyboard: the list reorders as sessions arrive, and a click could land on another project.
  if ((await fold.getAttribute('aria-expanded')) === 'false') await fold.press('Enter');
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
}

/** Open the name-first CreateProjectDialog from the Projects line's "+". */
export async function openCreateProjectDialog(page: Page): Promise<void> {
  await waitForDialogScrimsGone(page);
  await page.getByTestId('project-add').click();
  await expect(page.getByTestId('project-name')).toBeVisible({ timeout: 10_000 });
}

export async function cancelCreateProjectDialog(page: Page): Promise<void> {
  await page.getByTestId('project-cancel').click();
  await expect(page.getByTestId('project-name')).toHaveCount(0, { timeout: 5_000 });
}

/** Open the one control for what the sidebar shows: projects, session filters, order, archived and imported ones. */
export async function openViewMenu(page: Page): Promise<void> {
  await closeMenus(page);
  await page.getByTestId('sidebar-view').click();
  await expect(page.getByTestId('sidebar-view-menu')).toBeVisible();
}

/** Leave one project in the sidebar. */
export async function showOnlyProject(page: Page, projectId: string): Promise<void> {
  await openViewMenu(page);
  await page.getByTestId('sidebar-view-hide-all').click();
  await page.getByTestId(`sidebar-view-project-${projectId}`).click();
  await closeMenus(page);
  await expectOnlyProjectShown(page, projectId);
}

export async function expectOnlyProjectShown(page: Page, projectId: string): Promise<void> {
  await expect(page.getByTestId('sidebar-projects-tally')).toHaveText(/^1 of /);
  await expect(page.getByTestId(`project-home-${projectId}`)).toBeVisible();
}
