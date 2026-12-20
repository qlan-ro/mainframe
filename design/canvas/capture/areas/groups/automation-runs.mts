import { readFileSync } from 'node:fs';
import type { AutomationCreateInput } from '../../../../../packages/ui/src/features/automations/contract.js';
import { buildDemoRuns } from '../../../../../packages/ui/src/features/automations/fixtures/run-seeds.js';
import { CAPTURE_TIME } from '../../determinism.mts';
import { parkPointer, seedWorkbench, stub, stubUsage } from '../../seed.mts';
import type { CaptureArea, CaptureContext, CaptureState } from '../../types.mts';

type Page = CaptureContext['page'];
const time = CAPTURE_TIME - 120_000;
const AUTOMATION_FIXTURES = [
  'daily-health-log',
  'daily-standup',
  'pr-auto-review',
  'morning-pr-sweep',
  'ship-work',
  'daily-feature-spike',
  'release-digest',
].map(
  (name) =>
    JSON.parse(
      readFileSync(
        new URL('../../../../../packages/types/fixtures/automations/' + name + '.json', import.meta.url),
        'utf8',
      ),
    ) as AutomationCreateInput,
);
const records = AUTOMATION_FIXTURES.map((row, i) => ({
  ...row,
  id: 'sample-' + i,
  projectId: null,
  enabled: true,
  createdAt: time,
  updatedAt: time,
}));
const review = records.find((r) => r.name === 'PR auto-review')!;
const ship = records.find((r) => r.name === 'Ship work')!;
const sweep = records.find((r) => r.name === 'Morning PR sweep')!;
const parked = {
  ...ship,
  id: 'backoff',
  name: 'Wait for the build',
  description: 'Give the build two minutes to start.',
  definition: { triggers: [], steps: [{ id: 'delay', kind: 'wait' as const, seconds: 120 }] },
};
records.push(parked);
const row = (id: string) => 'automations-sidebar-row-' + id;
const runRow = (id: string) => 'automations-runs-row-' + id;
let sequence = 0;
const { runs, timelines, interactions } = buildDemoRuns(
  records,
  (name) => name + sequence++,
  () => time,
);
const running = runs.find((r) => r.status === 'running')!;
const waiting = runs.find((r) => r.status === 'waiting')!;
const failed = runs.find((r) => r.status === 'failed')!;
for (const status of ['succeeded', 'cancelled'] as const) {
  const run = { ...failed, id: status, status, error: null, startedAt: time - 180_000, finishedAt: time - 150_000 };
  runs.push(run);
  timelines.set(
    status,
    timelines
      .get(failed.id)!
      .map((step) => ({ ...step, status: status === 'succeeded' ? 'succeeded' : 'skipped', error: undefined })),
  );
}
runs.push({ ...waiting, id: 'pause', automationId: parked.id, startedAt: time + 45_000 });
timelines.set('pause', [
  { stepRef: 'delay', stepId: 'delay', kind: 'wait', status: 'waiting', startedAt: time + 45_000 },
]);
runs.push({ ...waiting, id: 'answered', status: 'succeeded', startedAt: time - 200_000, finishedAt: time - 180_000 });
timelines.set(
  'answered',
  timelines.get(waiting.id)!.map((step) => ({
    ...step,
    status: 'succeeded',
    interactionId: undefined,
    outputPreview: step.kind === 'ask_me' ? 'Use the existing item.' : undefined,
  })),
);
async function fixture(page: Page) {
  await stubUsage(page);
  await stub(page, /\/api\/automations(\?|$)/, records);
  await stub(page, /\/api\/automation-interactions(\?|$)/, interactions);
  for (const record of records) {
    await stub(page, '**/api/automations/' + record.id, record);
    await stub(
      page,
      '**/api/automations/' + record.id + '/runs',
      runs.filter((run) => run.automationId === record.id),
    );
  }
  for (const run of runs)
    await stub(page, '**/api/automation-runs/' + run.id, { run, timeline: timelines.get(run.id) });
}
async function seed({ page }: CaptureContext) {
  await seedWorkbench(page);
  await page.getByTestId('shell-rail-automations').click();
  await page.getByTestId(row(review.id)).waitFor();
  await parkPointer(page);
}
const links = {
  ['[data-testid=' + row(review.id) + ']']: 'selected',
  ['[data-testid=' + row(ship.id) + ']']: 'awaiting',
  ['[data-testid=' + row(sweep.id) + ']']: 'running',
  '[data-testid=automations-runs-row-succeeded]': 'completed',
  '[data-testid=automations-runs-overview]': 'selected',
};
function pick(id: string, caption: string, automation: string, run?: string): CaptureState {
  return {
    id,
    caption,
    setup: async ({ page }) => {
      await page.getByTestId(row(automation)).click();
      if (run) {
        await page.getByTestId(runRow(run)).click();
        await page.getByTestId('automations-run-timeline').waitFor();
      }
      await parkPointer(page);
    },
  };
}
const views = [
  { id: 'list', caption: 'Library' },
  pick('selected', 'Overview', review.id),
  pick('running', 'Agent working', sweep.id, running.id),
  pick('awaiting', 'Waiting for an answer', ship.id, waiting.id),
  pick('completed', 'Completed', review.id, 'succeeded'),
];
export function addRuns(area: CaptureArea) {
  const add = (name: string, states: CaptureState[], interactive = false) => {
    const file = 'Automations-' + name;
    area.boards.push({ file, title: 'Automations · ' + name, width: 3072, interactive, bare: states.length === 1 });
    area.groups.push({ board: file, seed, before: fixture, states });
  };
  add('List', views.slice(0, 1));
  add(
    'Flow',
    views.map((view) => ({ ...view, links })),
    true,
  );
  add('Run', [
    ...views.slice(2),
    pick('parked', 'Waiting for the build', parked.id, 'pause'),
    pick('answered', 'Answered and finished', ship.id, 'answered'),
    {
      id: 'answer-detail',
      caption: 'Answer details',
      setup: ({ page }) => page.getByTestId('automations-run-step-ask-ado-link-toggle').click(),
    },
    pick('failed', 'Checkout failed', review.id, failed.id),
    pick('cancelled', 'Cancelled', review.id, 'cancelled'),
    { ...pick('runs', 'Recent runs', review.id), crop: 'automations-runs-column' },
    {
      id: 'hover',
      caption: 'Run under the pointer',
      crop: 'automations-runs-column',
      setup: ({ page }) => page.getByTestId(runRow(failed.id)).hover(),
    },
  ]);
}
