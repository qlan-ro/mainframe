import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { WORK_DIR } from '../../isolation.mts';
import { escape, openSession, parkPointer, seedWorkbench, stub, stubUsage } from '../../seed.mts';
import { settled } from '../../settled.mts';
import type { CaptureArea, CaptureContext, CaptureState } from '../../types.mts';

type Page = CaptureContext['page'];
const click = (p: Page, id: string) => p.getByTestId(id).click();
const popover = async (p: Page) => {
  await click(p, 'composer-branch');
  await p.getByTestId('git-branch-list').waitFor();
};
function shot(id: string, caption: string, show: (p: Page) => Promise<void>): CaptureState {
  return { id: 'branch-' + id, caption, setup: ({ page }) => show(page) };
}
async function seed({ page }: CaptureContext) {
  const { chats } = await seedWorkbench(page);
  const cwd = join(WORK_DIR, 'projects', 'atlas-web');
  for (const name of ['release', 'fix/login', 'fix/sidebar', 'feature/limits']) {
    execFileSync('git', ['branch', name], { cwd });
  }
  execFileSync('git', ['worktree', 'add', '-q', join(cwd, '.worktrees', 'limits'), 'feature/limits'], { cwd });
  await openSession(page, chats.at(-1)!);
  await page.getByTestId('composer-branch').waitFor();
}
const states = [
  shot('row-hover', 'Current branch', (p) => p.getByTestId('composer-branch').hover()),
  shot('popover', 'Branches', async (p) => {
    await popover(p);
    await settled(p);
    await p.getByTestId('git-branch-search').focus();
  }),
  shot('search', 'Find a branch', (p) => p.getByTestId('git-branch-search').fill('fix')),
  shot('sections', 'All local branches', async (p) => {
    await p.getByTestId('git-branch-search').fill('');
    await parkPointer(p);
  }),
  shot('submenu', 'Branch actions', (p) => click(p, 'git-branch-actions-release')),
  shot('submenu-worktree', 'Branch in another worktree', async (p) => {
    await p.keyboard.press('ArrowLeft');
    if (!(await p.getByTestId('git-branch-list').isVisible())) await popover(p);
    await click(p, 'git-branch-actions-feature/limits');
  }),
  shot('popover-worktree', 'Find the linked worktree', async (p) => {
    await p.keyboard.press('ArrowLeft');
    if (!(await p.getByTestId('git-branch-list').isVisible())) await popover(p);
    await p.getByTestId('git-branch-search').fill('limits');
  }),
  shot('new-dialog', 'Create a branch', (p) => click(p, 'git-new-branch')),
  shot('rename-dialog', 'Rename a branch', async (p) => {
    await escape(p);
    await popover(p);
    await click(p, 'git-branch-actions-release');
    await click(p, 'git-submenu-rename');
  }),
  shot('merge-preview', 'Check for conflicts before merging release', async (p) => {
    await escape(p);
    await popover(p);
    await click(p, 'git-branch-actions-release');
    await p.route('**/git/preview-merge', (route) =>
      route.fulfill({
        json: { success: true, data: [{ path: 'index.ts', status: 'UU' }] },
        headers: { 'access-control-allow-origin': '*' },
      }),
    );
    await click(p, 'git-submenu-merge');
    await p.getByTestId('git-merge-preview').waitFor();
    await parkPointer(p);
  }),
  shot('conflict', 'Resolve conflicts', async (p) => {
    await escape(p);
    await stub(p, /\/git\/status(\?|$)/, { files: [{ path: 'index.ts', status: 'UU', staged: false }] });
    await click(p, 'composer-branch');
    await p.getByTestId('git-conflict-view').waitFor();
  }),
];
export function addBranch(area: CaptureArea) {
  const file = 'Workspace-Branch';
  area.boards.push({ file, title: 'Workspace · Git branches', width: 3072 });
  area.groups.push({ board: file, before: stubUsage, seed, states });
}
