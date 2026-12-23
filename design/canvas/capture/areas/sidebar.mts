import { CAPTURE_TIME } from '../determinism.mts';
import { assertOwnDaemon, fetchRoute } from '../../../../packages/e2e/fixtures/daemon.js';
import { openView, type SidebarView } from '../../../../packages/e2e/helpers/tauri/navigation.js';
import { openViewMenu, showOnlyProject, unfoldProject } from '../../../../packages/e2e/helpers/tauri/projects.js';
import { waitConnected } from '../../../../packages/e2e/helpers/tauri/wait.js';
import type { Page, WebSocketRoute } from '../../../../packages/e2e/node_modules/@playwright/test/index.mjs';
import { escape, parkPointer, reload, seedChat, seedProject, seedWorkbench, stubUsage } from '../seed.mts';
import type { CaptureArea, CaptureContext, CaptureState, Crop } from '../types.mts';
import { addHistoryBoard, archiveStates } from './groups/sidebar-archive.mts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

type Over = Record<string, unknown>;
type Vars = CaptureContext['vars'];

/** Title, project, age, and what the mock daemon has no source for (statuses, PRs, lineage, ages). */
const LIST: [title: string, project: 'atlas' | 'ledger', ago: number, over: Over][] = [
  ['Reconcile the November export', 'ledger', 9 * DAY, { tags: ['urgent'] }],
  ['Order the projects by most recent use', 'atlas', 6 * DAY, {}],
  ['Document the webhook retries', 'ledger', 3 * DAY, {}],
  [
    'Add idempotency keys to transfers',
    'ledger',
    DAY + 4 * MINUTE,
    { worktreePath: '/gone/keys', worktreeMissing: true },
  ],
  ['Keep the cart badge in sync', 'atlas', DAY, { tags: ['bug'] }],
  ['What does CORS preflight cache?', 'atlas', 90 * MINUTE, { noProject: true, temporary: true }],
  ['Pair a device over the local network', 'atlas', 8 * DAY, { pinned: true }],
  ['Try the checkout fix without retries', 'atlas', 70 * MINUTE, {}],
  ['Fix the flaky checkout test', 'atlas', 60 * MINUTE, {}],
  ['Trim the bundle below 300 kB before the release freeze', 'atlas', 31 * MINUTE, { displayStatus: 'waiting' }],
  ['Audit the transfer limits', 'ledger', 18 * MINUTE, { displayStatus: 'working', delegatedWaiting: true }],
  [
    'Show refunds in the statement',
    'ledger',
    7 * MINUTE,
    {
      worktreePath: '/Users/dev/Code/ledger-api/.worktrees/refunds',
      branchName: 'feat/refunds',
      tags: ['bug', 'urgent'],
      detectedPrs: [
        {
          url: 'https://github.com/acme/ledger-api/pull/412',
          owner: 'acme',
          repo: 'ledger-api',
          number: 412,
          source: 'created',
        },
      ],
    },
  ],
  ['Review the statement totals', 'ledger', 4 * MINUTE, { displayStatus: 'working' }],
  ['Where is greeting defined?', 'atlas', 2 * MINUTE, {}],
];
const FORK = ['Try the checkout fix without retries', 'Fix the flaky checkout test'] as const;

/** Answers the session list with LIST's fields on top of the daemon's own chats. */
async function dressList(page: Page): Promise<void> {
  const byTitle = new Map(LIST.map(([title, , ago, over]) => [title, { ago, over }]));
  await page.route(/\/api\/chats(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await fetchRoute(route);
    const body = (await response.json()) as { data: (Over & { id: string; title?: string })[] };
    const parent = body.data.find((chat) => chat.title === FORK[1]);
    const now = CAPTURE_TIME;
    body.data = body.data.map((chat) => {
      const row = byTitle.get(chat.title ?? '');
      if (!row) return chat;
      const fork = chat.title === FORK[0] && parent ? { parentChatId: parent.id } : {};
      return { ...chat, ...row.over, ...fork, updatedAt: new Date(now - row.ago).toISOString() };
    });
    await route.fulfill({ response, json: body });
  });
}

const sockets = new WeakMap<Page, WebSocketRoute[]>();

/** The daemon's socket, passed through, so a state can also deliver an event of its own. */
async function tapSocket(page: Page): Promise<void> {
  const open: WebSocketRoute[] = [];
  sockets.set(page, open);
  // Not the ACP socket, which carries JSON-RPC only.
  await page.routeWebSocket(
    (url) => !url.pathname.includes('acp'),
    (ws) => {
      assertOwnDaemon();
      ws.connectToServer();
      open.push(ws);
    },
  );
}

function deliver(page: Page, event: Over): void {
  for (const ws of sockets.get(page) ?? []) ws.send(JSON.stringify(event));
}

/** The app's own id for sessions without a project (client-core's `MY_WORK`). */
const NO_PROJECT = 'mainframe-no-project';
const row = (page: Page, title: string) => page.getByTestId('sessions-row').filter({ hasText: title });

const UNREAD = 'Show refunds in the statement';

async function before(page: Page): Promise<void> {
  await stubUsage(page);
  await tapSocket(page);
  await dressList(page);
}

async function list({ page, vars }: CaptureContext): Promise<void> {
  const ids = { atlas: await seedProject('atlas-web'), ledger: await seedProject('ledger-api') };
  await seedProject('mobile-app');
  Object.assign(vars, ids);
  await reload(page);
  for (const [title, project] of LIST) vars[title] = await seedChat(page, ids[project], title);
  await page.reload();
  await waitConnected(page);
  await unfoldProject(page, NO_PROJECT);
  await row(page, 'Where is greeting defined?').click();
  deliver(page, { type: 'chat.notification', chatId: vars[UNREAD], title: 'Done', body: 'Done', level: 'success' });
  await row(page, UNREAD).locator('[data-unread]').waitFor();
  await parkPointer(page);
}

/** The sidebar under its title row. */
const PANEL: Crop = [0, 48, 316, 852];
/** The sidebar and the space a menu or a hover card takes beside it. */
const BESIDE: Crop = [0, 48, 720, 660];

function rowState(id: string, caption: string, title: string, act?: (page: Page) => Promise<void>): CaptureState {
  return {
    id,
    caption,
    crop: async (page) => {
      const box = (await row(page, title).boundingBox())!;
      return [0, Math.floor(box.y), 316, Math.ceil(box.height)];
    },
    setup: async ({ page }) => {
      await escape(page);
      await act?.(page);
    },
  };
}

async function card(page: Page, title: string): Promise<void> {
  await escape(page);
  // The previous card lingers past the pointer; it must not stand in for this one.
  await page.getByTestId('sessions-meta-card').waitFor({ state: 'detached' });
  await row(page, title).hover();
  await page.getByTestId('sessions-meta-card-title').filter({ hasText: title }).waitFor();
}

const head = (page: Page, vars: Vars) =>
  page.locator('[data-project-head]').filter({ has: page.getByTestId(`project-home-${vars['atlas']}`) });

/** The first project's name, with the row under it. */
async function headerCrop(page: Page): Promise<Crop> {
  const box = (await page.locator('[data-project-head]').first().boundingBox())!;
  return [0, Math.floor(box.y), 316, 68];
}

async function choose(page: Page, select: 'sessions-status-filter' | 'sessions-sort', id: string): Promise<void> {
  await page.getByTestId(select).click();
  await page.getByTestId(`${select}-${id}`).click();
  await page.getByTestId(`${select}-${id}`).waitFor({ state: 'detached' });
}

function shows(id: 'running' | 'needs-you', caption: string): CaptureState {
  return {
    id,
    caption,
    crop: PANEL,
    setup: async ({ page }) => {
      await openViewMenu(page);
      await choose(page, 'sessions-status-filter', id);
      await escape(page);
    },
  };
}

function view(id: SidebarView, caption: string): CaptureState {
  return {
    id: `view-${id}`,
    caption,
    crop: PANEL,
    wait: 800,
    setup: async ({ page }) => {
      await escape(page);
      await openView(page, id);
      await parkPointer(page);
    },
  };
}

const area: CaptureArea = {
  boards: [
    {
      file: 'Shell-SidebarViews',
      title: 'Shell — sidebar views',
      subtitle: 'What the sidebar shows, view by view.',
      width: 2400,
    },
    {
      file: 'Shell-SidebarRows',
      title: 'Shell — session rows and project names',
      subtitle: 'Sessions sit under their project: a title and one trailing value (L1, L3).',
      width: 1600,
    },
    {
      file: 'Shell-SidebarStates',
      title: 'Shell — session list states',
      subtitle: 'The whole panel, as the list filters, scrolls and empties.',
      width: 2400,
    },
    {
      file: 'Shell-SidebarMenus',
      title: 'Shell — sidebar menus and hover cards',
      subtitle: 'One View menu says what the sidebar lists. What a row leaves out is in its hover card (L2).',
      width: 2400,
    },
    {
      file: 'Shell-SidebarErrors',
      title: 'Shell — sidebar: editing and errors',
      subtitle: 'Renaming a session in place, and a tag name that is not allowed.',
      width: 1500,
    },
  ],
  groups: [
    {
      board: 'Shell-SidebarRows',
      before,
      seed: list,
      states: [
        rowState('row-idle', '**Idle.** The time.', 'Fix the flaky checkout test'),
        rowState('row-selected', '**Selected.** A neutral fill.', 'Where is greeting defined?'),
        rowState(
          'row-hover',
          '**Hover.** Pin, tag and archive sit before the trailing value.',
          'Fix the flaky checkout test',
          async (page) => row(page, 'Fix the flaky checkout test').hover(),
        ),
        rowState(
          'row-running',
          '**Running**, or sub-agents still running after the turn: the same spinner, no count.',
          'Review the statement totals',
        ),
        rowState('row-needs-you', '**Needs you.** A permission, question or plan waits.', 'Trim the bundle below'),
        rowState(
          'row-needs-you-running',
          '**Needs you outranks running.** A delegated task waits while the turn runs.',
          'Audit the transfer limits',
        ),
        rowState('row-unread', '**Unread response.** The title turns semibold.', UNREAD),
        rowState('row-no-project', '**No project.** Listed under its own heading.', 'What does CORS preflight cache?'),
        rowState('row-fork', '**Fork.** Indented under its parent.', FORK[0]),
        rowState('row-focus', '**Keyboard focus.**', 'Fix the flaky checkout test', async (page) => {
          await row(page, 'Fix the flaky checkout test').locator('button').first().focus();
          await page.keyboard.press('Shift+Tab');
          await page.keyboard.press('Tab');
        }),
        {
          id: 'header-rest',
          caption: '**Project name at rest.** Its mark, its name and the fold.',
          crop: headerCrop,
          setup: async ({ page }) => escape(page),
        },
        {
          id: 'header-hover',
          caption: '**Hovered.** Bots, New session and Pin appear.',
          crop: headerCrop,
          setup: async ({ page }) => page.locator('[data-project-head]').first().hover(),
        },
        {
          id: 'header-focus',
          caption: '**Keyboard focus** shows them too.',
          crop: headerCrop,
          setup: async ({ page }) => {
            await parkPointer(page);
            await page.locator('[data-testid^="project-home-"]').first().focus();
            await page.keyboard.press('Tab');
          },
        },
        {
          id: 'header-filtered',
          caption: '**Filtered.** View turns blue, and projects no longer fold.',
          crop: async (page) => {
            const box = (await page.getByTestId('sidebar-view').boundingBox())!;
            return [0, Math.floor(box.y) - 4, 316, 104];
          },
          setup: async ({ page }) => {
            await escape(page);
            await openViewMenu(page);
            await choose(page, 'sessions-status-filter', 'needs-you');
            await escape(page);
          },
        },
        {
          id: 'row-draft',
          caption: '**Draft.** A new session before its first message.',
          crop: 'sessions-draft-row',
          pad: 8,
          setup: async ({ page }) => {
            await openViewMenu(page);
            await page.getByTestId('sessions-tag-filter-clear').click();
            await escape(page);
            await page.locator('[data-project-head]').first().hover();
            await page.locator('[data-testid^="project-session-"]').first().click();
            await page.getByTestId('chat-composer-input').fill('Move the export to the queue');
            await page.getByTestId('sessions-draft-row').waitFor();
            await parkPointer(page);
          },
        },
      ],
    },
    {
      board: 'Shell-SidebarStates',
      before,
      seed: list,
      states: [
        {
          id: 'list',
          caption: '**The list.** Each project’s sessions, pinned first, then those without a project.',
          crop: PANEL,
        },
        { id: 'list-dark', caption: '**Dark.**', crop: PANEL, theme: 'dark' },
        shows('running', '**Show: Running.**'),
        shows('needs-you', '**Show: Needs you.**'),
        {
          id: 'no-match',
          caption: '**Nothing matches** the filters.',
          crop: PANEL,
          setup: async ({ page }) => {
            await openViewMenu(page);
            await page.getByTestId('sessions-tag-filter-urgent').click();
            await escape(page);
          },
        },
        {
          id: 'folded',
          caption: '**Folded.** A project still lists its pinned session and the ones that want you.',
          crop: PANEL,
          setup: async ({ page, vars }) => {
            await openViewMenu(page);
            await page.getByTestId('sessions-tag-filter-clear').click();
            await escape(page);
            for (const id of [vars['atlas'], vars['ledger']])
              await page.getByTestId(`project-fold-${id}`).press('Enter');
            await parkPointer(page);
          },
        },
      ],
    },
    {
      board: 'Shell-SidebarStates',
      viewport: { width: 1440, height: 560 },
      before,
      seed: list,
      states: [
        {
          id: 'scrolled',
          caption: '**Scrolled.** The project’s name stays parked over its sessions.',
          crop: [0, 48, 316, 512],
          setup: async ({ page }) => page.getByTestId('sidebar-scroll').evaluate((el) => el.scrollTo({ top: 150 })),
          wait: 900,
        },
      ],
    },
    {
      board: 'Shell-SidebarMenus',
      before,
      seed: list,
      states: [
        {
          id: 'filter-open',
          caption: '**View.** Which projects and sessions the sidebar lists, their order, and archived ones.',
          crop: BESIDE,
          setup: async ({ page }) => openViewMenu(page),
        },
        {
          id: 'filter-active',
          caption: '**Filter in use.** The button turns blue; “Clear filters” drops it all.',
          crop: BESIDE,
          setup: async ({ page }) => choose(page, 'sessions-status-filter', 'needs-you'),
        },
        {
          id: 'sort-open',
          caption: '**Sort by.** “Status” puts what needs you first.',
          crop: BESIDE,
          setup: async ({ page }) => {
            await page.getByTestId('sessions-tag-filter-clear').click();
            await page.getByTestId('sessions-sort').click();
          },
        },
        {
          id: 'project-menu',
          caption: '**Project menu.** Right-click a project’s name.',
          crop: BESIDE,
          setup: async ({ page, vars }) => {
            await page.keyboard.press('Escape');
            await escape(page);
            await head(page, vars).click({ button: 'right' });
          },
        },
        {
          id: 'context-menu',
          caption: '**Row menu.** Right-click, or the keyboard’s menu key.',
          crop: BESIDE,
          setup: async ({ page }) => {
            await escape(page);
            await row(page, 'Review the statement totals').click({ button: 'right' });
          },
        },
        {
          id: 'card-full',
          caption: '**Hover card.** Provider, project, worktree, PR and tags.',
          crop: BESIDE,
          setup: async ({ page }) => card(page, UNREAD),
        },
        {
          id: 'card-missing',
          caption: '**Worktree missing.** The warning is on the card; the row keeps its time.',
          crop: [0, 48, 720, 700],
          setup: async ({ page }) => card(page, 'Add idempotency keys to transfers'),
        },
        {
          id: 'card-fork',
          caption: '**Fork.** The parent’s name opens it.',
          crop: [0, 48, 720, 700],
          setup: async ({ page }) => card(page, FORK[0]),
        },
        {
          id: 'card-temporary',
          caption: '**Temporary, no project.**',
          crop: [0, 200, 720, 700],
          setup: async ({ page }) => card(page, 'What does CORS preflight cache?'),
        },
        ...archiveStates(row),
      ],
    },
    {
      board: 'Shell-SidebarViews',
      before,
      seed: list,
      states: [
        { id: 'sessions', caption: '**Projects.**', crop: PANEL },
        {
          id: 'scoped',
          caption: '**One project shown.** The count beside Projects says so.',
          crop: PANEL,
          wait: 1_200,
          setup: async ({ page, vars }) => {
            await showOnlyProject(page, vars['atlas']!);
            await parkPointer(page);
          },
        },
        view('tasks', '**Tasks.**'),
        view('automations', '**Automations.**'),
        view('advisor', '**Setup Advisor.**'),
        view('settings', '**Settings.**'),
      ],
    },
    {
      board: 'Shell-SidebarViews',
      before: stubUsage,
      states: [{ id: 'empty', caption: '**No project yet.**', crop: PANEL, wait: 1_000 }],
    },
    {
      board: 'Shell-SidebarErrors',
      before: stubUsage,
      seed: async (ctx) => {
        const { chats } = await seedWorkbench(ctx.page);
        ctx.vars['last'] = chats.at(-1)!;
      },
      states: [
        {
          id: 'rename',
          caption: '**Rename.** The title turns into a field on the same row; focus is the solid 2 px line (C3).',
          crop: [0, 0, 600, 560],
          setup: async ({ page, vars }) => {
            await page
              .locator(`[data-testid="sessions-row"][data-chat-id="${vars['last']}"]`)
              .click({ button: 'right' });
            await page.getByTestId('sessions-ctx-rename').click();
            await page.getByTestId('sessions-rename-input').first().focus();
            // Not parkPointer: losing focus would save the name and close the field.
            await page.mouse.move(1, 1);
          },
          wait: 1_200,
        },
        {
          id: 'tag-name-error',
          caption: '**Tag name not allowed.** The reason is muted rose (`fail`, S6).',
          crop: [0, 0, 720, 560],
          setup: async ({ page, vars }) => {
            await escape(page);
            await page
              .locator(`[data-testid="sessions-row"][data-chat-id="${vars['last']}"]`)
              .click({ button: 'right' });
            await page.getByTestId('sessions-ctx-tags').click();
            const popover = page.getByTestId('sessions-tag-popover');
            await popover.waitFor();
            await popover.locator('input').first().fill('release, urgent');
            await page.keyboard.press('Enter');
            await page.getByTestId('sessions-tag-popover-name-error').waitFor();
            await page.mouse.move(1, 1);
          },
          wait: 1_200,
        },
      ],
    },
  ],
};

addHistoryBoard(area);
export default area;
