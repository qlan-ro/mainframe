const issueMarker = '<!-- mainframe:nightly-failures -->';

function isBotEntry(entry, marker) {
  return entry.user?.login === 'github-actions[bot]' && entry.body?.includes(marker);
}

export async function reportNightlyFailure(github, { owner, repo, run_id, attempt_number, serverUrl }) {
  const repository = { owner, repo };
  const { actions, issues } = github.rest;
  const jobs = await github.paginate(actions.listJobsForWorkflowRunAttempt, {
    ...repository, run_id, attempt_number, per_page: 100,
  });
  const failed = jobs.filter(({ conclusion }) => ['failure', 'timed_out'].includes(conclusion));
  if (!failed.length) throw new Error('No failed jobs found for the nightly run attempt');

  const attemptMarker = `<!-- mainframe:nightly:${run_id}:${attempt_number} -->`;
  const runUrl = `${serverUrl}/${owner}/${repo}/actions/runs/${run_id}/attempts/${attempt_number}`;
  const body = [
    attemptMarker,
    `[Nightly run ${run_id}, attempt ${attempt_number}](${runUrl}) failed.`,
    '',
    ...failed.map(({ name, html_url }) => `- [${name}](${html_url})`),
  ].join('\n');

  const candidates = await github.paginate(issues.listForRepo, {
    ...repository, state: 'all', creator: 'github-actions[bot]', per_page: 100,
  });
  const issue = candidates.find((entry) => !entry.pull_request && isBotEntry(entry, issueMarker));
  if (!issue) {
    await issues.create({ ...repository, title: 'Nightly CI failures', body: `${issueMarker}\n\n${body}` });
    return;
  }

  const target = { ...repository, issue_number: issue.number };
  const comments = await github.paginate(issues.listComments, { ...target, per_page: 100 });
  if (isBotEntry(issue, attemptMarker) || comments.some((entry) => isBotEntry(entry, attemptMarker))) return;

  if (issue.state === 'closed') await issues.update({ ...target, state: 'open' });
  await issues.createComment({ ...target, body });
}
