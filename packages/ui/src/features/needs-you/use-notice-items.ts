import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { useProjectShareLists } from '../branch-view/shares';
import type { Account } from '../cloud/account';
import { useSavedNotices } from '../cloud/notices';
import type { SharedLibrary } from '../projects/page/shared-library';
import { noticeItems, type NoticeItem } from './notices';

export function useNoticeItems(
  account: Account | undefined,
  projects: readonly CloudProject[],
  libraries: readonly SharedLibrary[],
): NoticeItem[] {
  const notices = useSavedNotices(account?.profile.id);
  const sharing = projects.filter((p) => notices.some((n) => n.kind === 'session' && n.projectId === p.id));
  const sharesOf = useProjectShareLists(account, sharing);
  return noticeItems(notices, { projects, libraries, sharesOf });
}
