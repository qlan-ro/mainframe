import assert from 'node:assert/strict';
import test from 'node:test';
import { reportNightlyFailure } from './report-nightly-failure.mjs';

test('creates one issue and records each later failed attempt once', async (t) => {
  const bot = { login: 'github-actions[bot]' };
  const human = { login: 'maintainer' };
  const issues = [];
  const marker = '<!-- mainframe:nightly-failures -->';
  const unrelated = [
    { number: 10, user: human, body: marker, state: 'open' },
    { number: 11, user: bot, body: marker, state: 'open', pull_request: {} },
  ];
  let jobConclusion = 'failure';
  const comments = [{ user: human, body: 'Investigating' }];
  const mutations = [];
  const github = {
    rest: {
      actions: { listJobsForWorkflowRunAttempt: 'jobs' },
      issues: {
        listForRepo: 'issues',
        listComments: 'comments',
        create: async ({ body }) => {
          mutations.push('create');
          issues.push({ number: 12, user: bot, body, state: 'open' });
        },
        update: async ({ issue_number, state }) => {
          assert.equal(issue_number, 12);
          mutations.push('reopen');
          issues[0].state = state;
        },
        createComment: async ({ issue_number, body }) => {
          assert.equal(issue_number, 12);
          mutations.push('comment');
          comments.push({ user: bot, body });
        },
      },
    },
    paginate: async (method, options) => {
      assert.equal(options.per_page, 100);
      switch (method) {
        case 'jobs':
          assert.equal(options.run_id, 42);
          return [
            { name: 'Passed', conclusion: 'success' },
            { name: 'Nightly: mock E2E / e2e-mock', conclusion: jobConclusion, html_url: 'https://example.test/jobs/3' },
          ];
        case 'issues':
          assert.equal(options.state, 'all');
          return [...Array(100).fill({ user: bot, body: 'Other issue' }), ...unrelated, ...issues];
        case 'comments':
          return [...Array(100).fill({ user: human, body: 'Other comment' }), ...comments];
      }
    },
  };
  const run = (attempt_number) => reportNightlyFailure(github, {
    owner: 'org', repo: 'repo', run_id: 42, attempt_number, serverUrl: 'https://example.test',
  });

  await t.test('rejects attempts with no failed jobs without writing an issue', async () => {
    jobConclusion = 'cancelled';
    await assert.rejects(run(1), /No failed jobs found/);
    assert.deepEqual(mutations, []);
    jobConclusion = 'failure';
  });

  await t.test('ignores a human issue and a pull request carrying the marker', async () => {
    await run(1);
    assert.deepEqual(mutations, ['create']);
  });

  await run(1);
  assert.deepEqual(mutations, ['create']);
  assert.match(issues[0].body, /Nightly: mock E2E \/ e2e-mock/);
  assert.doesNotMatch(issues[0].body, /Passed/);
  issues[0].body += '\nMaintainer notes';
  issues[0].state = 'closed';
  const originalBody = issues[0].body;
  await run(2);
  await run(2);
  assert.deepEqual(mutations, ['create', 'reopen', 'comment']);
  assert.equal(issues[0].body, originalBody);
  assert.equal(comments[0].body, 'Investigating');
  assert.match(comments[1].body, /runs\/42\/attempts\/2/);

  await t.test('comments on an open issue without reopening it', async () => {
    assert.equal(issues[0].state, 'open');
    await run(3);
    await run(3);
    assert.deepEqual(mutations, ['create', 'reopen', 'comment', 'comment']);
    assert.match(comments[2].body, /runs\/42\/attempts\/3/);
  });
});
