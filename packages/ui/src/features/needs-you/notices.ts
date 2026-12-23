import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { CloudNotice } from '@qlan-ro/mainframe-client-core/api/cloud-workspace';
import type { Notice } from '../cloud/notices';
import type { SharedLibrary } from '../projects/page/shared-library';
import { shareTitle } from '../shared-sessions/types';

/** News from a teammate, or the end of this person's access to a project. */
export type NoticeItem =
  | { kind: 'shared'; id: string; notice: CloudNotice; project: CloudProject; title?: string }
  | { kind: 'published'; id: string; notice: CloudNotice; project: CloudProject; title?: string }
  | { kind: 'ended'; id: string; notice: Notice; projectName: string };

const KINDS: readonly string[] = ['shared', 'published', 'ended'] satisfies NoticeItem['kind'][];
export const isNotice = (item: { kind: string }): item is NoticeItem => KINDS.includes(item.kind);

/** News that asks nothing of the person stays out of the count of what waits for them. */
export const isWaiting = ({ kind }: { kind: string }) => kind !== 'published' && kind !== 'ended';

interface Known {
  projects: readonly CloudProject[];
  libraries: readonly SharedLibrary[];
  /** The live shares of a project, once they were read. */
  sharesOf: (project: CloudProject) => readonly Pick<CloudShare, 'id' | 'title'>[] | undefined;
}

/** Leaves out what the person can't open any more: a lost project, an ended share, an archived artifact. */
export function noticeItems(notices: readonly Notice[], { projects, libraries, sharesOf }: Known): NoticeItem[] {
  return notices.flatMap((notice): NoticeItem[] => {
    if (notice.kind === 'ended') {
      const back = projects.some(({ id }) => id === notice.itemId);
      return back ? [] : [{ kind: 'ended', id: notice.id, notice, projectName: notice.projectName }];
    }
    const id = String(notice.id);
    const project = projects.find((p) => p.id === notice.projectId);
    if (!project) return [];
    if (notice.kind === 'session') {
      const shares = sharesOf(project);
      const share = shares?.find((s) => s.id === notice.itemId);
      return shares && !share ? [] : [{ kind: 'shared', id, notice, project, title: share?.title }];
    }
    const library = libraries.find((l) => l.project.id === project.id);
    const artifact = library?.artifacts.find((a) => a.id === notice.itemId);
    if (library && !artifact) return [];
    return [{ kind: 'published', id, notice, project, title: artifact?.title }];
  });
}

export function describeNotice(item: NoticeItem) {
  if (item.kind === 'ended') return { title: item.projectName, ask: 'You no longer have access', project: undefined };
  const { from } = item.notice;
  if (item.kind === 'shared')
    return { title: shareTitle(item), ask: `${from.name} shared it with you`, project: item.project.name };
  return { title: item.title ?? 'New artifact', ask: `${from.name} published it`, project: item.project.name };
}
