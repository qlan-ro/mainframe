import { fetchRoute } from '../../../../../packages/e2e/fixtures/daemon.js';
import { openView } from '../../../../../packages/e2e/helpers/tauri/navigation.js';
import { escape, fail, parkPointer, reload, seedWorkbench, stubUsage } from '../../seed.mts';
import { TYPE_NAMES } from '../../../../../packages/ui/src/features/tasks/task-names.js';
import { settled } from '../../settled.mts';
import type { CaptureArea, CaptureContext, CaptureState } from '../../types.mts';
type Page = CaptureContext['page'];
const click = (p: Page, id: string) => p.getByTestId('tasks-' + id).click();

async function open({ page }: CaptureContext) {
  await seedWorkbench(page);
  await openView(page, 'tasks');
  await page.getByTestId('tasks-board').waitFor();
}
/** The board as after a start, without the notices of an earlier state. */
export async function reopen(page: Page) {
  await reload(page);
  await openView(page, 'tasks');
  await page.getByTestId('tasks-board').waitFor();
}
async function create(page: Page, title: string) {
  await click(page, 'sidebar-new');
  await page.getByTestId('tasks-edit-title').fill(title);
}
async function populated(ctx: CaptureContext) {
  await open(ctx);
  const { page } = ctx;
  await create(page, 'Fix the login redirect');
  await page.getByTestId('tasks-label-input').fill('authentication');
  await page.keyboard.press('Enter');
  await click(page, 'edit-save');
  await page.getByTestId('tasks-card-1').waitFor();
  await create(page, 'Document the callback URL');
  await click(page, 'edit-status-in_progress');
  await click(page, 'edit-save');
  await page.getByTestId('tasks-card-2').waitFor();
  await parkPointer(page);
}
function shot(id: string, caption: string, setup: (p: Page) => Promise<void>, crop?: string): CaptureState {
  return { id, caption, setup: ({ page }) => setup(page), crop, pad: crop ? 12 : 0 };
}
const details = [
  shot('edit-modal', 'New task', (p) => create(p, 'Check for duplicate callbacks')),
  shot('edit-type', 'Choose the task type', (p) => click(p, 'edit-type')),
  shot('edit-priority', 'Set priority to High', async (p) => {
    await p.keyboard.press('Escape');
    await click(p, 'edit-priority-high');
  }),
  shot('edit-status', 'Mark the task in progress', (p) => click(p, 'edit-status-in_progress')),
  shot('label-autocomplete', 'Complete a label', async (p) => {
    await p.getByTestId('tasks-label-input').fill('auth');
  }),
  shot('dependency-picker', 'Choose a dependency', async (p) => {
    await click(p, 'dep-input');
    await p.getByTestId('tasks-dep-opt-1').waitFor();
  }),
  shot('not-saved', 'Cancel asks nothing. Reopen brings the form back as it was', async (p) => {
    await click(p, 'edit-title');
    await p.getByRole('button', { name: 'Cancel', exact: true }).click();
    await p.getByText('New task wasn’t saved').waitFor();
    await parkPointer(p);
  }),
  shot('filter-project', 'Show the tasks of one project', async (p) => {
    await reopen(p);
    await settled(p);
    await click(p, 'filter-project');
    await p.getByTestId('tasks-filter-options-project').waitFor();
  }),
  shot('sort-menu', 'Sort tasks', async (p) => {
    await p.keyboard.press('Escape');
    await click(p, 'sort');
  }),
  shot('quick-dialog', 'Quick task', async (p) => {
    await p.keyboard.press('Escape');
    await p.keyboard.press('Meta+Shift+T');
    await p.getByTestId('tasks-quick-dialog').waitFor();
    if (await p.getByTestId('tasks-quick-project-pick').isVisible())
      await p.locator('[data-testid^="tasks-quick-project-"]').filter({ hasText: 'atlas-web' }).last().click();
    await p.getByTestId('tasks-quick-title').waitFor();
  }),
  shot('quick-resume', 'Reopen Quick task with the unfinished title intact', async (p) => {
    await p.getByTestId('tasks-quick-title').fill('Review the callback logs');
    await escape(p);
    await p.keyboard.press('Meta+Shift+T');
    await p.getByTestId('tasks-quick-title').waitFor();
  }),
  shot('quick-project', 'Choose another project without closing Quick task', async (p) => {
    await click(p, 'quick-change-project');
    await p.getByRole('listbox').waitFor();
  }),
  shot('no-matches', 'No matching tasks', async (p) => {
    await p.keyboard.press('Escape');
    await p.getByRole('listbox').waitFor({ state: 'detached' });
    await escape(p);
    await p.getByTestId('tasks-filter-search').fill('deployment');
  }),
];
const types = Object.keys(TYPE_NAMES) as (keyof typeof TYPE_NAMES)[];
export function addTasks(area: CaptureArea) {
  area.boards.push({ file: 'Tasks-Board', title: 'Tasks board', width: 1440, bare: true });
  for (const name of ['Details', 'Cards', 'Types'])
    area.boards.push({ file: 'Tasks-' + name, title: 'Tasks · ' + name, width: 3072 });
  const group = (board: string, seed: (ctx: CaptureContext) => Promise<void>, states: CaptureState[]) => {
    area.groups.push({ board: 'Tasks-' + board, before: stubUsage, seed, states });
  };
  group('Board', populated, [{ id: 'board' }]);
  group('Cards', populated, [
    { id: 'cards-window', caption: 'Task cards' },
    shot('cards-window-hover', 'Card actions', (p) => p.getByTestId('tasks-card-1').hover()),
    shot('read-task', 'Read a task', (p) => click(p, 'card-1')),
  ]);
  group('Errors', populated, [
    shot('task-conflict', 'Another edit changed the description. Choose which version to save.', async (p) => {
      await click(p, 'card-1');
      await fail(p, /\/plugins\/todos\/todos\/[^/?]+\/attachments$/, 'Images unavailable.');
      await click(p, 'read-edit');
      await p.getByTestId('tasks-edit-body').fill('Check the callback on desktop and mobile.');
      await p.route(
        /\/plugins\/todos\/todos\/[^/?]+$/,
        (route) => route.fulfill({ status: 409, json: { error: 'The task changed.' } }),
        { times: 1 },
      );
      await p.route(
        /\/plugins\/todos\/todos\?/,
        async (route) => {
          const response = await fetchRoute(route);
          const { todos } = await response.json();
          for (const task of todos) if (task.number === 1) task.body = 'Use a private window.';
          await route.fulfill({ response, json: { todos } });
        },
        { times: 1 },
      );
      await click(p, 'edit-save');
      await p.getByTestId('confirm-dialog-cancel').waitFor();
      await parkPointer(p);
    }),
    shot('task-deleted', 'Keep the draft when the task was deleted elsewhere.', async (p) => {
      await p.getByTestId('confirm-dialog-cancel').click();
      await p.route(
        /\/plugins\/todos\/todos\/[^/?]+$/,
        (route) => route.fulfill({ status: 404, json: { error: 'Not found' } }),
        { times: 1 },
      );
      await click(p, 'edit-save');
      await p.getByRole('button', { name: 'Save as new task' }).waitFor();
      await parkPointer(p);
    }),
    shot('task-missing-images', 'Confirm before saving a copy without unavailable images.', async (p) => {
      await click(p, 'edit-save');
      await p.getByTestId('confirm-dialog-confirm').waitFor();
      await parkPointer(p);
    }),
  ]);
  group('Details', open, [{ id: 'empty-columns', caption: 'Before the first task' }]);
  group('Details', populated, [
    { id: 'empty-column', caption: 'Empty column', crop: 'tasks-column-done', pad: 8 },
    ...details,
  ]);
  group(
    'Types',
    open,
    types.map((type, i) => ({
      ...shot(
        'type-' + type,
        TYPE_NAMES[type],
        async (p) => {
          if (!i) await create(p, 'Update the release notes');
          await click(p, 'edit-type');
          await p.getByRole('option', { name: TYPE_NAMES[type], exact: true }).click();
          await parkPointer(p);
        },
        'tasks-edit-type',
      ),
      pad: 4,
    })),
  );
}
