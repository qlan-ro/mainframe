import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { CaptureArea, CaptureContext, CaptureState } from '../types.mts';
import { WORK_DIR } from '../isolation.mts';
import { parkPointer } from '../seed.mts';

async function mount({ page }: CaptureContext, variant: string) {
  const entry = join(WORK_DIR, 'examples/examples.js');
  if (!existsSync(entry))
    execFileSync(process.execPath, [join(import.meta.dirname, 'build.mjs')], { stdio: 'inherit' });
  const links = await page.locator('link[rel=stylesheet]').evaluateAll((all) => all.map((link) => link.outerHTML));
  await page.route('**/__examples.js', (route) => route.fulfill({ path: entry, contentType: 'text/javascript' }));
  await page.route('**/__examples', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body:
        '<!doctype html>' +
        links.join('') +
        '<div id="root"></div><script type="module" src="/__examples.js"></script>',
    }),
  );
  await page.goto(new URL('/__examples#' + variant, page.url()).href);
  await parkPointer(page);
}
function register(area: CaptureArea, board: string, title: string, id: string, width: number, states: CaptureState[]) {
  area.boards.push({ file: board, title, width: 2 * width + 160 });
  area.groups.push({ board, viewport: { width, height: 900 }, seed: (ctx) => mount(ctx, id), states });
}
export function addNotices(area: CaptureArea) {
  register(area, 'Chat-RequestToasts', 'Pending requests', 'toasts', 460, [
    {
      id: 'separate',
      caption: 'A permission request with two more waiting',
      setup: async ({ page }) => {
        await page.getByTestId('request-toast-waiting').click();
        await page.locator('[data-testid^="request-toast-pick-"]').last().click();
        await parkPointer(page);
      },
      wait: 1100,
    },
  ]);
  register(area, 'Chat-RequestToastsGrouped', 'Requests from one session', 'group', 460, [
    {
      id: 'summary',
      caption: 'One request open, three more waiting',
      setup: ({ page }) => page.getByTestId('request-toast-waiting').waitFor(),
      wait: 1000,
    },
    {
      id: 'requests',
      caption: 'Choose which request to answer next',
      setup: ({ page }) => page.getByTestId('request-toast-waiting').click(),
      wait: 1000,
    },
  ]);
}
export function addSecondMac(area: CaptureArea) {
  for (const [id, width, ready, caption] of [
    ['second-mac-settings', 760, 'credentials-request-req-1', '**Another Mac.** It approves its own requests.'],
    ['second-mac-session', 760, 'credential-toast-open', '**Its request** in the session and as a notification.'],
  ] as const)
    area.groups.push({
      board: 'Settings-Credentials',
      viewport: { width, height: 560 },
      seed: (ctx) => mount(ctx, id),
      states: [{ id, caption, setup: ({ page }) => page.getByTestId(ready).waitFor(), wait: 1000 }],
    });
}
export function addMessages(area: CaptureArea) {
  for (const [name, title, id, ready] of [
    ['Checkpoints', 'Transcript dividers', 'markers', 'idle-compaction-idle'],
    ['AgentPrompts', 'Prompts from other sessions', 'prompts', 'chat-agent-message-card-4'],
  ] as const) {
    register(area, 'Chat-Thread' + (name === 'Checkpoints' ? '-' : '') + name, title, id, 740, [
      { id, caption: title, crop: 'examples', setup: ({ page }) => page.getByTestId(ready).waitFor(), wait: 800 },
    ]);
  }
}
