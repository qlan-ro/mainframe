import { openTab, parkPointer, seedWorkbench, stubUsage } from '../../seed.mts';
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

export function addSettingsFlow(area: CaptureArea) {
  const panes = [
    'general',
    'providers',
    'keybindings',
    'notifications',
    'remote-access',
    'about',
    'chat',
    'external-clients',
  ];
  const links = Object.fromEntries(panes.map((p) => ['[data-testid=settings-nav-' + p + ']', p.replaceAll('-', '')]));
  addFlow(
    area,
    'Settings-Flow',
    'Settings navigation',
    async ({ page }) => {
      await seedWorkbench(page);
      await page.getByTestId('shell-rail-settings').click();
    },
    panes.map((p) => ({
      id: p.replaceAll('-', ''),
      links,
      setup: async ({ page }) => {
        await page.getByTestId('settings-nav-' + p).click();
        await page.getByTestId('settings-pane-' + p).waitFor();
        await parkPointer(page);
      },
    })),
  );
}

export function addShellFlow(area: CaptureArea) {
  const links: Record<string, string> = {
    '[data-testid=shell-rail-chats]': 'chatB',
    '[data-testid=shell-rail-tasks]': 'tasks',
    '[data-testid=shell-rail-automations]': 'automations',
    '[data-testid=shell-rail-settings]': 'settings',
  };
  const states: CaptureState[] = ['chatA', 'chatB', 'tasks', 'automations', 'settings'].map((id) => ({
    id,
    links,
    setup: async ({ page, vars }) => {
      await page.getByTestId(vars[id] ? 'session-tab-' + vars[id] : 'shell-rail-' + id).click();
      await parkPointer(page);
    },
  }));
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
        await openTab(page, id);
        vars[name] = id;
        links['[data-testid="session-tab-' + id + '"], [data-testid=sessions-row][data-chat-id="' + id + '"]'] = name;
      }
    },
    states,
  );
}
