import { execFileSync } from 'node:child_process';
import { writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { WORK_DIR } from '../../isolation.mts';
import { openSession, openWorkspaceFiles, parkPointer, seedWorkbench, stub, stubUsage } from '../../seed.mts';
import type { CaptureArea, CaptureContext, CaptureState } from '../../types.mts';
import { addFlow } from './navigation.mts';
import { VIEWER_FILES } from './workspace-seed.mts';

type Page = CaptureContext['page'];
const root = join(WORK_DIR, 'projects', 'atlas-web');
const tabs = '[data-testid^="workspace-tab-"][role=tab]';
const links = {
  '[data-testid=workspace-files-open][aria-pressed=false]': 'files',
  '[data-testid=workspace-files-open][aria-pressed=true]': 'editor',
  '[data-testid=session-panel-toggle]': 'panel',
  '[data-testid=composer-changes]': 'review',
  '[data-testid=review-close]': 'editor',
  [' :nth-child(1 of ' + tabs + ')']: 'console',
  [' :nth-child(2 of ' + tabs + ')']: 'preview',
  [' :nth-child(3 of ' + tabs + ')']: 'editor',
};
async function seed({ page }: CaptureContext) {
  const { chats } = await seedWorkbench(page, {
    ...VIEWER_FILES,
    '.mainframe/launch.json': JSON.stringify({
      version: '1.0',
      configurations: [
        { name: 'worker', runtimeExecutable: 'sh', runtimeArgs: ['-c', 'echo listening on 8080; sleep 600'] },
      ],
    }),
  });
  writeFileSync(join(root, 'index.ts'), 'export const greeting = "hello";\nexport const farewell = "bye";\n');
  await openSession(page, chats.at(-1)!);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByTestId('composer-changes').waitFor();
  await page.getByTestId('surface-rail-workspace').click();
  await page.getByTestId('workspace-picker-launch-worker').click();
  await page.locator('[data-testid^="workspace-tab-stop-"]').waitFor();
  await openWorkspaceFiles(page, ['quota.md', 'UsageCapsule.tsx']);
}
async function review(page: Page) {
  await page.keyboard.press('Meta+Shift+R');
  await page.getByTestId('review-file-row-index.ts').click();
  await page.getByTestId('editor-diff').waitFor();
}
function state(id: string, show: (p: Page) => Promise<void>, actions = links as Record<string, string>): CaptureState {
  return {
    id,
    links: actions,
    wait: 900,
    setup: async ({ page }) => {
      await show(page);
      await parkPointer(page);
    },
  };
}
const views = [
  state('editor', async (p) => p.locator(tabs).nth(2).waitFor()),
  state('preview', async (p) => {
    await p.locator(tabs).nth(1).click();
    await p.getByTestId('markdown-preview').waitFor();
  }),
  state('console', async (p) =>
    p
      .locator(tabs)
      .first()
      .click({ position: { x: 14, y: 14 } }),
  ),
  state('files', async (p) => {
    await p.locator(tabs).nth(2).click();
    await p.getByTestId('workspace-files-open').click();
  }),
  state(
    'panel',
    async (p) => {
      await p.getByTestId('workspace-files-open').click();
      await p.getByTestId('session-panel-toggle').click();
      await p.getByTestId('session-panel-overlay').waitFor();
    },
    { ...links, '[data-testid=session-panel-toggle]': 'editor' },
  ),
  state('review', async (p) => {
    await p.keyboard.press('Escape');
    await review(p);
  }),
];
const scopes = {
  '[data-testid=review-scope-session]': 'session',
  '[data-testid=review-scope-branch]': 'branchEmpty',
  '[data-testid=review-scope-uncommitted]': 'modified',
};
const files = {
  ...scopes,
  '[data-testid="review-file-row-index.ts"]': 'modified',
  '[data-testid="review-file-row-quota.rs"]': 'deleted',
  '[data-testid="review-file-row-notes.md"]': 'added',
};
const commentLine = '[data-testid=editor-diff] .cm-merge-b .cm-content > .cm-changedLine:nth-child(2 of .cm-line)';
async function changes({ page }: CaptureContext, branch = false) {
  const { chats } = await seedWorkbench(page, VIEWER_FILES);
  if (branch) {
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.email=capture@mainframe.test', '-c', 'user.name=Capture', ...args], {
        cwd: root,
      });
    git('checkout', '-qb', 'feature/quota');
    writeFileSync(join(root, 'use-quota.ts'), 'export const useQuota = () => ({ percent: 64 });\n');
    git('commit', '-qam', 'Refresh usage');
  }
  unlinkSync(join(root, 'quota.rs'));
  await stub(page, /\/git\/diff\?file=quota\.rs&/, { original: VIEWER_FILES['quota.rs'], modified: '' });
  writeFileSync(join(root, 'notes.md'), '# Notes\n\nCheck the weekly reset.\n');
  writeFileSync(join(root, 'index.ts'), 'export const greeting = "hello";\nexport const farewell = "bye";\n');
  await openSession(page, chats.at(-1)!);
  await review(page);
}
const reviews = [
  state('modified', async (p) => p.locator(commentLine).waitFor(), { ...files, [commentLine]: 'comment' }),
  state('deleted', async (p) => p.getByTestId('review-file-row-quota.rs').click(), files),
  state('added', async (p) => p.getByTestId('review-file-row-notes.md').click(), files),
  state(
    'comment',
    async (p) => {
      await p.getByTestId('review-file-row-index.ts').click();
      await p.getByTestId('review-modal').locator('.cm-comment-gutter-add').nth(1).click();
      await p.getByTestId('editor-comment-widget-input').fill('Should we use a template literal here?');
    },
    files,
  ),
  state('session', async (p) => p.getByTestId('review-scope-session').click(), scopes),
  state('branchEmpty', async (p) => p.getByTestId('review-scope-branch').click(), scopes),
  state(
    'rebase',
    async (p) => {
      const listed = [{ path: 'index.ts', status: 'M', staged: false }];
      await stub(p, /\/git\/status(\?|$)/, { files: listed, treeState: 'rebase', activeOperation: 'rebase' });
      await p.getByTestId('review-scope-uncommitted').click();
      await p.getByTestId('review-commit-hint').waitFor();
    },
    scopes,
  ),
];
export function addWorkspaceFlows(area: CaptureArea) {
  addFlow(area, 'Workspace-Flow', 'Workspace navigation', seed, views);
  addFlow(area, 'Workspace-ReviewStates', 'Review changes', changes, reviews);
  const compare = {
    '[data-testid=review-scope-session]': 'wtSession',
    '[data-testid=review-scope-branch]': 'wtBranch',
    '[data-testid=review-scope-uncommitted]': 'wtUncommitted',
  };
  area.groups.push({
    board: 'Workspace-ReviewStates',
    before: stubUsage,
    seed: (ctx) => changes(ctx, true),
    states: [
      state('wtBranch', async (p) => p.getByTestId('review-scope-branch').click(), compare),
      state('wtUncommitted', async (p) => p.getByTestId('review-scope-uncommitted').click(), compare),
      state('wtSession', async (p) => p.getByTestId('review-scope-session').click(), compare),
    ],
  });
}
