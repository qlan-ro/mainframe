import { parkPointer, seedWorkbench, stubUsage } from '../../seed.mts';
import type { CaptureArea, CaptureContext, CaptureState } from '../../types.mts';

type Page = CaptureContext['page'];
const click = (p: Page, id: string) => p.getByTestId('automations-' + id).click();
const suffix = (p: Page, end: string) => p.locator('[data-testid$="-' + end + '"]').first();
const add = 'recipe-root-add';

async function seed({ page }: CaptureContext) {
  await seedWorkbench(page);
  await page.getByTestId('shell-rail-automations').click();
  await click(page, 'sidebar-new');
  await page.getByTestId('automations-editor-name').fill('Review new releases');
}
async function step(p: Page, kind: string) {
  await click(p, add);
  await click(p, add + '-verb-' + kind);
  await parkPointer(p);
}
async function trigger(p: Page, kind: string) {
  await click(p, 'when-add');
  await click(p, 'when-add-' + kind);
  await parkPointer(p);
}
async function setup(p: Page, index = 0) {
  await p.locator('[data-testid^="automations-step-setup-"]').nth(index).click();
}
function shot(id: string, caption: string, show: (p: Page) => Promise<void>): CaptureState {
  return { id, caption, setup: ({ page }) => show(page) };
}
const pickers = [
  shot('project', 'Choose a project', (p) => click(p, 'editor-project')),
  shot('add-step-menu', 'Add a step', async (p) => {
    await p.keyboard.press('Escape');
    await click(p, add);
  }),
  shot('token-picker', 'Insert a variable', async (p) => {
    await click(p, add + '-verb-ask_agent');
    await setup(p);
    await suffix(p, 'var-picker').click();
  }),
  shot('schedule-picker', 'Choose a schedule', async (p) => {
    await p.keyboard.press('Escape');
    await trigger(p, 'schedule');
    await suffix(p, 'schedule-preset').click();
  }),
  shot('webhook', 'Webhook', async (p) => {
    await p.keyboard.press('Escape');
    await trigger(p, 'webhook');
  }),
  shot('add-structure-menu', 'Structure options', async (p) => {
    await click(p, add);
    await p.getByTestId('automations-' + add + '-verb-parallel').hover();
  }),
  shot('structure-middle', 'Conditional steps', async (p) => {
    await click(p, add + '-verb-if');
    await step(p, 'notify');
  }),
];
const extras = [
  shot('notify-config', 'Notification settings', async (p) => {
    await step(p, 'notify');
    await setup(p);
  }),
  shot('trigger-preset', 'Daily schedule', (p) => trigger(p, 'schedule')),
  shot('trigger-once', 'Run once', (p) => suffix(p, 'schedule-mode-once').click()),
  shot('trigger-menu', 'Add a trigger', (p) => click(p, 'when-add')),
];
const loops = [
  shot('loop-condition', 'A loop condition uses the steps it repeats', async (p) => {
    await step(p, 'loop');
    const loop = (end: string) => p.locator('[data-testid^="automations-loop-recipe-"][data-testid$="-' + end + '"]');
    // The tooltip of the button used last covers the next one, so a click would wait.
    await loop('add').press('Enter');
    await loop('add-verb-ask_agent').click();
    await p.locator('[data-testid^="automations-condition-add-"]').press('Enter');
    await suffix(p, 'token-picker').click();
  }),
];
const steps = [
  shot('steps', 'Automation steps', async (p) => {
    for (const kind of ['ask_agent', 'run_action', 'ask_me', 'notify']) await step(p, kind);
  }),
  shot('agent-command-config', 'Agent and action', async (p) => {
    await setup(p);
    await setup(p, 1);
  }),
  shot('form-notify-config', 'Form and notification', async (p) => {
    await setup(p);
    await setup(p, 1);
    await setup(p, 2);
    await setup(p, 3);
  }),
  shot('validation', 'Missing fields', async (p) => {
    await p.getByTestId('automations-editor-name').clear();
    await p.getByTestId('automations-editor-issues').waitFor();
  }),
];
export function addEditor(area: CaptureArea) {
  const register = (file: string, states: CaptureState[]) => {
    const board = 'Automations-' + file;
    area.boards.push({ file: board, title: 'Automations · ' + file, width: 3072 });
    area.groups.push({ board, before: stubUsage, seed, states });
  };
  register('Pickers', pickers);
  register('Extras', extras);
  area.groups.push({ board: 'Automations-Extras', before: stubUsage, seed, states: loops });
  register('Steps', steps);
}
