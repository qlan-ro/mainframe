import { hideRightColumn } from '../../../../../packages/e2e/helpers/tauri/page-objects.js';
import { parkPointer } from '../../seed.mts';
import type { CaptureGroup } from '../../types.mts';
import { around, stubActivity, before, seed, turn, unfoldAgents } from './composer-fixtures.mts';

export const activity: CaptureGroup[] = [
  // ── The activity strip ───────────────────────────────────────────────────
  {
    board: 'Chat-Composer',
    launch: { recordingKey: 'composer-running', mockMaxDelayMs: 3_600_000 },
    before: async (page) => {
      await before(page);
      await stubActivity(page);
    },
    seed: async (ctx) => {
      await seed(ctx);
      await turn(ctx.page, 'Where does the quota reset?');
    },
    states: [
      {
        id: 'activity',
        caption:
          '**Ongoing work**, one row each, while the session column is closed (K2, K4). Open, the column lists it instead.',
        crop: around(16),
        setup: async ({ page }) => {
          await hideRightColumn(page);
          await page.getByTestId('composer-activity-strip').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'activity-folded',
        caption: '**Folded** to the first row and how many more there are (K5).',
        crop: around(16),
        setup: async ({ page }) => {
          await page.getByTestId('composer-activity-toggle').click();
          await parkPointer(page);
        },
      },
    ],
  },
  // ── Delegated work: rows with their own Stop, and needs you ──────────────
  {
    board: 'Chat-Composer',
    launch: { recordingKey: 'delegate-gate', mockMaxDelayMs: 2_500 },
    before,
    seed: async (ctx) => {
      await seed(ctx);
      await turn(ctx.page, 'Have another agent check the migration');
    },
    states: [
      {
        id: 'delegated-waiting',
        caption: '**A request shows above**, so the strip steps back: the row being answered is left out (K10).',
        crop: around(16),
        setup: async ({ page }) => {
          await page.getByText('1 more waiting').waitFor();
          await page.getByTestId('composer-activity-summary').waitFor();
          await unfoldAgents(page);
          await parkPointer(page);
        },
        wait: 600,
      },
      {
        id: 'delegated-expanded',
        caption: '**Unfolded while it waits**: the rest of the ongoing work.',
        crop: around(16),
        setup: async ({ page }) => {
          await page.getByTestId('composer-activity-gate-toggle').click();
          await parkPointer(page);
        },
      },
    ],
  },
  // ── Menus ────────────────────────────────────────────────────────────────
];
