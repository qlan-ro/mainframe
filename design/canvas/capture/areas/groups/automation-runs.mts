import { openView } from '../../../../../packages/e2e/helpers/tauri/navigation.js';
import { readFileSync } from 'node:fs';
import type { AutomationCreateInput } from '../../../../../packages/ui/src/features/automations/contract.js';
import { buildDemoRuns } from '../../../../../packages/ui/src/features/automations/fixtures/run-seeds.js';
import { CAPTURE_TIME } from '../../determinism.mts';
import { parkPointer, seedWorkbench, stub, stubUsage } from '../../seed.mts';
import type { CaptureArea, CaptureContext, CaptureState } from '../../types.mts';

type Page = CaptureContext['page'];
const DAY = 86_400_000;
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
  createdAt: time - DAY,
  updatedAt: time - DAY,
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
  await openView(page, 'automations');
  await page.getByTestId(row(review.id)).waitFor();
  await parkPointer(page);
}
const overview = 'automations-runs-overview';
const control = (id: string) => `[data-testid="${id}"]`;

function pick(id: string, caption: string, automation: string, run?: string): CaptureState {
  return {
    id,
    caption,
    setup: async ({ page }) => {
      await page.getByTestId(row(automation)).click();
      const target = run ? runRow(run) : overview;
      await page.getByTestId(target).click();
      await page.locator(control(target) + '[aria-pressed=true]').waitFor();
      const body = run ? 'automations-run-step-' + timelines.get(run)![0]!.stepRef : 'automations-details-overview';
      await page.getByTestId(body).waitFor();
      await parkPointer(page);
    },
  };
}

const list = { id: 'list', caption: 'Library' };
const traces: Record<string, CaptureState> = {
  [running.id]: pick('running', 'Agent working', sweep.id, running.id),
  [waiting.id]: pick('awaiting', 'Waiting for an answer', ship.id, waiting.id),
  succeeded: pick('completed', 'Completed', review.id, 'succeeded'),
  pause: pick('parked', 'Waiting for the build', parked.id, 'pause'),
  answered: pick('answered', 'Answered and finished', ship.id, 'answered'),
  [failed.id]: pick('failed', 'Checkout failed', review.id, failed.id),
  cancelled: pick('cancelled', 'Cancelled', review.id, 'cancelled'),
};

function flow(): CaptureState[] {
  const views = records.map(({ name, id }) => {
    const summary = pick(name.replaceAll(/\W/g, '') + 'Overview', name + ' overview', id);
    const history = runs.filter((run) => run.automationId === id).sort((a, b) => b.startedAt - a.startedAt);
    const latest = history[0];
    return { selector: control(row(id)), summary, history, landing: latest ? traces[latest.id]!.id : summary.id };
  });
  const sidebar = Object.fromEntries(views.map(({ selector, landing }) => [selector, landing]));
  const states: CaptureState[] = [{ ...list, links: sidebar }];
  for (const { selector, summary, history } of views) {
    const links = { ...sidebar, [selector]: summary.id, [control(overview)]: summary.id };
    for (const run of history) links[control(runRow(run.id))] = traces[run.id]!.id;
    states.push({ ...summary, links }, ...history.map((run) => ({ ...traces[run.id]!, links })));
  }
  return states;
}

export function addRuns(area: CaptureArea) {
  const add = (name: string, states: CaptureState[], interactive = false) => {
    const file = 'Automations-' + name;
    area.boards.push({ file, title: 'Automations · ' + name, width: 3072, interactive, bare: states.length === 1 });
    area.groups.push({ board: file, seed, before: fixture, states });
  };
  add('List', [list]);
  add('Flow', flow(), true);
  add('Run', [
    traces[running.id]!,
    traces[waiting.id]!,
    traces.succeeded!,
    traces.pause!,
    traces.answered!,
    {
      id: 'answer-detail',
      caption: 'Answer details',
      setup: ({ page }) => page.getByTestId('automations-run-step-ask-ado-link-toggle').click(),
    },
    traces[failed.id]!,
    traces.cancelled!,
    { ...pick('runs', 'Recent runs', review.id), crop: 'automations-recent-runs' },
    {
      id: 'hover',
      caption: 'Run under the pointer',
      crop: 'automations-recent-runs',
      setup: ({ page }) => page.getByTestId(runRow(failed.id)).hover(),
    },
  ]);
}
