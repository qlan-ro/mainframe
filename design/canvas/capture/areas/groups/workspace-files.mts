import { showFiles } from '../../../../../packages/e2e/helpers/tauri/page-objects.js';
import {
  escape,
  openSession,
  openWorkspaceFiles,
  parkPointer,
  seedWorkbench,
  stubUsage,
  stub,
  WORKSPACE_FILES,
} from '../../seed.mts';
import { htmlFiles, htmlStates } from './workspace-html.mts';
import { TAB_FILES, VIEWER_FILES, talkedSession, fileBesideTree } from './workspace-seed.mts';
import type { CaptureArea } from '../../types.mts';

export const groups: CaptureArea['groups'] = [
  {
    board: 'Chat-SideChat',
    launch: { recordingKey: 'messaging' },
    before: stubUsage,
    seed: async (ctx) => {
      await talkedSession(ctx, 'What is 2 + 2? Reply with just the number.', 'Where is greeting defined?');
    },
    states: [
      {
        id: 'side-chat-tab',
        caption:
          '**Side chat, in its tab.** The header’s side-chat button opens it, and takes the tab away again while it is in front.',
        setup: async ({ page, vars }) => {
          await page.getByTestId(`side-chat-toggle-${vars['chat']}`).click();
          await page.locator('[data-testid^="workspace-actions-chat-"]').waitFor();
          await parkPointer(page);
        },
        wait: 900,
      },
      { id: 'side-chat-dark', caption: '**Dark.**', crop: [860, 0, 580, 900], theme: 'dark' },
      {
        id: 'side-chat-discard',
        caption: '**Discard asks first.** It is the only action that deletes the side chat.',
        setup: async ({ page }) => {
          await page.locator('[data-testid^="workspace-actions-chat-"]').click();
          await page.locator('[data-testid^="side-chat-discard-"]').click();
          await page.getByTestId('side-chat-discard-dialog').waitFor();
        },
        wait: 600,
      },
      {
        id: 'side-chat-hidden',
        caption: '**Tab closed.** The side chat, and a message typed but not sent, are kept; the button stays blue.',
        crop: [317, 48, 1123, 180],
        setup: async ({ page, vars }) => {
          await page.getByTestId('side-chat-discard-dialog').getByRole('button', { name: 'Cancel' }).click();
          await page.getByTestId(`side-chat-toggle-${vars['chat']}`).click();
          await page.getByTestId('workspace-surface').waitFor({ state: 'detached' });
          await parkPointer(page);
        },
        wait: 900,
      },
    ],
  },
  {
    board: 'Workspace-Files',
    before: stubUsage,
    seed: async ({ page }) => {
      const { chats } = await seedWorkbench(page, VIEWER_FILES);
      await openSession(page, chats.at(-1)!);
      await fileBesideTree(page, 'UsageCapsule.tsx');
      await showFiles(page);
      await parkPointer(page);
    },
    states: [
      { id: 'file-tree', caption: '**A file and the tree** in the right column (W3).', wait: 1_200 },
      { id: 'file-tree-dark', caption: '**Dark.**', theme: 'dark' },
    ],
  },
  {
    board: 'Workspace-Viewers',
    before: stubUsage,
    seed: async ({ page }) => {
      const { chats } = await seedWorkbench(page, { ...VIEWER_FILES, ...htmlFiles });
      await openSession(page, chats.at(-1)!);
    },
    states: [
      {
        id: 'viewer-markdown',
        caption: '**Markdown.**',
        crop: [860, 0, 580, 640],
        setup: ({ page }) => fileBesideTree(page, 'quota.md'),
        wait: 1_200,
      },
      {
        id: 'viewer-csv',
        caption: '**CSV.**',
        crop: [860, 0, 580, 640],
        setup: ({ page }) => fileBesideTree(page, 'usage.csv'),
        wait: 1_200,
      },
      {
        id: 'viewer-svg',
        caption: '**SVG.**',
        crop: [860, 0, 580, 640],
        // Project search leaves images out, so the tree opens it.
        setup: async ({ page }) => {
          await showFiles(page);
          await page.getByTestId('files-all').click();
          await page.getByTestId('file-tree-row-logo.svg').dblclick();
          await page.getByTestId('viewer-svg').waitFor();
          await page.getByTestId('right-column-toggle').click();
          await parkPointer(page);
        },
        wait: 1_200,
      },
      ...htmlStates,
    ],
  },
  {
    board: 'Workspace-Run',
    before: stubUsage,
    seed: async ({ page }) => {
      const { chats } = await seedWorkbench(page, {
        ...WORKSPACE_FILES,
        '.mainframe/launch.json': JSON.stringify({
          version: '1.0',
          configurations: [
            { name: 'worker', runtimeExecutable: 'sh', runtimeArgs: ['-c', 'echo listening on 8080; sleep 600'] },
            { name: 'typecheck', runtimeExecutable: 'true', runtimeArgs: [] },
          ],
        }),
      });
      await openSession(page, chats.at(-1)!);
    },
    states: [
      {
        id: 'run-empty',
        caption:
          '**Opened with nothing in it (W5).** Closing the last tab collapses the workspace instead of showing this.',
        setup: async ({ page }) => {
          await page.getByTestId('surface-rail-workspace').click();
          await page.getByTestId('workspace-empty-state').waitFor();
          await parkPointer(page);
        },
        wait: 900,
      },
      {
        id: 'run-console',
        caption: '**A launched process.** Its output fills the panel; the tab has its Stop (W7).',
        setup: async ({ page }) => {
          await page.getByTestId('workspace-picker-launch-worker').click();
          await page.locator('[data-testid^="workspace-tab-stop-"]').waitFor({ timeout: 15_000 });
          await parkPointer(page);
        },
        wait: 1_500,
      },
      {
        id: 'run-url-entry',
        caption: '**URL…** The address field opens in its own tab.',
        crop: [780, 0, 660, 300],
        setup: async ({ page }) => {
          await page.locator('[data-testid^="workspace-tab-strip-add-"]').click();
          await page.locator('[data-testid^="workspace-pane-open-url-"]').click();
          await page.getByTestId('preview-url-input').waitFor();
        },
        wait: 600,
      },
    ],
  },
  {
    board: 'Workspace-Tabs',
    before: stubUsage,
    seed: async ({ page }) => {
      const { chats } = await seedWorkbench(page, {
        ...WORKSPACE_FILES,
        '.mainframe/launch.json': JSON.stringify({
          version: '1.0',
          configurations: [
            { name: 'ui-dev', runtimeExecutable: 'sleep', runtimeArgs: ['600'] },
            { name: 'typecheck', runtimeExecutable: 'true', runtimeArgs: [] },
          ],
        }),
      });
      await openSession(page, chats.at(-1)!);
    },
    states: [
      {
        id: 'workspace-empty',
        caption: '**Nothing open.** The panel lists files, terminals, pages and launches.',
        crop: [780, 0, 660, 640],
        setup: async ({ page }) => {
          await page.getByTestId('surface-rail-workspace').click();
          await page.getByTestId('workspace-empty-state').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'workspace-add-menu',
        caption: '**The `+` menu.** Browse the connected machine or search the active project by name.',
        crop: [780, 0, 660, 640],
        setup: async ({ page }) => {
          await openWorkspaceFiles(page, [TAB_FILES[0]!]);
          await page.locator('[data-testid^="workspace-tab-strip-add-"]').click();
          await page.locator('[data-testid^="workspace-add-menu-"]').waitFor();
        },
      },
      {
        id: 'workspace-file-picker',
        caption:
          '**Open file…** Select a file on the connected machine. Files outside the active checkout open read-only.',
        crop: [390, 130, 660, 640],
        setup: async ({ page }) => {
          await stub(page, /\/api\/filesystem\/browse\?/, {
            path: '/studio',
            entries: [
              { name: 'Code', path: '/studio/Code', type: 'directory' },
              { name: 'Documents', path: '/studio/Documents', type: 'directory' },
              { name: 'Downloads', path: '/studio/Downloads', type: 'directory' },
              { name: 'checkout-notes.txt', path: '/studio/checkout-notes.txt', type: 'file' },
              { name: 'latency.png', path: '/studio/latency.png', type: 'file' },
            ],
          });
          await page.locator('[data-testid^="workspace-pane-open-file-"]').click();
          await page.getByTestId('directory-picker-row-/studio/checkout-notes.txt').click();
          await parkPointer(page);
        },
      },
      {
        id: 'workspace-tabs',
        caption: '**Four tabs.** File names come first.',
        crop: [780, 0, 660, 260],
        setup: async ({ page }) => {
          await escape(page);
          await openWorkspaceFiles(page, TAB_FILES.slice(1));
          await parkPointer(page);
        },
      },
      {
        id: 'workspace-tab-hover',
        caption: '**Hover.** The close button lies over the end of the title, so it takes no space.',
        crop: [780, 0, 660, 120],
        setup: async ({ page }) => page.locator('[data-testid^="workspace-tab-"][role="tab"]').first().hover(),
        wait: 800,
      },
      {
        id: 'workspace-tab-menu',
        caption: '**Right-click.** Close one tab, the others or every file.',
        crop: [780, 0, 660, 200],
        setup: async ({ page }) =>
          page.locator('[data-testid^="workspace-tab-"][role="tab"][aria-selected="true"]').click({ button: 'right' }),
      },
      {
        id: 'workspace-tabs-overflow',
        caption: '**Overflow.** More lists the remaining tabs and keeps the selected tab in view.',
        crop: [780, 0, 660, 300],
        setup: async ({ page }) => {
          await escape(page);
          await page.locator('[data-testid^="workspace-tab-"][role="tab"]').first().click();
          const divider = (await page.getByTestId('surf-divider-x').boundingBox())!;
          await page.mouse.move(divider.x, 500);
          await page.mouse.down();
          await page.mouse.move(1010, 500, { steps: 4 });
          await page.mouse.up();
          await page.getByTestId('workspace-more').click();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'workspace-narrow',
        caption: '**320 px panel.** A selected title longer than the row fades at its end; its close button stays.',
        crop: [780, 0, 660, 120],
        setup: async ({ page }) => {
          await escape(page);
          await page.locator('[data-testid^="workspace-tab-"][role="tab"]').last().click();
          const divider = (await page.getByTestId('surf-divider-x').boundingBox())!;
          await page.mouse.move(divider.x, 500);
          await page.mouse.down();
          await page.mouse.move(1400, 500, { steps: 4 });
          await page.mouse.up();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'workspace-files',
        caption: '**Files on**, in the right column.',
        crop: [780, 0, 660, 360],
        setup: async ({ page }) => {
          const divider = (await page.getByTestId('surf-divider-x').boundingBox())!;
          await page.mouse.move(divider.x, 500);
          await page.mouse.down();
          await page.mouse.move(800, 500, { steps: 4 });
          await page.mouse.up();
          await showFiles(page);
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'workspace-files-search',
        caption: '**Search in Files.** File names first, then the lines that contain the word.',
        crop: [780, 0, 660, 360],
        setup: async ({ page }) => {
          await page.getByTestId('files-find').fill('quota');
          await page.locator('[data-testid^="files-line-"]').first().waitFor();
        },
        wait: 800,
      },
    ],
  },
];
