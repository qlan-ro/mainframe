import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const WORKFLOW = 'design-drift.yml';
const FIELDS = 'databaseId,status,conclusion,url';

export const ghIn =
  (cwd) =>
  async (...args) => {
    const { stdout } = await promisify(execFile)('gh', args, { cwd, maxBuffer: 256 * 1024 * 1024 });
    return stdout;
  };

/** GitHub as `check-pr.mjs` and `design-refresh.mjs` need it. */
export function github(cwd) {
  const gh = ghIn(cwd);
  const json = async (...args) => JSON.parse(await gh(...args));
  const asRun = ({ databaseId, ...run }) => ({ id: databaseId, ...run });
  const jobs = async (id) => (await json('run', 'view', String(id), '--json', 'jobs')).jobs;
  const list = async (...args) =>
    (await json('run', 'list', '--workflow', WORKFLOW, '--limit', '20', '--json', FIELDS, ...args)).map(asRun);
  return {
    /** The open PR of the current branch, or undefined. */
    async openPr() {
      try {
        const pr = await json('pr', 'view', '--json', 'baseRefName,labels,state');
        return pr.state === 'OPEN' ? pr : undefined;
      } catch (error) {
        if (/no pull requests found/.test(error.stderr)) return undefined;
        throw new Error(`GitHub did not say whether the branch has a PR: ${error.stderr?.trim() || error.message}`);
      }
    },
    runs: (ref, commit) => list('--branch', ref, '--commit', commit),
    run: async (id) => asRun(await json('run', 'view', String(id), '--json', FIELDS)),
    dispatch: (ref) => gh('workflow', 'run', WORKFLOW, '--ref', ref, '-f', 'refresh=true'),
    download: (id, dir) => gh('run', 'download', String(id), '--name', 'desktop-refresh', '--dir', dir),
    async cancel(ref) {
      const active = (await list('--branch', ref)).filter(({ status }) => status !== 'completed');
      for (const { id } of active) await gh('run', 'cancel', String(id));
    },
    async progress(id) {
      const needed = (await jobs(id)).filter(({ conclusion }) => conclusion !== 'skipped');
      const running = needed.filter(({ status }) => status === 'in_progress').map(({ name }) => name);
      const done = needed.filter(({ status }) => status === 'completed').length;
      return `Capture: ${done} jobs done, running ${running.join(', ') || 'none yet'}`;
    },
    failedJobs: async (id) =>
      (await jobs(id))
        .filter(({ conclusion }) => ['failure', 'cancelled', 'timed_out'].includes(conclusion))
        .map(({ name }) => name)
        .join(', '),
  };
}
