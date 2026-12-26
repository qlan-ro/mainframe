import type { CloudComment, CloudIssue, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { ProjectShares } from '../../branch-view/shares';
import { memberNameByMembership } from '../../cloud-team/cloud-errors';

import type { SharedLibrary } from './shared-library';

export interface ActivityEntry {
  id: string;
  who: string;
  /** What they did, and to what. */
  did: string;
  what: string;
  excerpt?: string;
  at: number;
  /** What the row opens. */
  opens:
    | { kind: 'share'; share: CloudShare }
    | { kind: 'issue'; id: string }
    | { kind: 'artifact'; artifactId: string; version: number };
}

export interface ActivitySources {
  project?: CloudProject;
  issues?: readonly CloudIssue[];
  comments?: readonly CloudComment[];
  library?: SharedLibrary;
  sharing?: Pick<ProjectShares, 'shares' | 'members'>;
}

const LIMIT = 20;
function issueActivity(issues: readonly CloudIssue[], comments: readonly CloudComment[], name: (id: string) => string) {
  const added = issues.map((issue): ActivityEntry => {
    const opens = { kind: 'issue' as const, id: issue.id };
    const at = Date.parse(issue.createdAt);
    return { id: `issue:${issue.id}`, who: name(issue.authorId), did: 'added', what: issue.title, at, opens };
  });
  const latest = new Map<string, CloudComment>();
  for (const comment of comments) {
    if (!comment.issueId) continue;
    const previous = latest.get(comment.issueId);
    if (!previous || Date.parse(comment.createdAt) > Date.parse(previous.createdAt))
      latest.set(comment.issueId, comment);
  }
  const commented = [...latest.values()].flatMap((comment): ActivityEntry[] => {
    const issue = issues.find((i) => i.id === comment.issueId);
    if (!issue) return [];
    const opens = { kind: 'issue' as const, id: issue.id };
    const at = Date.parse(comment.createdAt);
    const who = name(comment.authorId);
    return [
      {
        id: `comment:${comment.id}`,
        who,
        did: 'commented on',
        what: issue.title,
        excerpt: comment.body.slice(0, 160),
        at,
        opens,
      },
    ];
  });
  return [...added, ...commented];
}

function artifactActivity({ artifacts, reviews }: SharedLibrary, name: (id: string) => string) {
  const published = artifacts.map((a): ActivityEntry => {
    const opens = { kind: 'artifact' as const, artifactId: a.id, version: a.latestVersion };
    const what = `${a.title} v${a.latestVersion}`;
    return {
      id: `artifact:${a.id}`,
      who: name(a.authorId),
      did: 'published',
      what,
      at: Date.parse(a.publishedAt),
      opens,
    };
  });
  const reviewed = reviews.flatMap((review): ActivityEntry[] => {
    const artifact = artifacts.find((a) => a.id === review.artifactId);
    if (!artifact) return [];
    const opens = { kind: 'artifact' as const, artifactId: artifact.id, version: review.version };
    const what = `${artifact.title} v${review.version}`;
    const asked = `asked ${name(review.reviewerId).replace(/^You$/, 'you')} to review`;
    const at = Date.parse(review.createdAt);
    const request = { id: `review:${review.id}`, who: name(review.authorId), did: asked, what, at, opens };
    if (!review.reviewedAt) return [request];
    const done = { id: `reviewed:${review.id}`, who: name(review.reviewerId), did: 'reviewed', what, opens };
    return [request, { ...done, at: Date.parse(review.reviewedAt) }];
  });
  return [...published, ...reviewed];
}

/** What teammates let this person read. Their own shared sessions are among the ones they worked on. */
function shareActivity({ shares, members }: NonNullable<ActivitySources['sharing']>, member?: string) {
  return shares
    .filter(({ ownerId }) => ownerId !== member)
    .map((share): ActivityEntry => ({
      id: `share:${share.id}`,
      who: memberNameByMembership(members, share.ownerId),
      did: 'shared',
      what: share.title ?? 'a session',
      at: Date.parse(share.createdAt),
      opens: { kind: 'share', share },
    }));
}

/** Who did what in a project, newest first. Cloud keeps no log, so this reads the dates on what it does keep. */
export function projectActivity(sources: ActivitySources) {
  const { project, issues = [], comments = [], library, sharing } = sources;
  const name = (id: string) =>
    id === project?.membershipId ? 'You' : memberNameByMembership(library?.members ?? [], id);
  const shared = library ? [...issueActivity(issues, comments, name), ...artifactActivity(library, name)] : [];
  const followable = sharing ? shareActivity(sharing, project?.membershipId) : [];
  return [...shared, ...followable].sort((a, b) => b.at - a.at).slice(0, LIMIT);
}
