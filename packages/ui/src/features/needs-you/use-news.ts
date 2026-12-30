import { useProjectShareLists } from '../branch-view/shares';
import { useSavedNotices } from '../cloud/notices';
import { useSharedWork } from '../cloud/workspace';
import { useSharedLibraries } from '../projects/page/shared-library';
import { noticeItems, type NoticeItem } from './notices';

/** News from every shared project that this person hasn't opened or dismissed. */
export function useNews(): NoticeItem[] {
  const work = useSharedWork();
  const projects = work?.snapshot?.projects ?? [];
  const { libraries } = useSharedLibraries();
  const notices = useSavedNotices(work?.account.profile.id);
  const sharing = projects.filter((p) => notices.some((n) => n.kind === 'session' && n.projectId === p.id));
  const sharesOf = useProjectShareLists(work?.account, sharing);
  return noticeItems(notices, { projects, issues: work?.snapshot?.issues ?? [], libraries, sharesOf });
}
