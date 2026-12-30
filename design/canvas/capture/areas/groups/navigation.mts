import { openChats, openView, type SidebarView } from '../../../../../packages/e2e/helpers/tauri/navigation.js';
import { openSession, parkPointer, seedWorkbench, stub, stubUsage } from '../../seed.mts';
import type { CaptureArea, CaptureContext, CaptureState } from '../../types.mts';

export function addFlow(
  area: CaptureArea,
  file: string,
  title: string,
  seed: (ctx: CaptureContext) => Promise<void>,
  states: CaptureState[],
) {
  area.boards.push({ file, title, width: 1440, interactive: true });
  area.groups.push({ board: file, before: stubUsage, seed, states });
}

/** The Worktrees and history page shows before the worktrees on disk are counted. */
export async function worktreesRead(page: CaptureContext['page']) {
  await page.getByText('Reading the worktrees…').waitFor({ state: 'detached' });
}

/** The daemon tells only the Mac app, which has a token for it. */
export function stubVoice(page: CaptureContext['page']) {
  return stub(page, /\/api\/voice\/status$/, {
    hasKey: true,
    activeSessionId: null,
    liveLimitMs: 3_600_000,
    maxRecordingBytes: 26_214_400,
    maxRecordingMs: 600_000,
  });
}

export function addSettingsFlow(area: CaptureArea) {
  const panes = [
    'general',
    'providers',
    'keybindings',
    'notifications',
    'remote-access',
    'account',
    'history',
    'chat',
    'credentials',
    'voice',
    'computer-use',
  ];
  const links = Object.fromEntries(panes.map((p) => ['[data-testid=settings-nav-' + p + ']', p.replaceAll('-', '')]));
  addFlow(
    area,
    'Settings-Flow',
    'Settings navigation',
    async ({ page }) => {
      // Only a Mac worker has the Computer Use page, and the boards are also drawn on Linux.
      await stub(page, /\/api\/computer$/, { supported: true, state: { state: 'off' } });
      await stubVoice(page);
      await seedWorkbench(page);
      await openView(page, 'settings');
    },
    panes.map((p) => ({
      id: p.replaceAll('-', ''),
      links,
      setup: async ({ page }) => {
        await page.getByTestId('settings-nav-' + p).click();
        await page.getByTestId('settings-pane-' + p).waitFor();
        await worktreesRead(page);
        await parkPointer(page);
      },
    })),
  );
}

export function addShellFlow(area: CaptureArea) {
  const links: Record<string, string> = {
    '[data-testid=sidebar-back]': 'chatB',
    '[data-testid=sidebar-action-tasks]': 'tasks',
    '[data-testid=title-bar-more]': 'more',
    '[data-testid=title-bar-more-automations]': 'automations',
    '[data-testid=sidebar-settings]': 'settings',
  };
  const chat = (id: string): CaptureState => ({
    id,
    links,
    setup: async ({ page, vars }) => {
      await openChats(page);
      await openSession(page, vars[id]!);
      await parkPointer(page);
    },
  });
  const view = (id: SidebarView, open: (page: CaptureContext['page']) => Promise<void>): CaptureState => ({
    id,
    links,
    setup: async ({ page }) => {
      await open(page);
      await parkPointer(page);
    },
  });
  const more: CaptureState = {
    id: 'more',
    links,
    setup: async ({ page }) => {
      await openChats(page);
      await page.getByTestId('title-bar-more').click();
      await page.getByTestId('title-bar-more-automations').waitFor();
    },
  };
  const states = [
    chat('chatA'),
    chat('chatB'),
    view('tasks', (page) => openView(page, 'tasks')),
    more,
    view('automations', async (page) => {
      await page.getByTestId('title-bar-more-automations').click();
      await page.getByTestId('automations-editor').waitFor();
    }),
    view('settings', (page) => openView(page, 'settings')),
  ];
  addFlow(
    area,
    'Shell-Flow',
    'Switch sessions and views',
    async ({ page, vars }) => {
      const { chats } = await seedWorkbench(page);
      for (const [name, id] of [
        ['chatA', chats.at(-1)!],
        ['chatB', chats.at(-2)!],
      ] as const) {
        vars[name] = id;
        links['[data-testid=sessions-row][data-chat-id="' + id + '"]'] = name;
      }
    },
    states,
  );
}
