#!/usr/bin/env node
// `pnpm ci:first-attempt [--days 14]`: how many PR heads passed every required check on the first attempt, and what broke the others.
import { appendFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { REQUIRED, countFirstAttempts } from './first-attempt-count.mjs';
import { ghIn } from './github.mjs';

const FAILED = ['failure', 'timed_out'];
const SHOWN = 25;
const gh = ghIn(process.cwd());
const lines = async (path, jq) =>
  (await gh('api', '--paginate', `repos/{owner}/{repo}/${path}`, '--jq', jq))
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));

async function inBatches(items, size, work) {
  const results = [];
  for (let i = 0; i < items.length; i += size) results.push(...(await Promise.all(items.slice(i, i + size).map(work))));
  return results;
}

const runsOf = (workflow, since) =>
  lines(
    `actions/workflows/${workflow}/runs?event=pull_request&per_page=100&created=%3E%3D${since}`,
    `.workflow_runs[] | {id, workflow: "${workflow}", sha: .head_sha, branch: .head_branch, actor: .actor.login, created: .created_at, attempt: .run_attempt, last: .conclusion}`,
  );

const jobsOf = (run, attempt) =>
  lines(
    `actions/runs/${run.id}/attempts/${attempt}/jobs?per_page=100`,
    '.jobs[] | {id, name, conclusion, step: ([.steps[]? | select(.conclusion == "failure") | .name] | first)}',
  );

/** Newer versions of gh refuse colours without the flag, and older ones do not know it. */
async function logOf(job) {
  const path = `repos/{owner}/{repo}/actions/jobs/${job.id}/logs`;
  return gh('api', '--allow-escape-sequences', path)
    .catch(() => gh('api', path))
    .catch(() => '');
}

/** Adds the outcome of attempt 1 and, when it did not pass, its failed jobs. */
async function firstAttempt(run) {
  const first =
    run.attempt === 1 ? run.last : (await lines(`actions/runs/${run.id}/attempts/1`, '{conclusion}'))[0].conclusion;
  if (![...FAILED, 'cancelled'].includes(first)) return { ...run, first };
  // Whoever cancels a run cancels its jobs. In a failed run a cancelled job ran out of time.
  const broken = first === 'cancelled' ? FAILED : [...FAILED, 'cancelled'];
  const later = run.attempt > 1 ? await jobsOf(run, run.attempt) : [];
  const failed = (await jobsOf(run, 1)).filter(({ conclusion }) => broken.includes(conclusion));
  const failures = await Promise.all(
    failed.map(async (job) => ({
      name: job.name,
      step: job.conclusion === 'cancelled' ? 'cancelled' : job.step,
      log: await logOf(job),
      passedLater: later.some(({ name, conclusion }) => name === job.name && conclusion === 'success'),
    })),
  );
  return { ...run, first, failures };
}

const share = ({ passed, finished }) =>
  `${passed} of ${finished}${finished ? ` (${Math.round((100 * passed) / finished)}%)` : ''}`;
const list = (entries) =>
  entries
    .slice(0, SHOWN)
    .map(({ cause, heads }) => `- ${heads} × ${cause}`)
    .join('\n') + (entries.length > SHOWN ? `\n- and ${entries.length - SHOWN} more` : '');

function markdown(days, report) {
  return [
    `## First-attempt CI success, last ${days} days`,
    '',
    `- PR heads that passed every required check on the first attempt: **${share(report.all)}**`,
    `- The first head of each PR: **${share(report.firstHeads)}**`,
    `- Left out: ${report.superseded} heads replaced or unfinished, ${report.botHeads} heads of Dependabot and release PRs`,
    '',
    '### What failed, by number of heads',
    '',
    list(report.causes) || 'Nothing.',
    '',
    '### Flaky: passed on a rerun of the same commit',
    '',
    list(report.flaky) || 'Nothing.',
    '',
  ].join('\n');
}

const { values } = parseArgs({ options: { days: { type: 'string', default: '14' } } });
const days = Number(values.days);
if (!Number.isInteger(days) || days < 1) throw new Error('--days takes a whole number of days');
const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

const found = (await Promise.all(REQUIRED.map((workflow) => runsOf(workflow, since)))).flat();
const runs = await inBatches(found, 8, firstAttempt);
const prs = JSON.parse(
  await gh(
    'pr',
    'list',
    '--state',
    'all',
    '--limit',
    '1000',
    '--search',
    `created:>=${since}`,
    '--json',
    'headRefName',
  ),
).map(({ headRefName }) => ({ branch: headRefName }));
const text = markdown(days, countFirstAttempts(runs, prs));
process.stdout.write(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
