import { failedTests } from './failures.mjs';

/** The workflows behind the required checks. pr-release-gate.yml is left out: it is skipped except on the release PR. */
export const REQUIRED = ['pr.yml', 'pr-design.yml'];

const FINISHED = ['success', 'failure', 'timed_out', 'startup_failure', 'action_required'];
/** They only repeat what other jobs report. */
const SUMMARIES = /^(Required checks|e2e-mock \/ e2e-mock)$/;
/** A replaced run says nothing, unless a check had failed by then. */
const hasFinished = ({ first, failures = [] }) =>
  FINISHED.includes(first) || (first === 'cancelled' && failures.some(({ name }) => !SUMMARIES.test(name)));
const isBot = (run) => /\[bot\]$/.test(run.actor) || /^(dependabot|changeset-release|release)\//.test(run.branch);

const DESIGN_REASONS = [
  ['stale desktop boards', /Desktop capture inputs changed|differs from the last desktop capture/],
  ['UI change without a board or brief', /UI code changed in these areas/],
];

/** What broke a failed job: its tests when the log names them, else its step. */
export function causesOf({ name, step, log }) {
  const job = name.replace(/^suites \/ (javascript \/ )?/, '').replace(/ \(\d+\/\d+\)$/, '');
  const design = DESIGN_REASONS.filter(([, pattern]) => pattern.test(log ?? '')).map(([reason]) => reason);
  const details = design.length ? design : failedTests(log ?? '');
  return (details.length ? details : [step ?? 'did not start']).map((detail) => `${job} / ${detail}`);
}

/** The first finished run of each required workflow, or undefined while one of them has none. */
function firstRuns(runs) {
  const first = REQUIRED.map(
    (workflow) =>
      runs
        .filter((run) => run.workflow === workflow && hasFinished(run))
        .sort((a, b) => a.created.localeCompare(b.created))[0],
  );
  return first.every(Boolean) ? first : undefined;
}

function ranked(entries) {
  const counts = new Map();
  for (const { cause, sha } of entries) counts.set(cause, (counts.get(cause) ?? new Set()).add(sha));
  return [...counts]
    .map(([cause, heads]) => ({ cause, heads: heads.size }))
    .sort((a, b) => b.heads - a.heads || a.cause.localeCompare(b.cause));
}

const rate = (heads) => ({ finished: heads.length, passed: heads.filter(({ passed }) => passed).length });

/**
 * `runs`: { id, workflow, sha, branch, actor, created, first, failures }, where `first` is the conclusion of attempt 1
 * and `failures` its failed jobs: { name, step, log, passedLater }. `prs`: { branch, created } of the period.
 */
export function countFirstAttempts(runs, prs) {
  const people = runs.filter((run) => !isBot(run));
  const bySha = Map.groupBy(people, (run) => run.sha);
  const heads = [...bySha].map(([sha, group]) => {
    const first = firstRuns(group);
    const created = group.map((run) => run.created).sort()[0];
    return { sha, branch: group[0].branch, created, first, passed: first?.every((run) => run.first === 'success') };
  });
  const finished = heads.filter(({ first }) => first);
  const opening = prs.flatMap(({ branch }) =>
    heads
      .filter((head) => head.branch === branch)
      .sort((a, b) => a.created.localeCompare(b.created))
      .slice(0, 1),
  );
  const broken = finished.flatMap(({ sha, first }) => {
    const jobs = first.flatMap((run) => run.failures ?? []);
    const telling = jobs.filter(({ name }) => !SUMMARIES.test(name));
    return (telling.length ? telling : jobs).flatMap((job) =>
      causesOf(job).map((cause) => ({ cause, sha, flaky: job.passedLater })),
    );
  });
  return {
    all: rate(finished),
    firstHeads: rate(opening.filter(({ first }) => first)),
    superseded: heads.length - finished.length,
    botHeads: new Set(runs.filter(isBot).map(({ sha }) => sha)).size,
    causes: ranked(broken.filter(({ flaky }) => !flaky)),
    flaky: ranked(broken.filter(({ flaky }) => flaky)),
  };
}
