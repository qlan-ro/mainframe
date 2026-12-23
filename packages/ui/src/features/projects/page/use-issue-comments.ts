import { useMemo } from 'react';
import type { CloudComment, CloudIssue, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { useCloudAccount, type Account } from '../../cloud/account';
import { createShelf } from './shelf';

const shelf = createShelf<CloudComment[]>(120_000);
useCloudAccount.subscribe((now, before) => {
  if (now.account !== before.account) shelf.clear();
});

/** Cloud lists comments per issue only, so activity reads the issues that changed last. */
const READ = 10;

export function useIssueComments(account?: Account, project?: CloudProject, issues: readonly CloudIssue[] = []) {
  const latest = [...issues].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, READ);
  const listed = JSON.stringify(latest.map((i) => i.id));
  const projectId = project?.id;
  const sources = useMemo(
    () =>
      account && projectId
        ? (JSON.parse(listed) as string[]).map((id) => ({ key: id, load: () => account.api.comments(projectId, id) }))
        : [],
    [account, projectId, listed],
  );
  return shelf.useShelf(sources).entries.flatMap((entry) => entry?.value ?? []);
}
