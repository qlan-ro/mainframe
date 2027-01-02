import { openView } from '../../../../../packages/e2e/helpers/tauri/navigation.js';
import { parkPointer, seedWorkbench, stubUsage } from '../../seed.mts';
import { settled } from '../../settled.mts';
import type { CaptureArea, CaptureContext, CaptureState } from '../../types.mts';

type Page = CaptureContext['page'];
const click = (p: Page, id: string) => p.getByTestId('automations-' + id).click();
const suffix = (p: Page, end: string) => p.locator('[data-testid$="-' + end + '"]').first();
const add = 'recipe-root-add';

async function seed({ page }: CaptureContext) {
  await seedWorkbench(page);
  await openView(page, 'automations');
  await settled(page);
  await click(page, 'sidebar-new');
  await suffix(page, 'prompt').fill('Review the new releases and list what changed');
  await parkPointer(page);
}
export async function step(p: Page, kind: string) {
  await click(p, add);
  await click(p, add + '-' + kind);
  await parkPointer(p);
}
async function trigger(p: Page, kind: string) {
  await click(p, 'when-add');
  await click(p, 'when-add-' + kind);
  await parkPointer(p);
}
const schedule = (p: Page) => p.locator('[data-testid^="automations-trigger-"][data-testid$="-toggle"]').click();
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
    await p.keyboard.press('Escape');
    await suffix(p, 'var-picker').click();
  }),
  shot('schedule-picker', 'Choose a schedule', async (p) => {
    await p.keyboard.press('Escape');
    await schedule(p);
    await suffix(p, 'schedule-frequency').click();
    await p.getByRole('listbox').waitFor();
  }),
  shot('webhook', 'A webhook as a second trigger', async (p) => {
    await p.keyboard.press('Escape');
    await trigger(p, 'webhook');
  }),
  shot('add-structure-menu', 'Structure options', async (p) => {
    await click(p, add);
    await p.getByTestId('automations-' + add + '-verb-parallel').hover();
  }),
  shot('structure-middle', 'Conditional steps', async (p) => {
    await click(p, add + '-verb-if');
    await step(p, 'verb-notify');
  }),
];
const extras = [
  shot('notify-config', 'Notification settings', (p) => step(p, 'verb-notify')),
  shot('trigger-preset', 'Daily schedule, as a new automation starts', schedule),
  shot('trigger-once', 'Run once', async (p) => {
    await suffix(p, 'schedule-frequency').click();
    await suffix(p, 'schedule-frequency-option-once').click();
    // The daemon checks this against the real clock, not the capture's.
    await p.getByLabel('Date and time').fill('2030-01-07T09:00');
  }),
  shot('trigger-menu', 'Add a trigger', (p) => click(p, 'when-add')),
];
const steps = [
  shot('steps', 'Automation steps', async (p) => {
    // A new step arrives open, like the first one.
    await setup(p);
    for (const [index, kind] of ['action-run_command', 'verb-ask_me', 'verb-notify'].entries()) {
      await step(p, kind);
      await setup(p, index + 1);
    }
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
  shot('validation', 'What is missing stands beside the step. Its name in the bar opens it', async (p) => {
    await setup(p, 2);
    await setup(p, 3);
    await click(p, 'editor-issue-0');
    await parkPointer(p);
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
  register('Steps', steps);
}
