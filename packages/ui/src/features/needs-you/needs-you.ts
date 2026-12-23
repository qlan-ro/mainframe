import type { AutomationInteractionSummary, CredentialRequest } from '@qlan-ro/mainframe-types';
import type { CloudInvitation, CloudIssue, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudArtifact, CloudArtifactReview } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { OwnDraft } from '../projects/page/drafts';
import type { SharedLibrary } from '../projects/page/shared-library';
import type { WaitingHandOffs } from '../session-moves/waiting-hand-offs';
import type { Proposal } from '../projects/consults/use-pending-proposals';
import type { LinkedTreeRow } from '../projects/project-tree';
import type { WorkerEntry } from '../sessions/runtime/worker-sessions';
import type { SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import { sessionStatus } from '../sessions/view-model/session-status';
import type { NoticeItem } from './notices';

interface WaitingSession {
  kind: 'session';
  id: string;
  session: SessionItem;
  /** Set when the session is on a worker other than the active one. */
  elsewhere?: { workerId: string; project?: string };
}

/** The person's own chat with a shared bot. */
interface WaitingBotChat {
  kind: 'bot';
  id: string;
  /** The project on the active worker that lists it. */
  localId: string;
  title: string;
  open: () => void;
}

export type NeedsYouItem =
  | WaitingSession
  | WaitingBotChat
  | { kind: 'automation'; id: string; interaction: AutomationInteractionSummary }
  | ({ kind: 'proposal'; id: string } & Proposal)
  /** A change to a stored credential, or the use of one, that this person has to approve. */
  | { kind: 'credential'; id: string; request: CredentialRequest }
  | NoticeItem
  | { kind: 'review'; id: string; library: SharedLibrary; artifact: CloudArtifact; review: CloudArtifactReview }
  /** A chat a member hands to this person, until it is theirs. */
  | ({ kind: 'offer'; id: string } & WaitingHandOffs['offers'][number])
  | ({ kind: 'taken'; id: string } & WaitingHandOffs['taken'][number])
  | ({ kind: 'device'; id: string } & WaitingHandOffs['devices'][number])
  | { kind: 'conflict'; id: string; own: OwnDraft; project: CloudProject; latestVersion: number }
  | { kind: 'assigned'; id: string; project: CloudProject; issue: CloudIssue }
  /** One the owner sent. It waits on somebody else, so only the project's own page lists it. */
  | { kind: 'invitation'; id: string; project: CloudProject; invitation: CloudInvitation; expired: boolean };

export interface NeedsYouSources {
  sessions: readonly SessionItem[];
  elsewhere?: readonly WaitingSession[];
  bots?: readonly WaitingBotChat[];
  interactions: readonly AutomationInteractionSummary[];
  projects?: readonly CloudProject[];
  issues?: readonly CloudIssue[];
  libraries?: readonly SharedLibrary[];
  handOffs?: WaitingHandOffs;
  proposals?: readonly Proposal[];
  credentials?: readonly CredentialRequest[];
  notices?: readonly NoticeItem[];
  drafts?: readonly OwnDraft[];
}

const waitingSessions = (sessions: readonly SessionItem[]): WaitingSession[] =>
  sessions
    .filter((item) => sessionStatus(item.custom) === 'needs-you')
    .map((session) => ({ kind: 'session', id: session.id, session }));

/** Sessions that ask something on the other workers. A worker that can't be reached can't take an answer. */
export function waitingElsewhere(workers: Readonly<Record<string, WorkerEntry>>, active: string): WaitingSession[] {
  return Object.entries(workers).flatMap(([workerId, { online, items, projects }]) =>
    workerId === active || !online
      ? []
      : waitingSessions(items).map((item) => {
          const project = projects.find((p) => p.id === item.session.custom.projectId)?.name;
          return { ...item, id: `${workerId}:${item.id}`, elsewhere: { workerId, project } };
        }),
  );
}

/** Of the linked chats beside the person's own sessions, only those with a shared bot ever wait for them. */
export function waitingBotChats(linked: ReadonlyMap<string, readonly LinkedTreeRow[]>): WaitingBotChat[] {
  return [...linked].flatMap(([localId, rows]) =>
    rows
      .filter((row) => row.state === 'needs-you' && !row.offline && !row.session)
      .map(({ key, title, open }) => ({ kind: 'bot', id: key, localId, title, open })),
  );
}

function requestedReviews(libraries: readonly SharedLibrary[]): NeedsYouItem[] {
  return libraries.flatMap((library) =>
    library.reviews.flatMap((review): NeedsYouItem[] => {
      const artifact = library.artifacts.find((a) => a.id === review.artifactId);
      if (!artifact || review.reviewedAt || review.reviewerId !== library.project.membershipId) return [];
      return [{ kind: 'review', id: review.id, library, artifact, review }];
    }),
  );
}

function waitingHandOffs({ offers, taken, devices }: WaitingHandOffs): NeedsYouItem[] {
  return [
    ...offers.map((row) => ({ kind: 'offer' as const, id: row.offer.id, ...row })),
    ...taken.map((row) => ({ kind: 'taken' as const, id: row.held.offerId, ...row })),
    ...devices.map((row) => ({ kind: 'device' as const, id: row.offer.id, ...row })),
  ];
}

/** Drafts whose artifact got a newer version since they were taken from it. */
function outdatedDrafts(libraries: readonly SharedLibrary[], drafts: readonly OwnDraft[]): NeedsYouItem[] {
  return drafts.flatMap((own): NeedsYouItem[] => {
    const { base } = own.draft;
    const library = base && libraries.find(({ project }) => project.id === base.cloudProjectId);
    const latest = library?.artifacts.find((a) => a.id === base?.artifactId)?.latestVersion;
    if (!base || !library || latest === undefined || latest <= base.version) return [];
    return [{ kind: 'conflict', id: own.draft.id, own, project: library.project, latestVersion: latest }];
  });
}

export function assignedIssues(projects: readonly CloudProject[], issues: readonly CloudIssue[]) {
  return projects.flatMap((project) =>
    issues
      .filter((i) => i.projectId === project.id && i.assigneeId === project.membershipId && i.status !== 'done')
      .map((issue) => ({ project, issue })),
  );
}

/** Everything waiting for this person. Stopped work comes first, then what teammates wait for, their own tasks and news. */
export function needsYou(sources: NeedsYouSources): NeedsYouItem[] {
  const { sessions, elsewhere = [], interactions, projects = [], issues = [], libraries = [], drafts = [] } = sources;
  const { bots = [], handOffs, proposals = [], credentials = [], notices = [] } = sources;
  return [
    ...waitingSessions(sessions),
    ...elsewhere,
    ...bots,
    ...credentials.map((request) => ({ kind: 'credential' as const, id: request.id, request })),
    ...proposals.map((proposal) => ({ kind: 'proposal' as const, id: proposal.row.id, ...proposal })),
    ...interactions.map((interaction) => ({ kind: 'automation' as const, id: interaction.id, interaction })),
    ...requestedReviews(libraries),
    ...(handOffs ? waitingHandOffs(handOffs) : []),
    ...outdatedDrafts(libraries, drafts),
    ...assignedIssues(projects, issues).map((found) => ({ kind: 'assigned' as const, id: found.issue.id, ...found })),
    ...notices,
  ];
}

/** Links the owner sent that nobody used, those past their date included. */
export function sentInvitations(project: CloudProject, sent: readonly CloudInvitation[], now: number): NeedsYouItem[] {
  return sent.map((invitation) => {
    const expired = Date.parse(invitation.expiresAt) <= now;
    return { kind: 'invitation', id: invitation.id, project, invitation, expired };
  });
}

/** The part of the list that belongs to one project on the active worker. */
export function neededIn(
  items: readonly NeedsYouItem[],
  localId: string,
  sharedId: string | undefined,
  runProject: (runId: string) => string | undefined,
) {
  return items.filter((item) => {
    if (item.kind === 'session') {
      const { noProject, projectId } = item.session.custom;
      return !item.elsewhere && !noProject && projectId === localId;
    }
    if (item.kind === 'bot') return item.localId === localId;
    if (item.kind === 'automation') return runProject(item.interaction.runId) === localId;
    if (item.kind === 'taken') return item.held.projectId === sharedId;
    if (item.kind === 'proposal') return !item.elsewhere && item.home.projectId === localId;
    if (item.kind === 'credential') return item.request.grant?.projectId === localId;
    if (item.kind === 'ended') return false;
    return (item.kind === 'review' ? item.library.project.id : item.project.id) === sharedId;
  });
}
