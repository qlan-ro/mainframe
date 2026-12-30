import { openSession, parkPointer, renameChat, reload, seedWorkbench, stub, stubUsage } from '../../seed.mts';
import { daemonFetch, fetchRoute } from '../../../../../packages/e2e/fixtures/daemon.js';
import { sendMessage, waitForIdle } from '../../../../../packages/e2e/helpers/tauri/wait.js';
import type { CaptureContext, Crop } from '../../types.mts';
import type { Page } from '../../../../../packages/e2e/node_modules/@playwright/test/index.mjs';

const MINUTE = 60_000;
export const TALL = { width: 1440, height: 1500 };

/** The right column, down to its last section. */
export async function panelCrop(page: Page): Promise<Crop> {
  const column = (await page.getByTestId('right-column').boundingBox())!;
  const last = (await page.getByTestId('session-panel-sections').locator(':scope > *').last().boundingBox())!;
  return [Math.floor(column.x), 0, Math.ceil(column.width), Math.ceil(last.y + last.height) + 16];
}

export type Json = Record<string, unknown>;

/** Rewrites the `data` of a GET answer the daemon has only part of. */
export async function patch(page: Page, url: RegExp, change: (data: never) => unknown): Promise<void> {
  await page.route(url, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await fetchRoute(route);
    const body = (await response.json()) as { data: never };
    await route.fulfill({ response, json: { ...body, data: change(body.data) } });
  });
}

/** The chat the stubs answer for, set by each group's seed. */
let parent = '';

const OUTPUT =
  ' RUN  v5.1.1\n\n ✓ src/quota/reset.test.ts (12 tests) 48ms\n ✓ src/quota/usage.test.ts (9 tests) 31ms\n   src/panel/rows.test.ts …';

const CHILDREN = [
  { title: 'Check the mobile capsule', status: 'running', displayStatus: 'waiting' },
  { title: 'Write the weekly-window crate test', status: 'running' },
  { title: 'Update the changelog for v2.15.1', status: 'queued' },
  { title: 'Regenerate the API types', status: 'failed' },
];

const agent = (agentId: string, phaseIndex: number, label: string, state: string, seconds: number) => ({
  agentId,
  index: 0,
  phaseIndex,
  label,
  state,
  tokens: 0,
  toolCalls: 3,
  durationMs: seconds * 1_000,
});
const RUNS = [
  {
    taskId: 'wf1',
    runId: 'wf_release_checks',
    workflowName: 'release-checks',
    status: 'running',
    source: 'snapshot',
    totalTokens: 18_400,
    durationMs: 3 * MINUTE,
    phases: ['Lint', 'Typecheck', 'Test', 'Build'].map((title, index) => ({ index, title })),
    agents: [
      agent('lint', 0, 'Lint every package', 'done', 18),
      agent('ui', 1, 'Typecheck packages/ui', 'progress', 72),
      agent('rs', 1, 'Typecheck packages/core-rs', 'progress', 48),
    ],
  },
];

export const FILE = (n: number, name: string) => ({
  id: `att-${n}`,
  name,
  mediaType: 'text/plain',
  sizeBytes: 2_048,
  kind: 'file',
});
const MENTION = (path: string) => ({
  id: path,
  kind: 'file',
  name: path,
  path,
  source: 'user',
  timestamp: '2026-11-24T10:00:00Z',
});
export const CONTEXT = {
  globalFiles: [{ path: '/Users/me/.claude/CLAUDE.md', content: 'x'.repeat(1_672), source: 'global' }],
  projectFiles: [{ path: 'CLAUDE.md', content: 'x'.repeat(212), source: 'project' }],
  mentions: [MENTION('docs/review-workflow.md'), MENTION('src/git.ts')],
  attachments: [FILE(1, 'usage.csv'), FILE(2, 'notes.md')],
  modifiedFiles: ['src/codex.rs', 'src/codex_tests.rs', 'src/use-quota.ts', 'docs/quota.md', 'src/usage.ts'],
  skillFiles: [
    { path: '/skills/mainframe-design-system/SKILL.md', displayName: 'mainframe-design-system' },
    { path: '/skills/ui-design/SKILL.md', displayName: 'ui-design' },
  ],
};
export const MANY_FILES = ['usage.csv', 'notes.md', 'quota.json', 'trace.log', 'plan.pdf', 'codex.rs', 'hook.ts'];

export async function stubSession(
  page: Page,
  options: { tasks?: () => unknown[]; children?: boolean; context?: Json } = {},
) {
  await stubUsage(page);
  const { tasks = () => [], children = false, context = CONTEXT } = options;
  await stub(page, /\/api\/chats\/[^/]+\/context$/, context);
  await stub(page, /\/api\/chats\/[^/]+\/workflow-runs$/, RUNS);
  await page.route(/\/background-tasks\/c1\/output/, (route) =>
    route.fulfill({
      body: OUTPUT,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-expose-headers': 'x-output-truncated',
        'x-output-truncated': 'true',
      },
    }),
  );
  await page.route(/\/api\/chats\/[^/]+\/background-tasks$/, (route) =>
    route.fulfill({
      json: { success: true, data: { tasks: tasks() } },
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await patch(page, /\/api\/chats(\?.*)?$/, (chats: Json[]) => {
    const session = chats.find((chat) => chat['id'] === parent);
    if (!session) return chats;
    const own = chats.map((chat) =>
      chat === session
        ? {
            ...chat,
            detectedPrs: [
              {
                url: 'https://github.com/acme/atlas-web/pull/912',
                owner: 'acme',
                repo: 'atlas-web',
                number: 912,
                source: 'created',
              },
            ],
          }
        : chat,
    );
    if (!children) return own;
    return [
      ...own,
      ...CHILDREN.map(({ title, status, displayStatus }, n) => ({
        ...session,
        id: `child-${n}`,
        title,
        parentChatId: parent,
        displayStatus: displayStatus ?? 'idle',
        delegation: { taskId: `task-${n}`, role: 'review', status },
      })),
    ];
  });
}

async function addProjectTasks(projectId: string, titles: string[]) {
  for (const title of titles)
    await daemonFetch('/api/plugins/todos/todos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, title }),
    });
}

const LAUNCH = {
  version: '1.0',
  configurations: [
    { name: 'ui-dev', runtimeExecutable: 'sleep', runtimeArgs: ['60'], preview: true, port: 5173 },
    { name: 'daemon', runtimeExecutable: 'sleep', runtimeArgs: ['60'] },
    { name: 'typecheck', runtimeExecutable: 'sleep', runtimeArgs: ['60'] },
    { name: 'storybook-design-system-preview', runtimeExecutable: 'sleep', runtimeArgs: ['60'] },
  ],
};

const TITLE = 'Fix stuck Codex limits in the usage capsule';

/** The workbench with the last session open, one turn in, and everything the panel lists. */
export async function seedSession({ page, vars }: CaptureContext, turn?: string) {
  const bench = await seedWorkbench(page);
  parent = bench.chats[bench.chats.length - 1]!;
  vars['chat'] = parent;
  vars['project'] = bench.atlas;
  await stub(page, /\/launch\/configs(\?.*)?$/, LAUNCH.configurations);
  await patch(page, /\/launch\/status(\?.*)?$/, (data: Json) => ({ ...data, statuses: { daemon: 'running' } }));
  await addProjectTasks(bench.atlas, [
    'Preview captures do not send from a detached tab',
    'Remember file tree expansion state',
    'Resume the last permission mode after a restart',
  ]);
  if (turn) {
    await sendMessage(page, turn);
    await waitForIdle(page, 60_000);
  }
  await renameChat(page, parent, TITLE);
  await reload(page);
  await openSession(page, parent);
  await closeWorkspace(page);
  await page.getByTestId('session-panel-card-tasks').waitFor();
  await parkPointer(page);
}

/** A running launch configuration opens its console in the workspace, which leaves the panel no room (W6). */
export async function closeWorkspace(page: Page) {
  const workspace = page.getByTestId('workspace-surface');
  await workspace.waitFor();
  await page.keyboard.press('Meta+Shift+W');
  await workspace.waitFor({ state: 'detached' });
}

export const PLAN_TURN = 'Track two todos: write the README, then run the test suite';
export const SCHEDULE_TURN = 'Schedule a wakeup, create a cron job, list schedules, delete one, and monitor the build';

export async function closeMenu(page: Page) {
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[role="menu"]'));
  await parkPointer(page);
}
