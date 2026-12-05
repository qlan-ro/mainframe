import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fail, openTab, parkPointer, seedWorkbench, stubUsage, WORKSPACE_FILES } from '../../seed.mts';
import { WORK_DIR } from '../../isolation.mts';
import type { CaptureArea } from '../../types.mts';

export const groups: CaptureArea['groups'] = [
  {
    board: 'Workspace-Review',
    before: stubUsage,
    seed: async ({ page }) => {
      const { chats } = await seedWorkbench(page, WORKSPACE_FILES);
      const project = path.join(WORK_DIR, 'projects', 'atlas-web');
      writeFileSync(
        path.join(project, 'quota.rs'),
        'pub fn percent(now: u64, resets: u64) -> u8 {\n    if now >= resets {\n        return 0;\n    }\n    42\n}\n',
      );
      writeFileSync(path.join(project, 'notes.md'), '# Notes\n\nCheck the weekly reset.\n');
      await openTab(page, chats.at(-1)!);
    },
    states: [
      {
        id: 'review',
        caption: '**Review changes** (⌘⇧R).',
        setup: async ({ page }) => {
          await page.keyboard.press('ControlOrMeta+Shift+R');
          await page.getByRole('dialog').getByText('quota.rs').first().waitFor();
          await parkPointer(page);
        },
        wait: 1_500,
      },
    ],
  },
  {
    board: 'Workspace-ReviewError',
    before: async (page) => {
      await stubUsage(page);
      await fail(page, /\/git\/status(\?|$)/, 'not a git repository');
    },
    seed: async ({ page }) => {
      await seedWorkbench(page);
    },
    states: [
      {
        id: 'review-load-error',
        caption: '**Review could not read the repository.**',
        setup: async ({ page }) => {
          await page.keyboard.press('ControlOrMeta+Shift+R');
          await page.getByTestId('review-load-error').waitFor();
        },
        wait: 800,
      },
    ],
  },
];
