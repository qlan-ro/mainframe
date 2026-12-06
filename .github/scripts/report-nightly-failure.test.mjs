import assert from 'node:assert/strict';
import test from 'node:test';
import { reportNightlyFailure } from './report-nightly-failure.mjs';

test('creates one issue and records each later failed attempt once', async () => {
  const bot = { login: 'github-actions[bot]' };
  const human = { login: 'maintainer' };
  const issues = [];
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
            { name: 'Nightly: mock E2E / e2e-mock', conclusion: 'failure', html_url: 'https://example.test/jobs/3' },
          ];
        case 'issues':
          assert.equal(options.state, 'all');
          return [...Array(100).fill({ user: bot, body: 'Other issue' }), ...issues];
        case 'comments':
          return [...Array(100).fill({ user: human, body: 'Other comment' }), ...comments];
      }
    },
  };
  const run = (attempt_number) => reportNightlyFailure(github, {
    owner: 'org', repo: 'repo', run_id: 42, attempt_number, serverUrl: 'https://example.test',
  });

  await run(1);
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
});
