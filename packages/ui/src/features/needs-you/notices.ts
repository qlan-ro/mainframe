import type { CloudIssue, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { CloudNotice } from '@qlan-ro/mainframe-client-core/api/cloud-workspace';
import type { Notice } from '../cloud/notices';
import type { SharedLibrary } from '../projects/page/shared-library';
import { shareTitle } from '../shared-sessions/types';

/** News from a teammate, or the end of this person's access to a project. */
export type NoticeItem =
  | { kind: 'shared'; id: string; notice: CloudNotice; project: CloudProject; title?: string }
  | { kind: 'published'; id: string; notice: CloudNotice; project: CloudProject; title?: string }
  | { kind: 'done' | 'comment'; id: string; notice: CloudNotice; project: CloudProject; title: string }
  | {
      kind: 'reviewed';
      id: string;
      notice: CloudNotice;
      project: CloudProject;
      title: string;
      place: { artifactId: string; version: number };
    }
  | { kind: 'ended'; id: string; notice: Notice; projectName: string };

interface Known {
  projects: readonly CloudProject[];
  issues: readonly CloudIssue[];
  libraries: readonly SharedLibrary[];
  /** The live shares of a project, once they were read. */
  sharesOf: (project: CloudProject) => readonly Pick<CloudShare, 'id' | 'title'>[] | undefined;
}

type About = { id: string; notice: CloudNotice; project: CloudProject };

function taskNews(about: About, kind: 'done' | 'comment', issues: readonly CloudIssue[]): NoticeItem[] {
  const issue = issues.find((i) => i.id === about.notice.itemId);
  if (!issue || (kind === 'done' && issue.status !== 'done')) return [];
  return [{ kind, ...about, title: issue.title }];
}

function reviewNews(about: About, library: SharedLibrary | undefined): NoticeItem[] {
  const review = library?.reviews.find((r) => r.id === about.notice.itemId);
  const artifact = library?.artifacts.find((a) => a.id === review?.artifactId);
  if (!review || !artifact) return [];
  const { artifactId, version } = review;
  return [{ kind: 'reviewed', ...about, title: `${artifact.title} v${version}`, place: { artifactId, version } }];
}

/** Leaves out what the person can't open any more: a lost project, an ended share, an archived artifact. */
export function noticeItems(
  notices: readonly Notice[],
  { projects, issues, libraries, sharesOf }: Known,
): NoticeItem[] {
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
    if (notice.kind === 'done' || notice.kind === 'comment')
      return taskNews({ id, notice, project }, notice.kind, issues);
    const library = libraries.find((l) => l.project.id === project.id);
    if (notice.kind === 'review') return reviewNews({ id, notice, project }, library);
    const artifact = library?.artifacts.find((a) => a.id === notice.itemId);
    if (library && !artifact) return [];
    return [{ kind: 'published', id, notice, project, title: artifact?.title }];
  });
}

const DID = { published: 'published', done: 'finished', comment: 'commented on', reviewed: 'reviewed' };

export function describeNotice(item: NoticeItem) {
  if (item.kind === 'ended') return { title: item.projectName, news: 'You no longer have access', project: undefined };
  const { from } = item.notice;
  if (item.kind === 'shared')
    return { title: shareTitle(item), news: `${from.name} shared it with you`, project: item.project.name };
  return { title: item.title ?? 'New artifact', news: `${from.name} ${DID[item.kind]} it`, project: item.project.name };
}
