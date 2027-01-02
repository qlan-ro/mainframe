import assert from 'node:assert/strict';
import test from 'node:test';

import { lastGreen, NIGHTLY, report, wasChecked } from './main-check.mjs';

const bot = { login: 'github-actions[bot]' };
const repo = { owner: 'org', repo: 'repo' };
const sha = (letter) => letter.repeat(40);

/** A repository whose main holds `commits`, newest first, as { letter, message, state }. */
function repository(commits, issues = []) {
  const states = new Map(commits.map(({ letter, state }) => [sha(letter), state]));
  const nightly = new Map();
  const comments = [];
  const jobs = [
    { name: 'UI: unit tests (1/10)', run_attempt: 1, conclusion: 'failure', html_url: 'https://example.test/job/1' },
    { name: 'Daemon: tests (server)', run_attempt: 1, conclusion: 'success', html_url: 'https://example.test/job/2' },
  ];
  const github = {
    paginate: async (list, options) => list(options),
    rest: {
      actions: { listJobsForWorkflowRun: async () => jobs },
      repos: {
        listCommits: async () => ({
          data: commits.map(({ letter, message }) => ({ sha: sha(letter), commit: { message } })),
        }),
        getCombinedStatusForRef: async ({ ref }) => {
          const state = states.get(ref);
          const other = { context: 'Another check', state: 'success' };
          const statuses = [
            other,
            { context: 'Nightly check', state: nightly.get(ref) },
            { context: 'Main check', state },
          ];
          return { data: { statuses: statuses.filter((status) => status.state) } };
        },
        createCommitStatus: async ({ sha: commit, state, context }) =>
          (context === 'Nightly check' ? nightly : states).set(commit, state),
      },
      issues: {
        listForRepo: async ({ state }) => issues.filter((issue) => issue.state === state && issue.user === bot),
        create: async (issue) => issues.push({ number: 100 + issues.length, state: 'open', user: bot, ...issue }),
        update: async ({ issue_number, ...change }) =>
          Object.assign(
            issues.find(({ number }) => number === issue_number),
            change,
          ),
        createComment: async ({ issue_number, body }) => comments.push([issue_number, body]),
      },
    },
  };
  const run = (letter, result, check) => {
    const details = { run_id: 42, attempt_number: 1, serverUrl: 'https://example.test' };
    return report(github, { ...repo, sha: sha(letter), result, ...details }, check);
  };
  return { github, issues, comments, states, jobs, run };
}

const history = () => [
  { letter: 'd', message: 'Bump @types/node to `24` (#4)\n\nBody text' },
  { letter: 'c', message: 'Fix the sidebar (#3)' },
  { letter: 'b', message: 'Add a page (#2)', state: 'success' },
  { letter: 'a', message: 'Start (#1)', state: 'success' },
];

test('a commit counts as checked only when a full run finished on it', async () => {
  const main = repository(history());
  assert.equal(await wasChecked(main.github, repo, sha('b')), true);
  assert.equal(await wasChecked(main.github, repo, sha('d')), false);
  await main.run('d', 'cancelled');
  assert.equal(await wasChecked(main.github, repo, sha('d')), false);
  assert.deepEqual(main.issues, []);
  await main.run('d', 'failure');
  assert.equal(await wasChecked(main.github, repo, sha('d')), true);
});

test('a failure opens one issue with the failed jobs and the merges since the last green run', async () => {
  const main = repository(history());
  await main.run('d', 'failure');
  await main.run('d', 'failure');
  assert.equal(main.issues.length, 1);
  const { body } = main.issues[0];
  assert.match(body, /UI: unit tests \(1\/10\)/);
  assert.doesNotMatch(body, /Daemon: tests/);
  assert.match(body, /Fix the sidebar \(#3\)/);
  assert.doesNotMatch(body, /Add a page|Body text/);
  assert.ok(body.includes("`Bump @types/node to '24' (#4)`"), 'an @ stays inside a code span');
});

test('a green run closes the issue and the next failure opens another', async () => {
  const main = repository(history());
  await main.run('c', 'failure');
  await main.run('d', 'success');
  assert.equal(main.issues[0].state, 'closed');
  assert.equal(main.comments[0][0], main.issues[0].number);
  await main.run('d', 'failure');
  assert.deepEqual(
    main.issues.map(({ state }) => state),
    ['closed', 'open'],
  );
});

test('rerunning an older run leaves the issue of the newer one alone', async () => {
  const main = repository(history());
  await main.run('d', 'failure');
  const { body } = main.issues[0];
  await main.run('c', 'success');
  assert.equal(main.states.get(sha('c')), 'success');
  assert.deepEqual([main.issues[0].state, main.issues[0].body], ['open', body]);
});

test('takes over the open issue of the nightly run, and never one that somebody else wrote', async () => {
  const marker = '<!-- mainframe:nightly-failures -->';
  const main = repository(history(), [
    { number: 1, state: 'open', user: { login: 'maintainer' }, body: marker },
    { number: 2, state: 'open', user: bot, body: marker, pull_request: {} },
    { number: 3, state: 'open', user: bot, body: marker },
  ]);
  await main.run('d', 'failure');
  assert.equal(main.issues.length, 3);
  assert.match(main.issues[2].body, /Fix the sidebar/);
  assert.deepEqual([main.issues[0].body, main.issues[1].body], [marker, marker]);
});

test('says so when no green run is known', async () => {
  const main = repository(history().map((commit) => ({ ...commit, state: undefined })));
  await main.run('d', 'failure');
  assert.match(main.issues[0].body, /None of the last 100 commits/);
});

test('a rerun counts each job with its latest attempt', async () => {
  const main = repository(history());
  main.jobs.unshift(
    { name: 'Daemon: tests (server)', run_attempt: 2, conclusion: 'failure', html_url: 'https://example.test/job/4' },
    { name: 'Mobile: unit tests (1/2)', run_attempt: 2, conclusion: 'success', html_url: 'https://example.test/job/5' },
    { name: 'Mobile: unit tests (1/2)', run_attempt: 1, conclusion: 'failure', html_url: 'https://example.test/job/3' },
  );
  await main.run('d', 'failure');
  const { body } = main.issues[0];
  assert.match(body, /UI: unit tests \(1\/10\)/);
  assert.match(body, /Daemon: tests \(server\)/);
  assert.doesNotMatch(body, /Mobile: unit tests/);
});

test('a commit whose issue could not be updated is checked again', async () => {
  const main = repository(history());
  main.github.rest.issues.create = async () => {
    throw new Error('GitHub is down');
  };
  for (const before of [undefined, 'success']) {
    main.states.set(sha('d'), before);
    await assert.rejects(main.run('d', 'failure'), /GitHub is down/);
    assert.equal(await wasChecked(main.github, repo, sha('d')), false);
  }
});

test('the nightly check keeps an issue of its own and leaves the full check alone', async () => {
  const main = repository(history());
  await main.run('d', 'failure');
  await main.run('d', 'failure', NIGHTLY);
  assert.deepEqual(
    main.issues.map(({ title }) => title),
    ['The full check of main fails', 'The nightly check of main fails'],
  );
  await main.run('d', 'success', NIGHTLY);
  assert.deepEqual(
    main.issues.map(({ state }) => state),
    ['open', 'closed'],
  );
  assert.equal(main.states.get(sha('d')), 'failure');
});

test('a failure names the failed suite of a shared job, and a job that found no runner', async () => {
  const main = repository(history());
  const steps = [
    { name: 'Mobile unit tests', conclusion: 'success' },
    { name: 'E2E tooling unit tests', conclusion: 'failure' },
  ];
  main.jobs.push(
    { name: 'Small suites', run_attempt: 1, conclusion: 'failure', html_url: 'https://example.test/job/6', steps },
    { name: 'Mac helper', run_attempt: 1, conclusion: 'cancelled', html_url: 'https://example.test/job/7' },
  );
  await main.run('d', 'failure');
  assert.match(main.issues[0].body, /\[Small suites\]\(\S+\): E2E tooling unit tests$/m);
  assert.match(main.issues[0].body, /\[Mac helper\]\(\S+\): did not finish$/m);
});

test('the last green commit is the newest one whose full check passed', async () => {
  const main = repository(history());
  assert.equal(await lastGreen(main.github, repo), sha('b'));
  await main.run('d', 'success', NIGHTLY);
  await main.run('c', 'failure');
  assert.equal(await lastGreen(main.github, repo), sha('b'));
  await main.run('d', 'success');
  assert.equal(await lastGreen(main.github, repo), sha('d'));
  assert.equal(await lastGreen(repository([{ letter: 'a', message: 'Start' }]).github, repo), undefined);
});
