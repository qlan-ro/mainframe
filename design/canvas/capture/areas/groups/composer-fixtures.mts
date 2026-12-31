import { CAPTURE_TIME } from '../../determinism.mts';
// Composer & gates: the card, its strips, its menus, the flow of a running turn, and the gates above it.
import type { Page } from '../../../../../packages/e2e/node_modules/@playwright/test/index.mjs';
import { daemonFetch, fetchRoute } from '../../../../../packages/e2e/fixtures/daemon.js';
import { sendMessage, waitForIdle } from '../../../../../packages/e2e/helpers/tauri/wait.js';
import { escape, parkPointer, seedWorkbench, stub, stubUsage } from '../../seed.mts';
import { settled } from '../../settled.mts';
import type { CaptureContext, CaptureState, Crop } from '../../types.mts';

export const field = (page: Page) => page.getByTestId('chat-composer-input');

/** The composer and what is around it, read off the page so a frame never cuts a strip or a menu. */
export const around =
  (above: number, below = 24, side = 40) =>
  async (page: Page): Promise<Crop> => {
    const box = await page.getByTestId('chat-thread-footer').boundingBox();
    if (!box) throw new Error('no composer on the page');
    const y = Math.max(0, Math.floor(box.y - above));
    const bottom = Math.min(page.viewportSize()!.height, Math.ceil(box.y + box.height + below));
    return [Math.floor(box.x - side), y, Math.ceil(box.width + side * 2), bottom - y];
  };

/** The daemon's own adapters, with the given capabilities on: the mock can neither steer nor run `auto`. */
async function stubCapabilities(page: Page): Promise<void> {
  await page.route(/\/api\/adapters$/, async (route) => {
    const response = await fetchRoute(route);
    const body = await response.json();
    for (const adapter of body.data) adapter.capabilities = { ...adapter.capabilities, steer: true, autoMode: true };
    await route.fulfill({ response, json: body });
  });
}

const MINUTE = 60_000;

/** Background work the mock daemon has no source for. */
export async function stubActivity(page: Page): Promise<void> {
  const now = CAPTURE_TIME;
  const task = (id: string, kind: string, description: string, minutes: number, extra: object = {}) => ({
    id,
    kind,
    toolName: 'Bash',
    toolUseId: '',
    command: '',
    description,
    outputPath: null,
    startedAt: now - minutes * MINUTE,
    endedAt: null,
    status: 'running',
    lastOutputLine: null,
    summary: null,
    usage: null,
    ...extra,
  });
  await stub(page, /\/background-tasks$/, {
    tasks: [
      task('a1', 'agent', 'Review the scope diff', 6),
      task('a2', 'agent', 'Find every caller of snapshot()', 4),
      task('w1', 'workflow', 'release-readiness', 12, { toolName: 'Workflow', workflowName: 'release-readiness' }),
      task('m1', 'bash', 'Watch CI on the branch', 9, { toolName: 'Monitor' }),
      task('b1', 'bash', 'pnpm dev', 31, { command: 'pnpm dev' }),
    ],
  });
}

export const before = async (page: Page) => {
  await stubUsage(page);
  await stubCapabilities(page);
};

export async function seed(ctx: CaptureContext): Promise<void> {
  const { chats, atlas } = await seedWorkbench(ctx.page);
  ctx.vars['chat'] = chats.at(-1)!;
  ctx.vars['project'] = atlas;
}

/** Open tasks for the empty state to start from (K11). */
export async function seedTasks(projectId: string): Promise<void> {
  for (const title of [
    'Preview captures leave out native scrollbars',
    'Remember file tree expansion per project',
    'Auto mode is ignored after a resume',
  ]) {
    await daemonFetch('/api/plugins/todos/todos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, title }),
    });
  }
}

/** A small picture of a bar, for the image tile. */
export const CAPSULE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAAAoCAIAAADBrGu+AAAASklEQVR42u3VQQkAIBAAwctnKVteCvFhAkt4oDiwBea1MeZ6ugAAAAAAAAAAAAAAOAhoPUsDAAAAALgb4MQAAAAAAAAAAAAAnwA2nTjMhz2GqAEAAAAASUVORK5CYII=',
  'base64',
);

/** Runs the recording's first turn, so the session has a transcript and a context reading. */
export async function turn(page: Page, text: string): Promise<void> {
  await sendMessage(page, text);
  await waitForIdle(page);
}

export const menu = (
  id: string,
  caption: string,
  open: (ctx: CaptureContext) => Promise<void>,
  above = 420,
): CaptureState => ({
  id,
  caption,
  crop: around(above),
  wait: 500,
  setup: async (ctx) => {
    await escape(ctx.page);
    await open(ctx);
  },
});

export const narrow = (width: number, caption: string, id = `width-${width}`): CaptureState => ({
  id,
  caption,
  crop: around(12, 16, 0),
  wait: 600,
  setup: async ({ page }) => {
    await page.evaluate((px) => {
      for (const part of ['chat-composer-frame', 'composer-bottom-strip']) {
        const element = document.querySelector<HTMLElement>(`[data-testid="${part}"]`);
        if (!element) continue;
        element.style.maxWidth = `${px}px`;
        element.style.minWidth = '0';
      }
    }, width);
    await parkPointer(page);
  },
});

/** The turn folds its work away when it ends, unless the task asked first: show it either way. */
export async function unfoldAgents(page: Page): Promise<void> {
  await settled(page);
  const work = page.getByRole('button', { name: /^Worked for .*2 agents/ });
  if ((await work.getAttribute('aria-expanded')) === 'false') await work.click();
  await page.getByText('Started 2 agents').waitFor();
  await settled(page);
  await page.locator('[data-transcript-scroller]').evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
}
