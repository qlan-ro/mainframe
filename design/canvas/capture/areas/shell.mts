import { addNotices } from '../components/boards.mts';
import { addShellFlow } from './groups/navigation.mts';
import { graphiteBoard, graphiteGroup } from './groups/shell-graphite.mts';
import { openView } from '../../../../packages/e2e/helpers/tauri/navigation.js';
import { showFiles } from '../../../../packages/e2e/helpers/tauri/page-objects.js';
import { sendMessage, waitForIdle } from '../../../../packages/e2e/helpers/tauri/wait.js';
import {
  escape,
  openSession,
  openWorkspaceFiles,
  parkPointer,
  renameChat,
  seedChat,
  seedWorkbench,
  stub,
  stubGoogleUsage,
  stubUsage,
  WORKSPACE_FILES,
} from '../seed.mts';
import type { CaptureArea, CaptureContext } from '../types.mts';

async function workbench(ctx: CaptureContext): Promise<void> {
  const { page } = ctx;
  const { chats } = await seedWorkbench(page, WORKSPACE_FILES);
  for (const id of chats.slice(3)) await openSession(page, id);
  await sendMessage(page, 'Find where greeting is defined and used');
  await waitForIdle(page);
  const last = chats.at(-1)!;
  await renameChat(page, last, 'Where is greeting defined?');
  await parkPointer(page);
}

const CLI_UPDATE = {
  adapterId: 'claude',
  installedVersion: '2.1.340',
  latestVersion: '2.1.345',
  updateAvailable: true,
  installMethod: 'npm',
  updateCommand: 'npm install -g @anthropic-ai/claude-code@latest',
  canUpdate: true,
  checkFailed: false,
};

const area: CaptureArea = {
  boards: [
    graphiteBoard,
    { file: 'Shell-Window', title: 'Shell — populated window', width: 1440, bare: true },
    {
      file: 'Shell-States',
      title: 'Shell — window states',
      subtitle: 'First run, the tour, the workspace, the shortcuts sheet, the collapsed sidebar and a lost daemon.',
      width: 4512,
    },
    {
      file: 'Shell-TitleBar',
      title: 'Shell — title bar and navigation',
      subtitle: 'Headers above each column, workspace tabs, the ⋯ menu, usage and the account.',
      width: 3100,
    },
  ],
  groups: [
    graphiteGroup(workbench),
    {
      board: 'Shell-Window',
      launch: { recordingKey: 'tool-group' },
      before: stubUsage,
      seed: workbench,
      states: [{ id: 'window-populated' }],
    },
    {
      board: 'Shell-States',
      launch: { suppressTour: false },
      before: stubUsage,
      states: [
        {
          id: 'first-run',
          caption: '**First run.** Start typing, then choose where the session will run.',
          wait: 1_000,
        },
        {
          id: 'tour-1',
          caption: '**Search tip.** Mainframe suggests search once the list reaches ten sessions.',
          setup: async ({ page }) => {
            const { atlas, chats } = await seedWorkbench(page);
            for (let i = chats.length; i < 10; i++) await seedChat(page, atlas, 'Review release ' + (i + 1));
            await page.getByTestId('tour-label-card').waitFor();
          },
          wait: 1_000,
        },
        {
          id: 'tour-2',
          caption: '**Search.** Open the palette from the tip.',
          setup: async ({ page }) => {
            await page.getByTestId('tour-open').click();
            await page.getByTestId('search-palette-input').waitFor();
          },
          wait: 1_000,
        },
      ],
    },
    {
      board: 'Shell-States',
      launch: { recordingKey: 'tool-group' },
      before: stubUsage,
      seed: workbench,
      states: [
        {
          id: 'shortcuts-sheet',
          caption: '**Shortcuts sheet (H1).** ⌘/ lists the app’s registry: Sessions, Chat, Workspace, App.',
          setup: async ({ page }) => {
            await page.keyboard.press('Meta+Slash');
            await page.getByTestId('shortcuts-cheat-sheet').waitFor();
          },
        },
        {
          id: 'workspace-open',
          caption: '**Workspace open (W1–W3).** Open files take the right half, and their tabs stand over them.',
          setup: async ({ page }) => {
            await escape(page);
            await openWorkspaceFiles(page, ['use-quota.ts', 'quota.rs', 'UsageCapsule.tsx']);
            await parkPointer(page);
          },
          wait: 800,
        },
        {
          id: 'workspace-only',
          caption: '**Chat hidden.** The workspace has no edge of its own, so its tabs take the room they need.',
          setup: async ({ page }) => {
            await page.getByTestId('surface-rail-chat').click();
            await parkPointer(page);
          },
          wait: 800,
        },
        {
          id: 'sidebar-collapsed',
          caption: '**Sidebar collapsed** (⌘B). Usage is hidden. Show sidebar leads the first pane.',
          setup: async ({ page }) => {
            await page.getByTestId('surface-rail-chat').click();
            await page.getByTestId('surface-rail-workspace').click();
            await page.keyboard.press('Meta+b');
            await parkPointer(page);
          },
          wait: 800,
        },
        {
          id: 'reconnecting',
          caption: '**Offline.** After ten seconds, a line above the message box says when you can send again.',
          setup: async ({ page }) => {
            await page.keyboard.press('Meta+b');
            await page.route('**/health', (route) => route.abort());
            await page.getByText('You can send when it’s back.', { exact: false }).waitFor({ timeout: 20_000 });
          },
          wait: 800,
        },
      ],
    },
    {
      board: 'Shell-States',
      launch: { recordingKey: 'tool-group' },
      before: stubUsage,
      seed: workbench,
      viewport: { width: 800, height: 660 },
      states: [
        {
          id: 'narrow-chat',
          caption: '**Narrow chat.** The session column is away. Its button at the top right slides it over the chat.',
        },
        {
          id: 'narrow-dark',
          theme: 'dark',
          caption: '**Narrow chat in dark mode.** The conversation keeps its own header.',
        },
      ],
    },
    {
      board: 'Shell-TitleBar',
      launch: { recordingKey: 'tool-group' },
      before: async (page) => {
        await stubGoogleUsage(page);
        await stub(page, /\/api\/providers\/cli-status$/, [CLI_UPDATE]);
      },
      seed: workbench,
      states: [
        {
          id: 'title-bar',
          caption:
            '**Workspace closed (W1).** The sidebar has More, Updates, Search and the theme. The chat has its name, side chat and workspace. The session column has its own button.',
          crop: [0, 0, 1440, 96],
        },
        {
          id: 'title-bar-workspace',
          caption:
            '**Workspace open (W1–W3).** Its tabs and `+` stand over the panel. Files shows in the right column.',
          crop: [0, 0, 1440, 96],
          setup: async ({ page }) => {
            await openWorkspaceFiles(page, ['use-quota.ts', 'quota.rs', 'UsageCapsule.tsx']);
            await showFiles(page);
            await parkPointer(page);
          },
        },
        {
          id: 'title-bar-collapsed',
          caption: '**Sidebar collapsed.** Usage is hidden. Show sidebar leads the first pane.',
          crop: [0, 0, 1440, 96],
          setup: async ({ page }) => {
            await page.getByTestId('right-column-toggle').click();
            await page.getByTestId('surface-rail-workspace').click();
            await page.keyboard.press('Meta+b');
            await parkPointer(page);
          },
          wait: 800,
        },
        {
          id: 'update',
          caption: '**Updates.** Update the Claude Code CLI or open provider settings.',
          crop: [0, 0, 720, 480],
          setup: async ({ page }) => {
            await page.keyboard.press('Meta+b');
            await page.getByTestId('title-bar-update').click();
            await page.getByTestId('title-bar-update-menu').waitFor();
            await page.mouse.move(1, 1);
          },
          wait: 800,
        },
        {
          id: 'more-menu',
          caption: '**More (D61).** Automations and the Setup Advisor open from here.',
          crop: [0, 0, 720, 480],
          setup: async ({ page }) => {
            await escape(page);
            await page.getByTestId('title-bar-more').click();
            await page.getByTestId('title-bar-more-menu').waitFor();
            await page.mouse.move(1, 1);
          },
          wait: 800,
        },
        {
          id: 'usage-collapsed',
          caption: '**Usage at rest.** The footer shows provider limits together.',
          crop: [0, 852, 720, 48],
          setup: async ({ page }) => escape(page),
        },
        {
          id: 'usage-open',
          caption: '**Usage open.** Google reports separate limits for Gemini and for Claude and GPT.',
          crop: [0, 480, 720, 420],
          setup: async ({ page }) => {
            await page.getByTestId('sidebar-usage').click();
            await page.getByTestId('usage-provider-agy').waitFor();
            await page.mouse.move(1, 1);
          },
        },
        {
          id: 'footer-hover',
          caption: '**Footer hover.** The tooltip says whether you are signed in.',
          crop: [0, 780, 720, 120],
          setup: async ({ page }) => {
            const usage = page.getByTestId('sidebar-usage-details');
            await usage.getByRole('button', { name: 'Close', exact: true }).click();
            await usage.waitFor({ state: 'detached' });
            await page.getByTestId('sidebar-account').hover();
          },
          wait: 1_200,
        },
        {
          id: 'account',
          caption: '**Account menu.** Switch workers, add one or open account settings.',
          setup: async ({ page }) => {
            await page.getByTestId('sidebar-account').click();
            await page.getByTestId('account-settings').waitFor();
            await parkPointer(page);
          },
        },
        {
          id: 'view-header',
          caption: '**Another view.** The way back and its name stand at the top of the sidebar.',
          crop: [0, 0, 720, 480],
          setup: async ({ page }) => {
            await page.getByTestId('account-settings').click();
            await page.getByTestId('settings-pane-account').waitFor();
            await openView(page, 'automations');
            await page.getByTestId('automations-editor').waitFor();
            await parkPointer(page);
          },
        },
      ],
    },
  ],
};

addShellFlow(area);
addNotices(area);
export default area;
