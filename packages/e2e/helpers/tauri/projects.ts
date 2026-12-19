import { expect, type Page } from '@playwright/test';
import { daemonFetch } from '../../fixtures/daemon.js';
import { waitForDialogScrimsGone } from './menus.js';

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

/** Open the name-first CreateProjectDialog from the Projects header "+" or the filter's "+". */
export async function openCreateProjectDialog(page: Page, from: 'header' | 'filter' = 'header'): Promise<void> {
  await waitForDialogScrimsGone(page);
  if (from === 'filter') {
    await openProjectFilter(page);
    await page.getByTestId('sessions-scope-add').click();
  } else {
    await page.getByTestId('project-add').click();
  }
  await expect(page.getByTestId('project-name')).toBeVisible({ timeout: 10_000 });
}

export async function cancelCreateProjectDialog(page: Page): Promise<void> {
  await page.getByTestId('project-cancel').click();
  await expect(page.getByTestId('project-name')).toHaveCount(0, { timeout: 5_000 });
}

/** Open the Projects header filter, the Chats sidebar's only project scope strip. */
export async function openProjectFilter(page: Page): Promise<void> {
  await page.getByTestId('project-filter').click();
  await expect(page.getByTestId('sessions-scope-strip')).toBeVisible({ timeout: 5_000 });
}
