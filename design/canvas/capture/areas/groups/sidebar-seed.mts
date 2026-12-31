import { CAPTURE_TIME } from '../../determinism.mts';
import { fetchRoute } from '../../../../../packages/e2e/fixtures/daemon.js';
import { unfoldProject } from '../../../../../packages/e2e/helpers/tauri/projects.js';
import type { Page } from '../../../../../packages/e2e/node_modules/@playwright/test/index.mjs';
import { parkPointer, reload, seedChat, seedProject } from '../../seed.mts';
import type { CaptureContext, Crop } from '../../types.mts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

type Over = Record<string, unknown>;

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
      unreadAt: new Date(CAPTURE_TIME - 7 * MINUTE).toISOString(),
      worktreePath: '/studio/ledger-api/.worktrees/refunds',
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
  // The age of the daemon's own time, which replaces it once the session is open.
  ['Where is greeting defined?', 'atlas', 4.9 * MINUTE, {}],
];
export const FORK = ['Try the checkout fix without retries', 'Fix the flaky checkout test'] as const;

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

/** The app's own id for sessions without a project (client-core's `MY_WORK`). */
const NO_PROJECT = 'mainframe-no-project';
export const row = (page: Page, title: string) => page.getByTestId('sessions-row').filter({ hasText: title });

export const UNREAD = 'Show refunds in the statement';

export async function list({ page, vars }: CaptureContext): Promise<void> {
  const ids = { atlas: await seedProject('atlas-web'), ledger: await seedProject('ledger-api') };
  await seedProject('mobile-app');
  Object.assign(vars, ids);
  await reload(page);
  for (const [title, project] of LIST) vars[title] = await seedChat(page, ids[project], title);
  // Only now: a session that is unread while it is open counts as read.
  await dressList(page);
  await reload(page);
  await unfoldProject(page, NO_PROJECT);
  await row(page, 'Where is greeting defined?').click();
  await row(page, UNREAD).locator('[data-unread]').waitFor();
  await parkPointer(page);
}

/** The sidebar under its title row. */
export const PANEL: Crop = [0, 48, 316, 852];
/** The sidebar and the space a menu or a hover card takes beside it. */
export const BESIDE: Crop = [0, 48, 720, 660];
