const STATUS = 'Main check';
// The nightly run used this marker, so the issue it left open is taken over.
const issueMarker = '<!-- mainframe:nightly-failures -->';

/** How the full run of a commit ended. Undefined without one, or while its report is not finished. */
async function resultOf(github, repository, sha) {
  const { data } = await github.rest.repos.getCombinedStatusForRef({ ...repository, ref: sha, per_page: 100 });
  const state = data.statuses.find(({ context }) => context === STATUS)?.state;
  return state === 'pending' ? undefined : state;
}

export async function wasChecked(github, { owner, repo }, sha) {
  return (await resultOf(github, { owner, repo }, sha)) !== undefined;
}

/** The newest checked commit of main, the last green one, and what was merged after that, newest first. */
async function history(github, repository, checked) {
  const { data: commits } = await github.rest.repos.listCommits({ ...repository, sha: 'main', per_page: 100 });
  let newest;
  for (const [index, { sha }] of commits.entries()) {
    const result = sha === checked.sha ? checked.result : await resultOf(github, repository, sha);
    if (result) newest ??= index;
    if (result === 'success') return { newest: commits[newest].sha, green: sha, merges: commits.slice(newest, index) };
  }
  return { newest: commits[newest]?.sha, merges: [] };
}

/** In a code span, so an `@` in a title mentions nobody. */
const title = ({ commit }) => `\`${commit.message.split('\n')[0].replaceAll('`', "'")}\``;
const link = (sha, url) => `[${sha.slice(0, 9)}](${url}/commit/${sha})`;

/** The failed jobs of a run. A rerun holds only some jobs, so each counts with its latest attempt. */
async function failedJobs(github, repository, run_id) {
  const { listJobsForWorkflowRun } = github.rest.actions;
  const jobs = await github.paginate(listJobsForWorkflowRun, { ...repository, run_id, filter: 'all', per_page: 100 });
  const latest = new Map();
  for (const job of jobs.sort((a, b) => a.run_attempt - b.run_attempt)) latest.set(job.name, job);
  return [...latest.values()].filter(({ conclusion }) => ['failure', 'timed_out'].includes(conclusion));
}

async function describe(github, repository, { sha, run_id, url, runUrl, green, merges }) {
  const failed = await failedJobs(github, repository, run_id);
  return [
    issueMarker,
    `The [full check of main](${runUrl}) fails at ${link(sha, url)}. This text follows the latest run, and the issue closes when main is green again.`,
    '',
    '### Failed jobs',
    '',
    ...failed.map(({ name, html_url }) => `- [${name}](${html_url})`),
    '',
    '### Merged since the last green run',
    '',
    green ? `Last green: ${link(green, url)}.` : 'None of the last 100 commits has a green run.',
    '',
    ...merges.map((merge) => `- ${link(merge.sha, url)} ${title(merge)}`),
  ].join('\n');
}

/** Brings the issue in line with the newest checked commit. */
async function updateIssue(github, repository, { sha, result, run_id, url, runUrl }) {
  const { issues } = github.rest;
  const { newest, green, merges } = await history(github, repository, { sha, result });
  // Rerunning an older run must not speak for the newer one.
  if (newest !== sha) return;

  const open = await github.paginate(issues.listForRepo, {
    ...repository,
    state: 'open',
    creator: 'github-actions[bot]',
    per_page: 100,
  });
  const issue = open.find(({ pull_request, body }) => !pull_request && body?.includes(issueMarker));
  const target = { ...repository, issue_number: issue?.number };

  if (result === 'success') {
    if (!issue) return;
    await issues.update({ ...target, state: 'closed' });
    await issues.createComment({ ...target, body: `Main is [green again](${runUrl}) at ${link(sha, url)}.` });
    return;
  }
  const text = {
    title: 'The full check of main fails',
    body: await describe(github, repository, { sha, run_id, url, runUrl, green, merges }),
  };
  await (issue ? issues.update({ ...target, ...text }) : issues.create({ ...repository, ...text }));
}

export async function report(github, { owner, repo, sha, result, run_id, attempt_number, serverUrl }) {
  // A cancelled run says nothing about the commit, so the next one checks it again.
  if (!['success', 'failure'].includes(result)) return;
  const repository = { owner, repo };
  const url = `${serverUrl}/${owner}/${repo}`;
  const runUrl = `${url}/actions/runs/${run_id}/attempts/${attempt_number}`;
  const setStatus = (state) =>
    github.rest.repos.createCommitStatus({ ...repository, sha, state, context: STATUS, target_url: runUrl });
  // Pending until the issue is right, so that a commit whose report failed is checked again, after a rerun too.
  await setStatus('pending');
  await updateIssue(github, repository, { sha, result, run_id, url, runUrl });
  await setStatus(result);
}
