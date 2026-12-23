import { formatShortDate, memberNameByMembership } from '../cloud-team/cloud-errors';
import type { NeedsYouItem } from './needs-you';

export interface Names {
  /** A project on the active worker. */
  local: (projectId: string) => string | undefined;
  /** The id of the project an automation run belongs to, once known. */
  run: (runId: string) => string | undefined;
}

export interface NeedsYouText {
  title: string;
  /** What is asked of the person. */
  ask: string;
  project?: string;
}

export function describeNeed(item: NeedsYouItem, names: Names): NeedsYouText {
  switch (item.kind) {
    case 'session': {
      const { title, custom } = item.session;
      const project = custom.noProject ? 'No project' : names.local(custom.projectId);
      return { title: title || 'Untitled session', ask: 'Waiting for your answer', project };
    }
    case 'automation': {
      const projectId = names.run(item.interaction.runId);
      const project = projectId && names.local(projectId);
      return { title: item.interaction.title, ask: 'Automation waiting for you', project };
    }
    case 'review': {
      const { library, artifact, review } = item;
      const from = memberNameByMembership(library.members, review.authorId);
      return {
        title: `${artifact.title} v${review.version}`,
        ask: `${from} asked for your review`,
        project: library.project.name,
      };
    }
    case 'conflict':
      return {
        title: item.own.draft.title,
        ask: `v${item.latestVersion} is newer than your draft`,
        project: item.project.name,
      };
    case 'assigned':
      return { title: item.issue.title, ask: 'Assigned to you', project: item.project.name };
    case 'invitation':
      return {
        title: item.expired ? 'An invitation link expired' : 'An invitation link is unused',
        ask: `${item.expired ? 'Expired' : 'Expires'} ${formatShortDate(item.invitation.expiresAt)}`,
        project: item.project.name,
      };
  }
}
