/** Each check has its own commit status and its own issue, found again by its marker. */
export const MAIN = {
  status: 'Main check',
  // An older nightly run used this marker, so the issue it left open is taken over.
  marker: '<!-- mainframe:nightly-failures -->',
  name: 'full check of main',
};
export const NIGHTLY = {
  status: 'Nightly check',
  marker: '<!-- mainframe:nightly-check -->',
  name: 'nightly check of main',
};

/** How the run of a check on a commit ended. Undefined without one, or while its report is not finished. */
async function resultOf(github, repository, sha, check) {
  const { data } = await github.rest.repos.getCombinedStatusForRef({ ...repository, ref: sha, per_page: 100 });
  const state = data.statuses.find(({ context }) => context === check.status)?.state;
  return state === 'pending' ? undefined : state;
}

export async function wasChecked(github, { owner, repo }, sha) {
  return (await resultOf(github, { owner, repo }, sha, MAIN)) !== undefined;
}

/** The newest commit of main whose full check was green, if one of the last 100 was. */
export async function lastGreen(github, { owner, repo }) {
  return (await history(github, { owner, repo }, {}, MAIN)).green;
}

/** The newest checked commit of main, the last green one, and what was merged after that, newest first. */
async function history(github, repository, checked, check) {
  const { data: commits } = await github.rest.repos.listCommits({ ...repository, sha: 'main', per_page: 100 });
  let newest;
  for (const [index, { sha }] of commits.entries()) {
    const result = sha === checked.sha ? checked.result : await resultOf(github, repository, sha, check);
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
  // A cancelled job found no runner.
  return [...latest.values()].filter(({ conclusion }) => ['failure', 'timed_out', 'cancelled'].includes(conclusion));
}

/** Several suites share a job, so its failed steps say which one it was. */
function failure({ name, html_url, conclusion, steps = [] }) {
  const failed = steps.filter((step) => step.conclusion === 'failure').map((step) => step.name);
  const reason = conclusion === 'cancelled' ? ['did not finish'] : failed;
  return `- [${name}](${html_url})${reason.length ? `: ${reason.join(', ')}` : ''}`;
}

async function describe(github, repository, { sha, run_id, url, runUrl, green, merges }, check) {
  const failed = await failedJobs(github, repository, run_id);
  return [
    check.marker,
    `The [${check.name}](${runUrl}) fails at ${link(sha, url)}. This text follows the latest run, and the issue closes when it is green again.`,
    '',
    '### Failed jobs',
    '',
    ...failed.map(failure),
    '',
    '### Merged since the last green run',
    '',
    green ? `Last green: ${link(green, url)}.` : 'None of the last 100 commits has a green run.',
    '',
    ...merges.map((merge) => `- ${link(merge.sha, url)} ${title(merge)}`),
  ].join('\n');
}

/** Brings the issue in line with the newest checked commit. */
async function updateIssue(github, repository, { sha, result, run_id, url, runUrl }, check) {
  const { issues } = github.rest;
  const { newest, green, merges } = await history(github, repository, { sha, result }, check);
  // Rerunning an older run must not speak for the newer one.
  if (newest !== sha) return;

  const open = await github.paginate(issues.listForRepo, {
    ...repository,
    state: 'open',
    creator: 'github-actions[bot]',
    per_page: 100,
  });
  const issue = open.find(({ pull_request, body }) => !pull_request && body?.includes(check.marker));
  const target = { ...repository, issue_number: issue?.number };

  if (result === 'success') {
    if (!issue) return;
    await issues.update({ ...target, state: 'closed' });
    await issues.createComment({
      ...target,
      body: `The ${check.name} is [green again](${runUrl}) at ${link(sha, url)}.`,
    });
    return;
  }
  const text = {
    title: `The ${check.name} fails`,
    body: await describe(github, repository, { sha, run_id, url, runUrl, green, merges }, check),
  };
  await (issue ? issues.update({ ...target, ...text }) : issues.create({ ...repository, ...text }));
}

export async function report(github, run, check = MAIN) {
  const { owner, repo, sha, result, run_id, attempt_number, serverUrl } = run;
  // A cancelled run says nothing about the commit, so the next one checks it again.
  if (!['success', 'failure'].includes(result)) return;
  const repository = { owner, repo };
  const url = `${serverUrl}/${owner}/${repo}`;
  const runUrl = `${url}/actions/runs/${run_id}/attempts/${attempt_number}`;
  const setStatus = (state) =>
    github.rest.repos.createCommitStatus({ ...repository, sha, state, context: check.status, target_url: runUrl });
  // Pending until the issue is right, so that a commit whose report failed is checked again, after a rerun too.
  await setStatus('pending');
  await updateIssue(github, repository, { sha, result, run_id, url, runUrl }, check);
  await setStatus(result);
}
